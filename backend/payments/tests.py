"""
Paystack fulfilment tests: amount/currency checks, reference ownership,
idempotency, and webhook enrollment when the browser never calls verify.
"""

import hashlib
import hmac
import json
import time
from decimal import Decimal
from unittest import mock

import requests
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase
from kombu.exceptions import OperationalError

from courses.models import Course, Enrollment
from .models import Payment, PaystackWebhookEvent
from .tasks import process_paystack_webhook_event

User = get_user_model()
SECRET = 'sk_test_secret'


def charge(reference, course, user, amount_kes, currency='KES'):
    return {
        'status': 'success',
        'reference': reference,
        'amount': int(Decimal(amount_kes) * 100),
        'currency': currency,
        'channel': 'mobile_money',
        'customer': {'email': user.email},
        'metadata': {'courseId': course.id, 'userId': user.id},
    }


def paystack_response(data):
    response = mock.Mock()
    response.json.return_value = {'status': True, 'data': data}
    return response


@override_settings(PAYSTACK_SECRET_KEY=SECRET, PAYSTACK_WEBHOOK_SECRET='')
class VerifyPaymentTests(APITestCase):
    def setUp(self):
        self.student = User.objects.create_user(email='s@example.com', password='pw-12345678')
        self.other = User.objects.create_user(email='o@example.com', password='pw-12345678')
        self.course = Course.objects.create(title='Audit', short_description='x', category='specialized',
                                            price=Decimal('5000'), status='LIVE')

    def verify(self, user, data):
        self.client.force_authenticate(user)
        with mock.patch('payments.views.requests.get', return_value=paystack_response(data)):
            return self.client.post('/api/v1/payments/verify', {'reference': data['reference']})

    def test_valid_payment_enrolls(self):
        res = self.verify(self.student, charge('REF1', self.course, self.student, '5000'))
        self.assertEqual(res.status_code, 200)
        self.assertTrue(Enrollment.objects.filter(user=self.student, course=self.course).exists())
        payment = Payment.objects.get(reference='REF1')
        self.assertEqual(payment.status, 'success')
        self.assertEqual(payment.payment_method, 'mpesa')

    def test_provider_verification_rejection_exposes_provider_message(self):
        response = mock.Mock()
        response.json.return_value = {
            'status': False,
            'message': 'Transaction reference not found',
        }
        self.client.force_authenticate(self.student)
        with mock.patch('payments.views.requests.get', return_value=response):
            res = self.client.post('/api/v1/payments/verify', {'reference': 'UNKNOWN'})

        self.assertEqual(res.status_code, 400)
        self.assertEqual(
            res.data['message'],
            'Paystack verification failed: Transaction reference not found',
        )
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(Enrollment.objects.exists())

    def test_refused_secret_key_is_a_server_error_not_an_unknown_reference(self):
        response = mock.Mock(status_code=401)
        response.json.return_value = {'status': False, 'message': 'Invalid key'}
        self.client.force_authenticate(self.student)
        with mock.patch('payments.views.requests.get', return_value=response), \
                self.assertLogs('payments.views', level='ERROR'):
            res = self.client.post('/api/v1/payments/verify', {'reference': 'PAID-1'})
        self.assertEqual(res.status_code, 503)
        self.assertIn('do not pay again', res.data['message'])

    def test_verify_retries_one_transient_provider_timeout(self):
        data = charge('RETRY-VERIFY', self.course, self.student, '5000')
        self.client.force_authenticate(self.student)
        with mock.patch(
            'payments.views.requests.get',
            side_effect=[requests.Timeout('temporary timeout'), paystack_response(data)],
        ) as verify_request:
            response = self.client.post(
                '/api/v1/payments/verify',
                {'reference': data['reference']},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(verify_request.call_count, 2)
        self.assertTrue(Enrollment.objects.filter(user=self.student, course=self.course).exists())

    def test_verify_timeout_error_does_not_claim_payment_is_safe_or_enrolled(self):
        self.client.force_authenticate(self.student)
        with mock.patch(
            'payments.views.requests.get',
            side_effect=requests.Timeout('provider timeout'),
        ) as verify_request:
            response = self.client.post(
                '/api/v1/payments/verify',
                {'reference': 'TIMEOUT-1'},
            )

        self.assertEqual(response.status_code, 502)
        self.assertEqual(verify_request.call_count, 2)
        self.assertEqual(
            response.data['message'],
            'Could not confirm payment status with Paystack.',
        )
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(Enrollment.objects.exists())

    def test_unfinished_payment_is_pending_then_enrolls(self):
        data = charge('SLOW-1', self.course, self.student, '5000')
        res = self.verify(self.student, {**data, 'status': 'ongoing'})
        self.assertEqual(res.status_code, 202)
        self.assertTrue(res.data['pending'])
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(Enrollment.objects.exists())

        self.assertEqual(self.verify(self.student, data).status_code, 200)
        self.assertTrue(Enrollment.objects.filter(user=self.student, course=self.course).exists())

    def test_underpayment_is_rejected_and_recorded(self):
        res = self.verify(self.student, charge('REF2', self.course, self.student, '1'))
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Enrollment.objects.exists())
        self.assertEqual(Payment.objects.get(reference='REF2').status, 'failed')

    def test_other_currencies_are_recorded_but_do_not_enroll(self):
        for index, currency in enumerate(('NGN', 'ZMW', 'ZAR', 'USD', None), start=1):
            with self.subTest(currency=currency):
                data = charge(f'INT-{index}', self.course, self.student, '5000', currency=currency)
                res = self.verify(self.student, data)
                self.assertEqual(res.status_code, 400)
                self.assertIn('not made in KES', res.data['message'])
                self.assertEqual(Payment.objects.get(reference=f'INT-{index}').status, 'failed')
        self.assertFalse(Enrollment.objects.exists())

    def test_paid_verification_immediately_unlocks_dashboard_and_learning_content(self):
        res = self.verify(self.student, charge('LEARN-1', self.course, self.student, '5000'))
        self.assertEqual(res.status_code, 200)

        my_courses = self.client.get('/api/v1/enrollments/my-courses/')
        self.assertEqual(my_courses.status_code, 200)
        self.assertEqual(len(my_courses.data), 1)

        check = self.client.get(
            f'/api/v1/enrollments/check/?courseSlug={self.course.slug}'
        )
        self.assertEqual(check.status_code, 200)
        self.assertTrue(check.data['isEnrolled'])

    def test_reference_cannot_be_replayed_by_another_account(self):
        data = charge('REF4', self.course, self.student, '5000')
        self.assertEqual(self.verify(self.student, data).status_code, 200)
        self.assertEqual(self.verify(self.other, data).status_code, 403)
        self.assertFalse(Enrollment.objects.filter(user=self.other).exists())

    def test_verify_is_idempotent(self):
        data = charge('REF5', self.course, self.student, '5000')
        self.verify(self.student, data)
        self.assertEqual(self.verify(self.student, data).status_code, 200)
        self.assertEqual(Enrollment.objects.count(), 1)
        self.assertEqual(Payment.objects.count(), 1)

    def test_paying_again_reactivates_revoked_enrollment(self):
        Enrollment.objects.create(user=self.student, course=self.course, status='dropped')
        self.verify(self.student, charge('REF6', self.course, self.student, '5000'))
        self.assertEqual(Enrollment.objects.get(user=self.student).status, 'active')


@override_settings(PAYSTACK_SECRET_KEY=SECRET, PAYSTACK_WEBHOOK_SECRET='')
class WebhookTests(APITestCase):
    def setUp(self):
        self.student = User.objects.create_user(email='s@example.com', password='pw-12345678')
        self.course = Course.objects.create(title='Audit', short_description='x', category='specialized',
                                            price=Decimal('5000'), status='LIVE')

    def post_webhook(self, payload, secret=SECRET):
        body = json.dumps(payload).encode()
        sig = hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()
        return self.client.post('/api/v1/payments/webhook', data=body, content_type='application/json',
                                HTTP_X_PAYSTACK_SIGNATURE=sig)

    def test_webhook_enrolls_without_frontend_verify(self):
        payload = {'event': 'charge.success', 'data': charge('W1', self.course, self.student, '5000')}
        with mock.patch('payments.views.process_paystack_webhook_event.delay') as enqueue:
            res = self.post_webhook(payload)

        self.assertEqual(res.status_code, 200)
        event = PaystackWebhookEvent.objects.get(reference='W1')
        self.assertEqual(event.status, PaystackWebhookEvent.Status.PENDING)
        self.assertFalse(Payment.objects.exists())
        enqueue.assert_called_once_with(event.pk)

        process_paystack_webhook_event(event.pk)
        self.assertTrue(Enrollment.objects.filter(user=self.student, course=self.course).exists())
        self.assertEqual(Payment.objects.get(reference='W1').user, self.student)
        event.refresh_from_db()
        self.assertEqual(event.status, PaystackWebhookEvent.Status.PROCESSED)

    def test_webhook_in_another_currency_does_not_enroll(self):
        payload = {
            'event': 'charge.success',
            'data': charge('W-USD', self.course, self.student, '5000', currency='USD'),
        }
        with mock.patch('payments.views.process_paystack_webhook_event.delay'):
            self.assertEqual(self.post_webhook(payload).status_code, 200)
        event = PaystackWebhookEvent.objects.get(reference='W-USD')
        process_paystack_webhook_event(event.pk)
        self.assertFalse(Enrollment.objects.exists())
        self.assertEqual(Payment.objects.get(reference='W-USD').status, 'failed')

    def test_webhook_retry_does_not_create_duplicate_payment_or_enrollment(self):
        payload = {'event': 'charge.success', 'data': charge('W-RETRY', self.course, self.student, '5000')}
        with mock.patch('payments.views.process_paystack_webhook_event.delay') as enqueue:
            first = self.post_webhook(payload)
            event = PaystackWebhookEvent.objects.get(reference='W-RETRY')
            process_paystack_webhook_event(event.pk)
            second = self.post_webhook(payload)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(enqueue.call_count, 1)
        self.assertEqual(Payment.objects.filter(reference='W-RETRY').count(), 1)
        self.assertEqual(Enrollment.objects.filter(user=self.student, course=self.course).count(), 1)

    def test_webhook_returns_retryable_error_if_queue_is_unavailable(self):
        payload = {'event': 'charge.success', 'data': charge('W-QUEUE-FAIL', self.course, self.student, '5000')}
        with mock.patch(
            'payments.views.process_paystack_webhook_event.delay',
            side_effect=OperationalError('broker unavailable'),
        ):
            response = self.post_webhook(payload)

        self.assertEqual(response.status_code, 503)
        self.assertTrue(
            PaystackWebhookEvent.objects.filter(
                reference='W-QUEUE-FAIL',
                status=PaystackWebhookEvent.Status.PENDING,
            ).exists()
        )
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(Enrollment.objects.exists())

    def test_webhook_rejects_bad_signature(self):
        payload = {'event': 'charge.success', 'data': charge('W2', self.course, self.student, '5000')}
        self.assertEqual(self.post_webhook(payload, secret='wrong').status_code, 400)
        self.assertFalse(Payment.objects.exists())

    def test_webhook_underpayment_does_not_enroll(self):
        payload = {'event': 'charge.success', 'data': charge('W3', self.course, self.student, '10')}
        with mock.patch('payments.views.process_paystack_webhook_event.delay'):
            response = self.post_webhook(payload)
        self.assertEqual(response.status_code, 200)
        event = PaystackWebhookEvent.objects.get(reference='W3')
        process_paystack_webhook_event(event.pk)
        self.assertFalse(Enrollment.objects.exists())
        self.assertEqual(Payment.objects.get(reference='W3').status, 'failed')
        event.refresh_from_db()
        self.assertEqual(event.status, PaystackWebhookEvent.Status.FAILED)


SIGNING_SECRET = 'whsec_test'


@override_settings(PAYSTACK_SECRET_KEY=SECRET, PAYSTACK_WEBHOOK_SECRET=SIGNING_SECRET)
class WebhookSignatureTests(APITestCase):
    """Paystack sends two headers, each signed with a different secret."""
    body = b'{"event": "ping"}'

    def post(self, **headers):
        return self.client.post('/api/v1/payments/webhook', data=self.body,
                                content_type='application/json', **headers).status_code

    def new_header(self, secret=SIGNING_SECRET, age=0):
        t = str(int(time.time()) - age)
        sig = hmac.new(secret.encode(), t.encode() + b'.' + self.body, hashlib.sha512).hexdigest()
        return f't={t},v1=whk_old:{"0" * 128},v1=whk_new:{sig}'

    def legacy_header(self, secret):
        return hmac.new(secret.encode(), self.body, hashlib.sha512).hexdigest()

    def test_legacy_header_uses_secret_key_even_when_signing_secret_is_set(self):
        self.assertEqual(self.post(HTTP_X_PAYSTACK_SIGNATURE=self.legacy_header(SECRET)), 200)
        self.assertEqual(self.post(HTTP_X_PAYSTACK_SIGNATURE=self.legacy_header(SIGNING_SECRET)), 400)

    def test_new_header_uses_signing_secret(self):
        self.assertEqual(self.post(HTTP_PAYSTACK_SIGNATURE=self.new_header()), 200)
        self.assertEqual(self.post(HTTP_PAYSTACK_SIGNATURE=self.new_header(secret=SECRET)), 400)

    def test_new_header_rejects_old_or_malformed_values(self):
        self.assertEqual(self.post(HTTP_PAYSTACK_SIGNATURE=self.new_header(age=600)), 400)
        for value in ('garbage', 't=abc,v1=x:y', f't={int(time.time())}'):
            self.assertEqual(self.post(HTTP_PAYSTACK_SIGNATURE=value), 400)
