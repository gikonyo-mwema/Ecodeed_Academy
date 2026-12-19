"""
Password reset ("Forgot password?") for email + password accounts.

  POST /api/v1/auth/password/reset/          {email}
       Always answers the same way, whether or not the email has an account,
       so the endpoint can't be used to discover who is registered. If an
       active account exists, a reset link is emailed (Celery task).

  POST /api/v1/auth/password/reset/confirm/  {uid, token, new_password}
       Sets the new password if the link is valid, then signs the account
       out everywhere by blacklisting its refresh tokens.

Links use Django's default_token_generator: they expire after
PASSWORD_RESET_TIMEOUT and stop working once the password changes or the
user signs in again (the token hashes the password and last_login).
"""

from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

User = get_user_model()

GENERIC_RESET_MESSAGE = (
    "If an account exists for that email, we've sent a link to reset the password. "
    "Check your inbox and spam folder."
)


class PasswordResetThrottle(AnonRateThrottle):
    """Limit reset requests per IP (each one can send an email)."""
    rate = "10/hour"
    scope = "password_reset"


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        email = (request.data.get("email") or "").strip()
        try:
            email = serializers.EmailField().run_validation(email)
        except serializers.ValidationError:
            return Response({"message": "Enter a valid email address."},
                            status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user:
            from .tasks import send_password_reset_email
            send_password_reset_email.delay(user.pk)

        return Response({"message": GENERIC_RESET_MESSAGE})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [PasswordResetThrottle]

    INVALID_LINK = "This reset link is invalid or has expired. Request a new one."

    def post(self, request):
        uid = request.data.get("uid") or ""
        token = request.data.get("token") or ""
        new_password = request.data.get("new_password") or ""

        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            user = None
        if user is None or not default_token_generator.check_token(user, token):
            return Response({"message": self.INVALID_LINK}, status=status.HTTP_400_BAD_REQUEST)

        try:
            password_validation.validate_password(new_password, user)
        except DjangoValidationError as exc:
            return Response({"message": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(new_password)
        user.save(update_fields=["password"])
        _sign_out_everywhere(user)
        return Response({"message": "Your password has been reset. You can sign in now."})


def _sign_out_everywhere(user):
    """Blacklist every outstanding refresh token for *user*."""
    from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

    for outstanding in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=outstanding)
