import logging
from datetime import timedelta

from celery import shared_task
from django.db import DatabaseError, transaction
from django.db.models import Q
from django.utils import timezone
from kombu.exceptions import OperationalError

from .fulfilment import FulfilmentError, fulfil_charge, resolve_payer
from .models import PaystackWebhookEvent

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=5, default_retry_delay=30, time_limit=45)
def process_paystack_webhook_event(self, event_id):
    try:
        with transaction.atomic():
            event = PaystackWebhookEvent.objects.select_for_update().get(pk=event_id)
            if event.status != PaystackWebhookEvent.Status.PENDING:
                return {'status': event.status}

            event.attempts += 1
            event.save(update_fields=['attempts', 'updated_at'])

            try:
                fulfil_charge(event.payload, resolve_payer(event.payload))
            except FulfilmentError as exc:
                event.status = PaystackWebhookEvent.Status.FAILED
                event.last_error = exc.message
                event.save(update_fields=['status', 'last_error', 'updated_at'])
                logger.warning(
                    'Paystack webhook not fulfilled reference=%s: %s',
                    event.reference,
                    exc.message,
                )
                return {'status': event.status}

            event.status = PaystackWebhookEvent.Status.PROCESSED
            event.last_error = ''
            event.processed_at = timezone.now()
            event.save(update_fields=['status', 'last_error', 'processed_at', 'updated_at'])
            logger.info('Paystack webhook processed reference=%s', event.reference)
            return {'status': event.status}
    except DatabaseError as exc:
        logger.exception('Database error processing Paystack webhook event=%s', event_id)
        raise self.retry(exc=exc, countdown=min(30 * (2 ** self.request.retries), 300))


@shared_task
def requeue_pending_paystack_webhook_events():
    cutoff = timezone.now() - timedelta(minutes=2)
    event_ids = PaystackWebhookEvent.objects.filter(
        status=PaystackWebhookEvent.Status.PENDING,
    ).filter(
        Q(last_dispatched_at__isnull=True) | Q(last_dispatched_at__lt=cutoff),
    ).order_by('created_at').values_list('pk', flat=True)[:100]

    queued = 0
    for event_id in event_ids:
        try:
            process_paystack_webhook_event.delay(event_id)
        except OperationalError:
            logger.exception('Could not requeue Paystack webhook event=%s', event_id)
            break
        PaystackWebhookEvent.objects.filter(
            pk=event_id,
            status=PaystackWebhookEvent.Status.PENDING,
        ).update(last_dispatched_at=timezone.now())
        queued += 1
    return {'queued': queued}
