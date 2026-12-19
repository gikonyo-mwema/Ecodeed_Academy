"""
Social Authentication Views for Ecodeed Academy.

Provides the REST endpoint for signing in with Google via Firebase:

  • The frontend signs the user in with a Firebase popup and sends the
    Firebase **ID token** (``user.getIdToken()``).
  • The backend verifies that token's signature against Google's published
    certificates, checks audience / issuer / expiry / email_verified, and
    only then creates or retrieves the user and returns JWT tokens.

Never trust identity fields (email, name, uid) sent alongside the token:
everything comes from the verified token claims.
"""

import logging
import time

import jwt
import requests as http_requests
from cryptography.hazmat.backends import default_backend
from cryptography.x509 import load_pem_x509_certificate
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .serializers import UserSerializer

User = get_user_model()
logger = logging.getLogger(__name__)

# ── Timeout for outbound HTTP requests (seconds) ─────────────────────────
_TIMEOUT = 10

# Google's signing certificates for Firebase ID tokens (kid → PEM).
_FIREBASE_CERTS_URL = (
    'https://www.googleapis.com/robot/v1/metadata/x509/'
    'securetoken@system.gserviceaccount.com'
)
_FIREBASE_CERTS_CACHE_KEY = 'auth:firebase_certs'


class InvalidSocialToken(Exception):
    """The provider token is missing, malformed, expired or not for us."""


# ── Helpers ───────────────────────────────────────────────────────────────

def _get_tokens(user):
    """Return JWT access & refresh tokens for *user*."""
    refresh = RefreshToken.for_user(user)
    return {'refresh': str(refresh), 'access': str(refresh.access_token)}


def _firebase_certs():
    """Fetch (and cache per Cache-Control max-age) Google's x509 certs."""
    certs = cache.get(_FIREBASE_CERTS_CACHE_KEY)
    if certs:
        return certs
    resp = http_requests.get(_FIREBASE_CERTS_URL, timeout=_TIMEOUT)
    resp.raise_for_status()
    certs = resp.json()
    max_age = 3600
    for part in resp.headers.get('Cache-Control', '').split(','):
        part = part.strip()
        if part.startswith('max-age='):
            try:
                max_age = int(part.split('=', 1)[1])
            except ValueError:
                pass
    cache.set(_FIREBASE_CERTS_CACHE_KEY, certs, timeout=max_age)
    return certs


def verify_firebase_id_token(id_token):
    """
    Verify a Firebase Auth ID token and return its claims.

    Follows Firebase's documented checks for third-party JWT libraries:
    RS256 signature by a current Google cert (matched on ``kid``),
    ``aud`` == project id, ``iss`` == securetoken issuer, unexpired,
    non-empty ``sub``. Works with PyJWT 1.7 and 2.x.

    Raises InvalidSocialToken on any failure.
    """
    project_id = getattr(settings, 'FIREBASE_PROJECT_ID', '')
    if not project_id:
        raise InvalidSocialToken('Google sign-in is not configured on the server.')
    if not id_token or not isinstance(id_token, str):
        raise InvalidSocialToken('A Google ID token is required.')

    try:
        kid = jwt.get_unverified_header(id_token).get('kid')
    except jwt.PyJWTError as exc:
        raise InvalidSocialToken('Malformed Google ID token.') from exc

    cert_pem = _firebase_certs().get(kid)
    if not cert_pem:
        # Google rotates keys; refetch once in case our cache is stale.
        cache.delete(_FIREBASE_CERTS_CACHE_KEY)
        cert_pem = _firebase_certs().get(kid)
    if not cert_pem:
        raise InvalidSocialToken('Google ID token was signed by an unknown key.')

    public_key = load_pem_x509_certificate(cert_pem.encode(), default_backend()).public_key()
    try:
        claims = jwt.decode(
            id_token,
            public_key,
            algorithms=['RS256'],
            audience=project_id,
            issuer=f'https://securetoken.google.com/{project_id}',
            leeway=10,
        )
    except jwt.PyJWTError as exc:
        raise InvalidSocialToken('Invalid or expired Google ID token.') from exc

    if not claims.get('sub'):
        raise InvalidSocialToken('Google ID token has no subject.')
    if claims.get('auth_time', 0) > time.time() + 10:
        raise InvalidSocialToken('Google ID token auth_time is in the future.')
    return claims


def _get_or_create_social_user(email, first_name='', last_name='',
                               provider_field=None, provider_id=None,
                               photo_url=''):
    """
    Fetch an existing user by *email* or create a new READER account.

    Only call this with an email the provider has verified.
    If *provider_field* / *provider_id* are given the social-provider column
    is populated when it is still empty. *photo_url* (the provider's
    profile picture) is used when the user has no picture yet, and kept in
    sync while their picture is still a Google one; a picture the user
    uploaded themselves is never replaced.
    """
    user, created = User.objects.get_or_create(
        email=email,
        defaults={
            'first_name': first_name or email.split('@')[0],
            'last_name': last_name or '',
            'user_type': User.UserType.READER,
        },
    )
    dirty = False
    if provider_field and provider_id and not getattr(user, provider_field, None):
        setattr(user, provider_field, provider_id)
        dirty = True
    if not user.first_name and first_name:
        user.first_name = first_name
        dirty = True
    if not user.last_name and last_name:
        user.last_name = last_name
        dirty = True
    current_picture = user.profile_picture or ''
    picture_is_from_google = 'googleusercontent.com' in current_picture
    if photo_url and current_picture != photo_url and (not current_picture or picture_is_from_google):
        user.profile_picture = photo_url
        dirty = True
    if dirty:
        user.save()
    return user, created


def _auth_response(user, created):
    """Standard JSON response containing user data + JWT tokens."""
    return Response(
        {'user': UserSerializer(user).data, **_get_tokens(user)},
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


# ─────────────────────────────────────────────────────────────────────────
#  Google (via Firebase Auth)
# ─────────────────────────────────────────────────────────────────────────

class GoogleSignInView(APIView):
    """
    Google sign-in.

    POST ``{id_token}`` — a Firebase Auth ID token from
    ``firebase.auth().currentUser.getIdToken()``. Any other identity
    fields in the body are ignored.
    """
    permission_classes = [AllowAny]
    # Exclude SessionAuthentication so DRF does not enforce CSRF on this
    # unauthenticated endpoint (JWT is returned, not a session cookie).
    authentication_classes = []

    def post(self, request):
        try:
            claims = verify_firebase_id_token(request.data.get('id_token'))
        except InvalidSocialToken as exc:
            return Response({'message': str(exc)}, status=status.HTTP_401_UNAUTHORIZED)
        except http_requests.RequestException:
            logger.exception('Could not fetch Firebase signing certificates')
            return Response({'message': 'Failed to verify Google sign-in. Please try again.'},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)

        email = (claims.get('email') or '').strip()
        if not email or not claims.get('email_verified'):
            return Response({'message': 'Your Google account email is not verified.'},
                            status=status.HTTP_401_UNAUTHORIZED)

        name = claims.get('name') or ''
        parts = name.split(' ', 1) if name else [email.split('@')[0]]
        identities = (claims.get('firebase') or {}).get('identities') or {}
        google_ids = identities.get('google.com') or []

        user, created = _get_or_create_social_user(
            email=email,
            first_name=parts[0],
            last_name=parts[1] if len(parts) > 1 else '',
            provider_field='google_id',
            provider_id=google_ids[0] if google_ids else claims['sub'],
            photo_url=claims.get('picture', ''),
        )
        if not user.is_active:
            return Response({'message': 'This account has been deactivated.'},
                            status=status.HTTP_403_FORBIDDEN)
        return _auth_response(user, created)
