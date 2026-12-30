"""
Paystack charge fulfilment shared by the browser verify call and the webhook.

Paystack inline checkout lets the browser choose the amount, currency and
metadata, so nothing in the transaction can be trusted until it is checked
against the course on our side:

  * the charge must be in PAYSTACK_CURRENCY (KES) and cover the course price.
    Checkout always charges KES; a foreign card is converted by the student's
    bank, so any other currency means the checkout was altered;
  * a reference can only ever enrol the account it was paid for
    (metadata.userId), so one receipt cannot be replayed by other accounts.

Whichever of verify / webhook arrives first records the Payment and grants
the enrollment; the other is a no-op.
"""

import json
import logging
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from courses.access import grant_enrollment
from courses.models import Course
from .models import Payment

logger = logging.getLogger(__name__)

# Paystack channel → Payment.PAYMENT_METHOD
_CHANNEL_TO_METHOD = {
    'card': 'card',
    'mobile_money': 'mpesa',
}


class FulfilmentError(Exception):
    def __init__(self, message, status_code=400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _metadata(data):
    metadata = data.get('metadata') or {}
    if isinstance(metadata, str):
        try:
            metadata = json.loads(metadata)
        except ValueError:
            metadata = {}
    return metadata if isinstance(metadata, dict) else {}


def _as_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def resolve_payer(data):
    """The account a charge was made for: metadata.userId, else the customer email."""
    User = get_user_model()
    user_id = _as_int(_metadata(data).get('userId'))
    if user_id:
        user = User.objects.filter(pk=user_id).first()
        if user:
            return user
    email = (data.get('customer') or {}).get('email')
    if email:
        return User.objects.filter(email__iexact=email).first()
    return None


def fulfil_charge(data, user):
    """
    Record a successful Paystack charge and enrol `user`.

    `data` is the `data` object from Paystack's verify response or
    charge.success webhook.  `user` is the account to enrol.

    Returns the Payment.  Raises FulfilmentError when the charge must not
    grant access.
    """
    reference = data.get('reference')
    if not reference:
        raise FulfilmentError('Missing payment reference.')
    if data.get('status') != 'success':
        raise FulfilmentError('Transaction not successful.')

    metadata = _metadata(data)
    paid_for_user_id = _as_int(metadata.get('userId'))
    if paid_for_user_id and user and paid_for_user_id != user.id:
        raise FulfilmentError('This payment belongs to a different account.', 403)

    course_id = _as_int(metadata.get('courseId'))
    if not course_id:
        raise FulfilmentError('Course ID missing in transaction metadata.')
    course = Course.objects.filter(pk=course_id).first()
    if not course:
        raise FulfilmentError('Course not found.', 404)

    amount_paid = Decimal(str(data.get('amount') or 0)) / 100
    currency = (data.get('currency') or '').upper()
    expected_currency = getattr(settings, 'PAYSTACK_CURRENCY', 'KES').upper()
    email = (data.get('customer') or {}).get('email') or (user.email if user else '')

    with transaction.atomic():
        # The browser and the webhook often confirm the same charge at the same
        # moment.  get_or_create survives losing that race on the unique
        # reference; the row lock then makes them take turns.
        payment, _ = Payment.objects.get_or_create(
            reference=reference,
            defaults={'user': user, 'course': course, 'amount': amount_paid,
                      'email': email, 'provider': 'paystack'},
        )
        payment = Payment.objects.select_for_update().get(pk=payment.pk)
        if payment.user_id and user and payment.user_id != user.id:
            raise FulfilmentError('This payment reference has already been used by another account.', 409)

        payment.user = payment.user or user
        payment.course = course
        payment.amount = amount_paid
        payment.email = email
        payment.payment_method = _CHANNEL_TO_METHOD.get(data.get('channel'), payment.payment_method)

        wrong_currency = currency != expected_currency
        rejected = wrong_currency or amount_paid < course.price
        if rejected:
            # Kept (not rolled back) so admins can review and refund it.
            payment.status = 'failed'
            payment.notes = (
                f'Rejected: paid {currency} {amount_paid}, '
                f'course price {expected_currency} {course.price}.'
            )
            payment.save()
        else:
            payment.status = 'success'
            payment.verified_at = payment.verified_at or timezone.now()
            payment.save()
            if payment.user:
                grant_enrollment(payment.user, course)
            else:
                logger.warning('Paid charge ref=%s has no matching account; enrollment pending.', reference)

    if rejected:
        logger.warning('Rejected charge ref=%s: %s', reference, payment.notes)
        reason = (
            f'This payment was not made in {expected_currency}.' if wrong_currency
            else 'The amount paid does not match the course price.'
        )
        raise FulfilmentError(f'{reason} Please contact support with your payment reference.')
    return payment
