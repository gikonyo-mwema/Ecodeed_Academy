"""
Tests for the Messages & Newsletter app.
"""

from unittest import mock

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework import status

from .models import NewsletterSubscriber, ContactMessage

# Emails are queued to Celery; these tests cover the endpoints, not delivery.
QUEUED_EMAIL_TASKS = (
    'send_newsletter_confirmation_email',
    'send_newsletter_welcome_email',
    'send_contact_admin_notification',
    'send_contact_confirmation',
    'sync_unsubscribe_to_brevo',
)


class EndpointTestCase(TestCase):
    def setUp(self):
        cache.clear()  # throttle counters
        self.client = APIClient()
        for name in QUEUED_EMAIL_TASKS:
            patcher = mock.patch(f'messages_app.views.{name}.delay')
            patcher.start()
            self.addCleanup(patcher.stop)


class NewsletterSubscribeTests(EndpointTestCase):
    """Tests for the newsletter subscribe endpoint."""

    def setUp(self):
        super().setUp()
        self.url = '/api/v1/messages/newsletter/subscribe'

    def test_subscribe_new_email(self):
        resp = self.client.post(self.url, {'email': 'test@example.com'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            NewsletterSubscriber.objects.filter(email='test@example.com').exists()
        )

    def test_subscribe_duplicate_pending_email_resends_confirmation(self):
        self.client.post(self.url, {'email': 'dup@example.com'}, format='json')
        resp = self.client.post(self.url, {'email': 'dup@example.com'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(NewsletterSubscriber.objects.filter(email='dup@example.com').count(), 1)

    def test_subscribe_already_active_email(self):
        NewsletterSubscriber.objects.create(email='on@example.com', status=NewsletterSubscriber.Status.ACTIVE)
        resp = self.client.post(self.url, {'email': 'on@example.com'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    def test_subscribe_invalid_email(self):
        resp = self.client.post(self.url, {'email': 'not-an-email'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_resubscribe_after_unsubscribe(self):
        self.client.post(self.url, {'email': 'resub@example.com'}, format='json')
        sub = NewsletterSubscriber.objects.get(email='resub@example.com')
        sub.status = NewsletterSubscriber.Status.UNSUBSCRIBED
        sub.save()
        resp = self.client.post(self.url, {'email': 'resub@example.com'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        sub.refresh_from_db()
        # Double opt-in: back to pending until the new confirmation link is clicked.
        self.assertEqual(sub.status, NewsletterSubscriber.Status.PENDING)


class NewsletterUnsubscribeTests(EndpointTestCase):
    """Tests for the newsletter unsubscribe endpoint."""

    def setUp(self):
        super().setUp()
        self.subscriber = NewsletterSubscriber.objects.create(
            email='unsub@example.com',
            status=NewsletterSubscriber.Status.ACTIVE,
        )
        self.url = '/api/v1/messages/newsletter/unsubscribe'

    def test_unsubscribe_with_valid_token(self):
        resp = self.client.get(self.url, {'token': str(self.subscriber.token)})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.subscriber.refresh_from_db()
        self.assertEqual(self.subscriber.status, NewsletterSubscriber.Status.UNSUBSCRIBED)

    def test_unsubscribe_with_invalid_token(self):
        resp = self.client.get(self.url, {'token': '00000000-0000-0000-0000-000000000000'})
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_unsubscribe_missing_token(self):
        resp = self.client.get(self.url)
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)


class ContactMessageTests(EndpointTestCase):
    """Tests for the contact form endpoint."""

    def setUp(self):
        super().setUp()
        self.url = '/api/v1/messages/contact'

    def test_create_contact_message(self):
        data = {
            'name': 'John Doe',
            'email': 'john@example.com',
            'subject': 'Inquiry',
            'message': 'I have a question about your courses.',
        }
        resp = self.client.post(self.url, data, format='json')
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(ContactMessage.objects.filter(email='john@example.com').exists())

    def test_create_contact_message_missing_fields(self):
        resp = self.client.post(self.url, {'email': 'john@example.com'}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
