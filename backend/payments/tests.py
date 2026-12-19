"""
Paystack fulfilment tests: amount/currency checks, reference ownership,
idempotency, and webhook enrollment when the browser never calls verify.
"""

import hashlib
import hmac
import json
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

from courses.models import Course, Enrollment
from .models import Payment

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

    def test_underpayment_is_rejected_and_recorded(self):
        res = self.verify(self.student, charge('REF2', self.course, self.student, '1'))
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Enrollment.objects.exists())
        self.assertEqual(Payment.objects.get(reference='REF2').status, 'failed')

    def test_wrong_currency_is_rejected(self):
        res = self.verify(self.student, charge('REF3', self.course, self.student, '5000', currency='NGN'))
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Enrollment.objects.exists())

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
        res = self.post_webhook(payload)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(Enrollment.objects.filter(user=self.student, course=self.course).exists())
        self.assertEqual(Payment.objects.get(reference='W1').user, self.student)

    def test_webhook_rejects_bad_signature(self):
        payload = {'event': 'charge.success', 'data': charge('W2', self.course, self.student, '5000')}
        self.assertEqual(self.post_webhook(payload, secret='wrong').status_code, 400)
        self.assertFalse(Payment.objects.exists())

    def test_webhook_underpayment_does_not_enroll(self):
        payload = {'event': 'charge.success', 'data': charge('W3', self.course, self.student, '10')}
        self.assertEqual(self.post_webhook(payload).status_code, 200)
        self.assertFalse(Enrollment.objects.exists())
