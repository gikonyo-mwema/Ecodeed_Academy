"""
═══════════════════════════════════════════════════════════════════════════════
PAYMENT API VIEWS — Paystack integration and payment verification endpoints.

Handles course payment processing via Paystack payment gateway. Provides:
1. Payment verification endpoint (client-initiated via reference)
2. Webhook endpoint (Paystack-initiated notifications)
3. Payment history viewset for students and admins

Payment Flow:
  Client → Paystack Payment Gateway
     ↓ (on success)
  Client sends reference → VerifyPaymentView
  Verify with Paystack API → Payment created → Enrollment activated

═══════════════════════════════════════════════════════════════════════════════
ENDPOINTS
═══════════════════════════════════════════════════════════════════════════════

Verification:
  POST   /api/v1/payments/verify/        - Verify payment by reference

Payment History:
  GET    /api/v1/payments/               - List user's payment history
  GET    /api/v1/payments/{id}/          - Get payment details

Webhooks (Internal):
  POST   /api/v1/payments/webhook/       - Paystack webhook (unsigned)

═══════════════════════════════════════════════════════════════════════════════
PERMISSIONS & SECURITY
═══════════════════════════════════════════════════════════════════════════════

VerifyPaymentView (Authenticated):
  - Requires: Authenticated user + valid Paystack reference
  - Verifies: Payment with Paystack API using secret key
  - Actions: Create Payment record + Enrollment for course

PaymentViewSet (Authenticated):
  - Students: See own payment history (ordered by date)
  - Admins: See all payments across users
  - Method: select_related() for performance

PaystackWebhookView (Webhook Signed):
  - Requires: Valid X-Paystack-Signature header (HMAC-SHA512)
  - NO CSRF protection (webhook endpoint)
  - Verifies: Signature against PAYSTACK_WEBHOOK_SECRET
  - Handles: charge.success events for async updates
  - Idempotent: Uses get_or_create() for safety

═══════════════════════════════════════════════════════════════════════════════
DATA FLOW
═══════════════════════════════════════════════════════════════════════════════

Client Verification Flow:
  1. User completes payment on Paystack
  2. Paystack returns reference + success callback
  3. Client sends reference to VerifyPaymentView
  4. View queries Paystack API with secret key
  5. On success: Create Payment + Enrollment (atomic transaction)
  6. Return success response to client

Webhook Flow (Async):
  1. Paystack sends charge.success event to webhook endpoint
  2. Webhook validates signature (HMAC-SHA512)
  3. Create/update Payment record
  4. If courseId in metadata + user attached: Create Enrollment
  5. Return 200 OK (Paystack expects immediate acknowledgment)

═══════════════════════════════════════════════════════════════════════════════
ENVIRONMENT VARIABLES REQUIRED
═══════════════════════════════════════════════════════════════════════════════

PAYSTACK_SECRET_KEY     - For API verification (VerifyPaymentView)
PAYSTACK_WEBHOOK_SECRET - For signature validation (PaystackWebhookView)

═══════════════════════════════════════════════════════════════════════════════
"""

import logging
from urllib.parse import quote

import requests
from django.db import DatabaseError
from django.conf import settings
from django.utils import timezone
from rest_framework import views, status, permissions, viewsets
from rest_framework.response import Response
from kombu.exceptions import OperationalError
from .fulfilment import FulfilmentError, fulfil_charge, resolve_payer
from .models import PaystackWebhookEvent, Payment
from .serializers import PaymentSerializer
from .tasks import process_paystack_webhook_event

PAYSTACK_TIMEOUT_SECONDS = 15

logger = logging.getLogger(__name__)

class VerifyPaymentView(views.APIView):
    """
    VerifyPaymentView — Payment verification via Paystack API.
    
    Client-initiated verification endpoint. Takes transaction reference from
    Paystack, verifies with Paystack API, and creates Payment + Enrollment
    records atomically.
    
    Permissions:
      - Requires: Authenticated user
    
    Endpoint:
      POST /api/v1/payments/verify/
      Body: {"reference": "paystack_reference_string"}
    
    Process:
      1. Extract 'reference' from request data
      2. Verify with Paystack API (headers: Authorization Bearer secret)
      3. On success: Extract amount, course_id, email from response
      4. Create Payment record (atomic)
      5. Create Enrollment for course
      6. Return success response
    
    Responses:
      200: Payment verified, enrollment activated
      202: Paystack has not confirmed the payment yet ({"pending": true})
      400: Invalid reference, missing course ID, or underpaid
      404: Course not found
      500: Server config error, verification failed
    
    Error Handling:
      - Missing PAYSTACK_SECRET_KEY → 500
      - Missing reference → 400
      - Paystack API error → 500 (logged)
      - Course not found → 404
    
    Transactions:
      Uses database transaction.atomic() to ensure Payment + Enrollment
      created together or both rolled back on error.
    
    @view VerifyPaymentView
    @version 1.0.0
    """
    
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        reference = request.data.get('reference')
        if not reference:
            return Response({'message': 'No reference provided'}, status=status.HTTP_400_BAD_REQUEST)

        paystack_secret_key = getattr(settings, 'PAYSTACK_SECRET_KEY', None)
        if not paystack_secret_key:
            return Response({'message': 'Server configuration error'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        verify_url = (
            f'https://api.paystack.co/transaction/verify/'
            f'{quote(str(reference), safe="")}'
        )
        for attempt in range(2):
            try:
                # Retry one transient provider/network failure for this read-only lookup.
                response = requests.get(
                    verify_url,
                    headers={'Authorization': f'Bearer {paystack_secret_key}'},
                    timeout=PAYSTACK_TIMEOUT_SECONDS,
                )
                res_data = response.json()
                break
            except (requests.RequestException, ValueError):
                if attempt == 0:
                    logger.warning('Paystack verify request failed; retrying ref=%s', reference)
                    continue
                logger.exception('Paystack verify request failed for ref=%s', reference)
                return Response(
                    {
                        'message': 'Could not confirm payment status with Paystack.',
                        'reference': reference,
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

        if response.status_code in (401, 403):
            # Our key is wrong or revoked: no payment can be confirmed until it is
            # replaced. Not a 400, which the browser reads as "reference unknown,
            # safe to pay again".
            logger.error('Paystack refused PAYSTACK_SECRET_KEY (%s) ref=%s: replace the key',
                         res_data.get('message'), reference)
            return Response(
                {
                    'message': 'We cannot confirm payments right now. If you were charged, do not pay again.',
                    'reference': reference,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not res_data.get('status'):
            provider_message = res_data.get('message')
            if not isinstance(provider_message, str) or not provider_message.strip():
                provider_message = 'The provider could not verify this transaction.'
            logger.warning('Paystack verification rejected ref=%s: %s', reference, provider_message)
            return Response(
                {'message': f'Paystack verification failed: {provider_message}'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        charge = res_data.get('data') or {}
        if charge.get('status') != 'success':
            # Not paid (yet): e.g. an M-Pesa prompt still waiting on the phone.
            # The browser keeps polling, so this is not an error.
            return Response(
                {'pending': True, 'payment_status': charge.get('status'), 'reference': reference},
                status=status.HTTP_202_ACCEPTED,
            )

        try:
            fulfil_charge(charge, request.user)
        except FulfilmentError as exc:
            return Response({'message': exc.message, 'reference': reference}, status=exc.status_code)

        return Response({'message': 'Payment verified and enrollment active'}, status=status.HTTP_200_OK)


class PaymentViewSet(viewsets.ReadOnlyModelViewSet):
    """
    PaymentViewSet — Payment history and details read-only viewset.
    
    Provides GET-only access to payment records with role-based filtering.
    
    Permissions:
      - Requires: Authenticated user
      - Students: See only own payments
      - Admins/Staff: See all payments
    
    Endpoints:
      GET  /api/v1/payments/      - List payment history
      GET  /api/v1/payments/{id}/ - Get payment details
    
    Query Optimization:
      Uses select_related('user', 'course') to avoid N+1 queries
    
    Filtering:
      Default: Order by -created_at (newest first)
      Students: user=request.user
      Admins: All payments
    
    Serializer:
      PaymentSerializer for all read actions
    
    Methods:
      get_queryset(): Returns filtered payments based on user role
    
    @viewset PaymentViewSet
    @version 1.0.0
    """
    serializer_class = PaymentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = Payment.objects.select_related('user', 'course')
        if user.is_staff or user.is_superuser:
            return qs.order_by('-created_at')
        return qs.filter(user=user).order_by('-created_at')


# ------------------------------------------------------------------
# Paystack webhook endpoint
# ------------------------------------------------------------------
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
import hmac
import hashlib
import time

WEBHOOK_TOLERANCE_SECONDS = 300


def _valid_signing_secret_signature(header, body, secret):
    """`Paystack-Signature: t=<unix>,v1=<key id>:<hex>[,v1=...]`, HMAC-SHA512 of `t.body`."""
    parts = [part.strip().partition('=') for part in header.split(',')]
    timestamp = next((value for name, _, value in parts if name == 't'), '')
    try:
        age = abs(time.time() - int(timestamp))
    except ValueError:
        return False
    if age > WEBHOOK_TOLERANCE_SECONDS:
        return False
    expected = hmac.new(secret.encode(), timestamp.encode() + b'.' + body, hashlib.sha512).hexdigest()
    # Two v1 entries are sent while a signing secret is being rotated.
    return any(
        hmac.compare_digest(expected.encode(), value.partition(':')[2].encode())
        for name, _, value in parts if name == 'v1'
    )


def _valid_secret_key_signature(header, body, secret):
    """Older `X-Paystack-Signature: <hex>`, HMAC-SHA512 of the body with the API secret key."""
    expected = hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()
    return hmac.compare_digest(expected.encode(), header.encode())


@method_decorator(csrf_exempt, name='dispatch')
class PaystackWebhookView(views.APIView):
    """
    PaystackWebhookView — Webhook receiver for Paystack charge.success events.
    
    Receives asynchronous payment notifications from Paystack payment gateway.
    Validates webhook signature using HMAC-SHA512, then processes payment events.
    
    Security:
      - CSRF exempt: Required for webhook endpoints (external POST)
      - Signature validation: either header Paystack sends is accepted
          Paystack-Signature   -> PAYSTACK_WEBHOOK_SECRET (whsec_...)
          X-Paystack-Signature -> PAYSTACK_SECRET_KEY
      - No authentication: Paystack cannot provide user credentials
    
    Endpoint:
      POST /api/v1/payments/webhook/
      Header: X-Paystack-Signature: <hmac-sha512-hex>
      Body: Paystack webhook payload
    
    Supported Events:
      - charge.success: Payment successful (creates/updates Payment record)
    
    Signature Validation:
      See _valid_signing_secret_signature and _valid_secret_key_signature.
      The two secrets are not interchangeable between headers.
    
    Process (on charge.success):
      1. Validate signature
      2. Extract metadata, reference, amount, email
      3. Create/update Payment record (atomic)
      4. If courseId in metadata + user attached: Create Enrollment
      5. Return {"received": true} immediately
    
    Idempotency:
      Uses get_or_create() to handle duplicate webhooks safely.
      Paystack may send webhooks multiple times for network reliability.
    
    Error Handling:
      - No PAYSTACK_WEBHOOK_SECRET configured → 503 Service Unavailable
      - Missing X-Paystack-Signature → 400 Bad Request
      - Invalid signature → 400 Bad Request
      - Course not found → Silently ignored (payment still recorded)
      - No user attached → Payment created, enrollment skipped
    
    Responses:
      200: Webhook received and processed
      400: Missing or invalid signature
      503: Webhook not configured (PAYSTACK_WEBHOOK_SECRET missing)
    
    Logging:
      Error logs if PAYSTACK_WEBHOOK_SECRET missing (configuration issue)
    
    Transactions:
      Uses database transaction.atomic() to ensure Payment + Enrollment
      created together or both rolled back on error.
    
    @webhook PaystackWebhookView
    @version 1.0.0
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        signing_secret = getattr(settings, 'PAYSTACK_WEBHOOK_SECRET', '')
        secret_key = getattr(settings, 'PAYSTACK_SECRET_KEY', '')
        if not signing_secret and not secret_key:
            logger.error('Paystack secret is not configured — rejecting webhook')
            return Response({'detail': 'webhook not configured'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        new_sig = request.META.get('HTTP_PAYSTACK_SIGNATURE', '')
        legacy_sig = request.META.get('HTTP_X_PAYSTACK_SIGNATURE', '')
        if not new_sig and not legacy_sig:
            return Response({'detail': 'missing signature'}, status=status.HTTP_400_BAD_REQUEST)

        valid = bool(
            (new_sig and signing_secret
             and _valid_signing_secret_signature(new_sig, request.body, signing_secret))
            or (legacy_sig and secret_key
                and _valid_secret_key_signature(legacy_sig, request.body, secret_key))
        )
        if not valid:
            # Paid students depend on this endpoint, so a bad secret must be visible.
            logger.error('Paystack webhook rejected: invalid signature. Check PAYSTACK_SECRET_KEY '
                         'and PAYSTACK_WEBHOOK_SECRET.')
            return Response({'detail': 'invalid signature'}, status=status.HTTP_400_BAD_REQUEST)

        if request.data.get('event') != 'charge.success':
            return Response({'received': True})

        data = request.data.get('data') or {}
        if not isinstance(data, dict):
            return Response({'detail': 'invalid charge payload'}, status=status.HTTP_400_BAD_REQUEST)

        reference = data.get('reference')
        if not isinstance(reference, str) or not reference.strip() or len(reference) > 100:
            return Response({'detail': 'invalid payment reference'}, status=status.HTTP_400_BAD_REQUEST)

        customer = data.get('customer')
        customer_email = customer.get('email', '') if isinstance(customer, dict) else ''
        payload = {
            'status': data.get('status'),
            'reference': reference,
            'amount': data.get('amount'),
            'currency': data.get('currency'),
            'channel': data.get('channel'),
            'metadata': data.get('metadata') or {},
            'customer': {'email': customer_email},
        }

        try:
            event, _ = PaystackWebhookEvent.objects.get_or_create(
                reference=reference,
                defaults={'payload': payload},
            )
        except DatabaseError:
            logger.exception('Could not persist Paystack webhook reference=%s', reference)
            return Response(
                {'detail': 'webhook processing temporarily unavailable'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if event.status == PaystackWebhookEvent.Status.PENDING:
            try:
                process_paystack_webhook_event.delay(event.pk)
            except OperationalError:
                logger.exception('Could not queue Paystack webhook reference=%s', reference)
                return Response(
                    {'detail': 'webhook processing temporarily unavailable'},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

            try:
                PaystackWebhookEvent.objects.filter(
                    pk=event.pk,
                    status=PaystackWebhookEvent.Status.PENDING,
                ).update(last_dispatched_at=timezone.now())
            except DatabaseError:
                logger.exception('Could not record Paystack webhook dispatch reference=%s', reference)
                return Response(
                    {'detail': 'webhook processing temporarily unavailable'},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        return Response({'received': True}, status=status.HTTP_200_OK)
