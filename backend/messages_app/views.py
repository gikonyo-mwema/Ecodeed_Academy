"""
Views for the Messages & Newsletter app.

Endpoints (matching the frontend API contracts):
    POST   /api/messages/newsletter/subscribe   — subscribe an email
    GET    /api/messages/newsletter/unsubscribe  — unsubscribe via token
    GET    /api/messages/newsletter/stats        — admin-only subscriber stats
    POST   /api/messages/contact                 — submit a contact form
    POST   /api/messages/broadcast/              — admin sends a broadcast email
    GET    /api/messages/broadcast/              — admin lists past campaigns
    POST   /api/courses/<id>/notify/             — instructor notifies enrolled students
                                                   (defined in courses app or routed here)
"""

import logging
from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db.models import Q
from django.utils import timezone
from django.http import HttpResponse
from django.template.loader import render_to_string
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from .throttles import ContactFormThrottle, CourseNotifyThrottle, NewsletterSubscribeThrottle

from .models import NewsletterSubscriber, EmailCampaign, Announcement, MarketingOptOut
from .audience import (
    campaign_html, clean_course_update_body, email_for_unsubscribe_token, resolve_audience,
)
from leads.models import Lead
from .serializers import (
    NewsletterSubscribeSerializer,
    ContactMessageSerializer,
    EmailCampaignCreateSerializer,
    EmailCampaignListSerializer,
    AnnouncementSerializer,
)
from .email_utils import (
    send_transactional_email,
    add_contact_to_brevo_list,
    remove_contact_from_brevo_list,
)

# ═══════════════════════════════════════════════════════════════════════════════
# CELERY ASYNC EMAIL TASKS
# ═══════════════════════════════════════════════════════════════════════════════
# Import Celery tasks for async email processing.
# Instead of waiting for emails to send (5-20 seconds), we queue the tasks
# in Redis and return instantly. Celery workers process emails in background.
# See messages_app/tasks.py for task implementations and documentation.

from .tasks import (
    send_newsletter_confirmation_email,
    send_newsletter_welcome_email,
    send_contact_admin_notification,
    send_contact_confirmation,
    send_bulk_broadcast,
    sync_unsubscribe_to_brevo,
)

CAMPAIGN_APPROVAL_THRESHOLD = 500
ANNOUNCEMENT_CACHE_KEY = 'announcement:active'

logger = logging.getLogger(__name__)


# ────────────────────────────────────────────────────────────────────
# Newsletter Subscribe
# ────────────────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([NewsletterSubscribeThrottle])
def newsletter_subscribe(request):
    """
    Start the double opt-in flow.

    1. Create subscriber as PENDING (or re-use existing pending row).
    2. Send a confirmation email with a unique token link.
    3. Subscriber becomes ACTIVE only after clicking that link.

    Expected payload:  { "email": "...", "source": "homepage" }
    Frontend calls:    POST /api/messages/newsletter/subscribe
    """
    serializer = NewsletterSubscribeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    email = serializer.validated_data['email'].lower()
    source = serializer.validated_data.get('source', 'website')

    subscriber, created = NewsletterSubscriber.objects.get_or_create(
        email=email,
        defaults={
            'source': source,
            'status': NewsletterSubscriber.Status.PENDING,
            'user': request.user if request.user.is_authenticated else None,
        },
    )

    if not created:
        if subscriber.status == NewsletterSubscriber.Status.ACTIVE:
            return Response(
                {'message': 'You are already subscribed!'},
                status=status.HTTP_200_OK,
            )
        # PENDING or UNSUBSCRIBED → reset to PENDING and re-send confirmation
        subscriber.status = NewsletterSubscriber.Status.PENDING
        subscriber.unsubscribed_at = None
        subscriber.confirmed_at = None
        subscriber.save(update_fields=['status', 'unsubscribed_at', 'confirmed_at'])

    # Build confirmation link
    site_url = settings.SITE_URL.rstrip('/')
    confirm_url = f"{site_url}/newsletter/confirm?token={subscriber.token}"

    try:
        html_content = render_to_string('emails/newsletter_confirm.html', {
            'email': email,
            'confirm_url': confirm_url,
            'site_url': site_url,
        })
    except Exception:
        html_content = (
            f'<h2>Confirm your subscription</h2>'
            f'<p>Please click the link below to confirm your Ecodeed '
            f'newsletter subscription:</p>'
            f'<p><a href="{confirm_url}">Confirm Subscription</a></p>'
            f'<p>If you did not request this, you can safely ignore this email.</p>'
        )

    # ─────────────────────────────────────────────────────────────────────────────
    # ASYNC: Queue email task instead of sending synchronously
    # ─────────────────────────────────────────────────────────────────────────────
    # This call returns instantly (adds task to Redis queue).
    # Celery worker will process the email in the background.
    # Even if Brevo is slow or network issues occur, user still gets instant response.
    
    try:
        send_newsletter_confirmation_email.delay(
            email=email,
            confirm_url=confirm_url,
            site_url=site_url,
        )
    except Exception:
        logger.exception('Failed to queue newsletter confirmation email for %s', email)
        return Response(
            {
                'message': (
                    'Your email was saved, but the confirmation email could not be queued. '
                    'Please try again later.'
                ),
                'saved': True,
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    # ✅ Return success immediately (task is queued, not yet sent)
    # User doesn't wait for email delivery
    return Response(
        {'message': 'Please check your email to confirm your subscription.'},
        status=status.HTTP_201_CREATED,
    )


# ────────────────────────────────────────────────────────────────────
# Newsletter Unsubscribe
# ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def newsletter_unsubscribe(request):
    """
    Unsubscribe from marketing email.

    GET /api/v1/messages/newsletter/unsubscribe?token=<token>

    Accepts a newsletter subscriber token (UUID, from newsletter emails) or a
    signed campaign token (from broadcast footers). Either way the address
    is added to MarketingOptOut, so no broadcast audience reaches it again,
    and any active newsletter subscription or lead consent is withdrawn.
    """
    token = request.query_params.get('token')
    if not token:
        return Response(
            {'message': 'Missing unsubscribe token.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        email = NewsletterSubscriber.objects.get(token=token).email
    except (NewsletterSubscriber.DoesNotExist, ValueError, ValidationError):
        email = email_for_unsubscribe_token(token)
    if not email:
        return Response(
            {'message': 'Invalid or expired unsubscribe link.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    email = email.strip().lower()
    _, created = MarketingOptOut.objects.get_or_create(email=email)
    Lead.objects.filter(email__iexact=email, marketing_consent=True).update(marketing_consent=False)
    subscriber = NewsletterSubscriber.objects.filter(
        email__iexact=email, status=NewsletterSubscriber.Status.ACTIVE,
    ).first()
    if subscriber:
        subscriber.status = NewsletterSubscriber.Status.UNSUBSCRIBED
        subscriber.unsubscribed_at = timezone.now()
        subscriber.save(update_fields=['status', 'unsubscribed_at'])
        # Remove from Brevo list asynchronously (retried on failure)
        sync_unsubscribe_to_brevo.delay(subscriber.email)

    if not created and not subscriber:
        return Response(
            {'message': 'You have already been unsubscribed.'},
            status=status.HTTP_200_OK,
        )
    return Response(
        {'message': 'You have been successfully unsubscribed.'},
        status=status.HTTP_200_OK,
    )


# ────────────────────────────────────────────────────────────────────
# Newsletter Confirm (Double Opt-In)
# ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def newsletter_confirm(request):
    """
    Complete the double opt-in flow.

    The subscriber clicks a link in their confirmation email which hits:
        GET /api/messages/newsletter/confirm?token=<uuid>

    On success the subscriber status flips to ACTIVE, a welcome email
    is sent, and the contact is synced to Brevo.
    """
    token = request.query_params.get('token')
    if not token:
        return Response(
            {'message': 'Missing confirmation token.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        subscriber = NewsletterSubscriber.objects.get(token=token)
    except (NewsletterSubscriber.DoesNotExist, ValueError):
        return Response(
            {'message': 'Invalid or expired confirmation link.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    if subscriber.status == NewsletterSubscriber.Status.ACTIVE:
        return Response(
            {'message': 'Your subscription is already confirmed!'},
            status=status.HTTP_200_OK,
        )

    # Activate
    subscriber.status = NewsletterSubscriber.Status.ACTIVE
    subscriber.confirmed_at = timezone.now()
    subscriber.save(update_fields=['status', 'confirmed_at'])
    # Confirming again is an explicit opt-in, so lift any earlier opt-out.
    MarketingOptOut.objects.filter(email__iexact=subscriber.email).delete()

    # Build unsubscribe URL
    site_url = settings.SITE_URL.rstrip('/')
    unsubscribe_url = f"{site_url}/unsubscribe?token={subscriber.token}"

    # ─────────────────────────────────────────────────────────────────────────────
    # ASYNC: Queue welcome email task + Brevo sync (all in one Celery task)
    # ─────────────────────────────────────────────────────────────────────────────
    # The task handles:
    #   1. Render welcome email template
    #   2. Send via Brevo API
    #   3. Add contact to Brevo list (for future marketing campaigns)
    #   4. Automatic retry if temporary failures occur
    # All happens in background after this endpoint returns.
    
    send_newsletter_welcome_email.delay(
        email=subscriber.email,
        unsubscribe_url=unsubscribe_url,
        site_url=site_url,
    )

    return Response(
        {'message': 'Your subscription has been confirmed! Welcome aboard 🌿'},
        status=status.HTTP_200_OK,
    )


# ────────────────────────────────────────────────────────────────────
# Newsletter Stats (Admin)
# ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([IsAdminUser])
def newsletter_stats(request):
    """
    Return subscriber statistics for the admin dashboard.

    Frontend calls:  GET /api/messages/newsletter/stats
    Expected response shape (matching DashNewsletter.jsx):
    {
      "data": {
        "totalSubscribers": <int>,
        "totalUnsubscribed": <int>,
        "recentSubscribers": [ { "_id": ..., "email": ..., "subscribedAt": ..., "source": ... } ]
      }
    }
    """
    total_active = NewsletterSubscriber.objects.filter(
        status=NewsletterSubscriber.Status.ACTIVE,
    ).count()
    total_unsubscribed = NewsletterSubscriber.objects.filter(
        status=NewsletterSubscriber.Status.UNSUBSCRIBED,
    ).count()

    recent = NewsletterSubscriber.objects.filter(
        status=NewsletterSubscriber.Status.ACTIVE,
    ).order_by('-subscribed_at')[:20]

    recent_data = [
        {
            '_id': str(sub.id),
            'email': sub.email,
            'subscribedAt': sub.subscribed_at.isoformat(),
            'source': sub.source,
        }
        for sub in recent
    ]

    return Response({
        'data': {
            'totalSubscribers': total_active,
            'totalUnsubscribed': total_unsubscribed,
            'recentSubscribers': recent_data,
        }
    })


# ────────────────────────────────────────────────────────────────────
# Contact Form
# ────────────────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([ContactFormThrottle])
def contact_create(request):
    """
    Save a contact form submission and send notification emails asynchronously.

    Frontend calls:  POST /api/messages/contact
    Payload: { "name": ..., "email": ..., "subject": ..., "message": ... }
    
    ASYNC PROCESSING:
    ────────────────
    Two emails are sent in parallel via Celery tasks:
      1. Admin notification (with reply-to set to visitor's email)
      2. Confirmation email to the visitor
    User gets instant response without waiting for email delivery.
    """
    serializer = ContactMessageSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    contact = serializer.save()

    # ─────────────────────────────────────────────────────────────────────────────
    # ASYNC: Queue admin notification email
    # ─────────────────────────────────────────────────────────────────────────────
    send_contact_admin_notification.delay(
        admin_email=settings.ADMIN_CONTACT_EMAIL,
        admin_name=settings.ADMIN_CONTACT_NAME,
        from_name=contact.name,
        from_email=contact.email,
        subject=contact.subject,
        message=contact.message,
    )

    # ─────────────────────────────────────────────────────────────────────────────
    # ASYNC: Queue visitor confirmation email
    # ─────────────────────────────────────────────────────────────────────────────
    send_contact_confirmation.delay(
        visitor_email=contact.email,
        visitor_name=contact.name,
        site_url=settings.SITE_URL,
    )

    # ✅ Return success immediately (both tasks queued, emails sent in background)
    return Response(
        {'message': 'Your message has been sent successfully!'},
        status=status.HTTP_201_CREATED,
    )


# ────────────────────────────────────────────────────────────────────
# Email Broadcast (Admin)
# ────────────────────────────────────────────────────────────────────

@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def broadcast(request):
    """
    GET  — list past email campaigns.
    POST — create and send a new broadcast.

    POST payload:
    {
        "subject": "...",
        "body": "<html>...</html>",
        "audience_type": "all_students" | "all_users" | "newsletter" | "course_students",
        "course": <course_id>   (required only when audience_type == "course_students")
    }
    
    ASYNC PROCESSING:
    ────────────────
    Instead of waiting for all emails to send (can take minutes), we:
      1. Create the campaign record with status='SENDING'
      2. Queue the send_bulk_broadcast Celery task
      3. Return instantly to admin
      4. Celery worker processes emails in background
      5. Campaign status updated to 'SENT' or 'FAILED' when complete
    Admin can check campaign status in dashboard without waiting.
    """
    if request.method == 'GET':
        campaigns = EmailCampaign.objects.select_related('sent_by').all()
        serializer = EmailCampaignListSerializer(campaigns, many=True)
        return Response(serializer.data)

    # POST — create & queue async send
    serializer = EmailCampaignCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    scheduled_at = serializer.validated_data.get('scheduled_at')
    campaign = serializer.save(sent_by=request.user, status=EmailCampaign.Status.DRAFT)
    recipients = resolve_audience(campaign)

    if not recipients:
        campaign.delete()  # nothing was sent; keep it out of the history
        return Response(
            {'message': 'No recipients found for the selected audience.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if len(recipients) > CAMPAIGN_APPROVAL_THRESHOLD:
        campaign.status = EmailCampaign.Status.APPROVAL_REQUIRED
        campaign.recipient_count = len(recipients)
        campaign.save(update_fields=['status', 'recipient_count'])
        return Response({
            'message': f'Campaign requires approval because it targets {len(recipients)} recipients.',
            'campaign_id': campaign.id,
            'recipients_count': len(recipients),
            'status': campaign.status,
        }, status=status.HTTP_202_ACCEPTED)

    # Scheduled campaigns stay SCHEDULED; the dispatch_due_campaigns beat
    # task queues them when due. Immediate ones are queued now.
    _queue_campaign(campaign)

    if campaign.status == EmailCampaign.Status.SCHEDULED:
        msg = f"Broadcast scheduled for {scheduled_at.strftime('%Y-%m-%d %H:%M UTC')} — {len(recipients)} recipients."
    else:
        msg = f"Broadcast queued for {len(recipients)} recipients. Check campaign status in dashboard."

    return Response(
        {
            'message': msg,
            'campaign_id': campaign.id,
            'recipients_count': len(recipients),
            'status': campaign.status.upper(),
        },
        status=status.HTTP_201_CREATED,
    )


def _other_admin_exists(user):
    from django.contrib.auth import get_user_model
    return get_user_model().objects.filter(is_staff=True, is_active=True).exclude(pk=user.pk).exists()


def _queue_campaign(campaign):
    """Mark a campaign SCHEDULED (future send time) or SENDING and queue it."""
    if campaign.scheduled_at and campaign.scheduled_at > timezone.now():
        campaign.status = EmailCampaign.Status.SCHEDULED
        campaign.save(update_fields=['status'])
        return
    campaign.status = EmailCampaign.Status.SENDING
    campaign.save(update_fields=['status'])
    send_bulk_broadcast.delay(campaign.id)


@api_view(['POST'])
@permission_classes([IsAdminUser])
def campaign_preview(request):
    serializer = EmailCampaignCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    campaign = serializer.save(sent_by=request.user)
    recipients = resolve_audience(campaign)
    campaign.delete()
    return Response({
        'count': len(recipients),
        'sample': recipients[:20],
        'requires_approval': len(recipients) > CAMPAIGN_APPROVAL_THRESHOLD,
    })


@api_view(['POST'])
@permission_classes([IsAdminUser])
def campaign_test_email(request):
    subject = request.data.get('subject', '').strip()
    body = request.data.get('body', '')
    email = request.data.get('email', '').strip().lower()
    if not subject or not body or not email:
        return Response({'message': 'Subject, body, and test email are required.'}, status=400)
    from rest_framework import serializers as drf_serializers
    try:
        email = drf_serializers.EmailField().run_validation(email)
    except drf_serializers.ValidationError:
        return Response({'message': 'Enter a valid test email address.'}, status=400)
    send_transactional_email(
        to_email=email,
        to_name=email.split('@')[0],
        subject=f'[TEST] {subject}',
        html_content=campaign_html(body, unsubscribe_token='test-preview'),
    )
    return Response({'message': f'Test email queued for {email}.'})


@api_view(['POST'])
@permission_classes([IsAdminUser])
def campaign_action(request, pk, action):
    try:
        campaign = EmailCampaign.objects.get(pk=pk)
    except EmailCampaign.DoesNotExist:
        return Response({'message': 'Campaign not found.'}, status=404)
    if action == 'cancel' and campaign.status in (EmailCampaign.Status.SCHEDULED, EmailCampaign.Status.APPROVAL_REQUIRED):
        campaign.status = EmailCampaign.Status.CANCELLED
        campaign.save(update_fields=['status'])
        return Response({'message': 'Campaign cancelled.'})
    if action == 'approve' and campaign.status == EmailCampaign.Status.APPROVAL_REQUIRED:
        # Approval is a second pair of eyes: the creator may only approve
        # when there is no other active admin to ask.
        if campaign.sent_by_id == request.user.id and _other_admin_exists(request.user):
            return Response(
                {'message': 'Another admin must approve a campaign you created.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        _queue_campaign(campaign)
        return Response({'message': 'Campaign approved and queued.'})
    if action == 'retry' and campaign.status in (
        EmailCampaign.Status.FAILED, EmailCampaign.Status.PARTIALLY_SENT,
    ):
        # The task skips addresses already marked SENT, so only failed
        # (and never-attempted) recipients are emailed.
        campaign.status = EmailCampaign.Status.SENDING
        campaign.save(update_fields=['status'])
        send_bulk_broadcast.delay(campaign.id)
        return Response({'message': 'Retrying failed recipients.'})
    return Response({'message': 'This campaign cannot be changed in its current state.'}, status=400)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def newsletter_export(request):
    subscribers = NewsletterSubscriber.objects.filter(status=NewsletterSubscriber.Status.ACTIVE).order_by('email')
    response = HttpResponse(content_type='text/csv')
    response['Content-Disposition'] = 'attachment; filename="newsletter_subscribers.csv"'
    rows = ['Email,Subscribed Date,Source']
    rows.extend(f'{s.email},{s.subscribed_at.isoformat()},{s.source}' for s in subscribers)
    response.content = '\n'.join(rows)
    return response


# ────────────────────────────────────────────────────────────────────
# Course Notification (Instructor)
# ────────────────────────────────────────────────────────────────────

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([CourseNotifyThrottle])
def course_notify_students(request, course_id):
    """
    Instructor messages all enrolled students of a course.

    URL:     /api/v1/courses/<course_id>/notify/
    GET  — the 20 most recent updates sent for this course.
    POST — { "subject": "...", "body": "<html>...</html>" } queues a new one.

    Only the course instructor or an admin can use this endpoint.
    """
    from courses.models import Course

    try:
        course = Course.objects.get(id=course_id)
    except Course.DoesNotExist:
        return Response(
            {'message': 'Course not found.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    # Permission: only course instructor or admin/staff
    user = request.user
    is_instructor = course.instructor_id is not None and course.instructor_id == user.id
    if not (user.is_staff or user.is_superuser or is_instructor):
        return Response(
            {'message': 'You do not have permission to send notifications for this course.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    if request.method == 'GET':
        updates = (
            EmailCampaign.objects
            .filter(course=course, is_course_update=True)
            .order_by('-created_at')
            .values('id', 'subject', 'status', 'recipient_count', 'created_at', 'sent_at')[:20]
        )
        return Response(list(updates))

    subject = request.data.get('subject', '').strip()
    body = request.data.get('body', '').strip()

    if not subject or not body:
        return Response(
            {'message': 'Subject and body are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    body = clean_course_update_body(body)
    if not body:
        return Response(
            {'message': 'The message has no text left after removing unsupported HTML.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Sent through the campaign pipeline (Celery, per-student delivery logs,
    # safe retries). The audience is resolved again when the task runs.
    campaign = EmailCampaign(
        subject=subject,
        body=body,
        audience_type=EmailCampaign.AudienceType.COURSE_STUDENTS,
        course=course,
        is_course_update=True,
        sent_by=user,
    )
    recipient_count = len(resolve_audience(campaign))
    if not recipient_count:
        return Response(
            {'message': 'No active students enrolled in this course.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    campaign.save()
    _queue_campaign(campaign)

    return Response(
        {
            'message': f"Notification queued for {recipient_count} students.",
            'queued': recipient_count,
            'campaign_id': campaign.id,
        },
        status=status.HTTP_202_ACCEPTED,
    )


# ────────────────────────────────────────────────────────────────────
# Announcements
# ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def announcement_active(request):
    """
    Return the latest active announcement (public).
    Called by the Header component on every page load, so the answer is
    cached for up to a minute (never past the banner's own expiry); any
    admin change clears the cache.
    """
    cached = cache.get(ANNOUNCEMENT_CACHE_KEY)
    if cached is None:
        now = timezone.now()
        ann = Announcement.objects.filter(
            is_active=True,
        ).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=now)
        ).first()
        cached = AnnouncementSerializer(ann).data if ann else {}
        timeout = 60
        if ann and ann.expires_at:
            timeout = max(1, min(timeout, int((ann.expires_at - now).total_seconds())))
        cache.set(ANNOUNCEMENT_CACHE_KEY, cached, timeout)
    if not cached:
        return Response(None, status=status.HTTP_204_NO_CONTENT)
    return Response(cached)


@api_view(['GET', 'POST'])
@permission_classes([IsAdminUser])
def announcement_list_create(request):
    """
    GET  — list all announcements (admin).
    POST — create a new announcement (admin).
    """
    if request.method == 'GET':
        qs = Announcement.objects.all()
        return Response(AnnouncementSerializer(qs, many=True).data)

    serializer = AnnouncementSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    cache.delete(ANNOUNCEMENT_CACHE_KEY)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['PUT', 'PATCH', 'DELETE'])
@permission_classes([IsAdminUser])
def announcement_detail(request, pk):
    """
    PUT/PATCH — update an announcement (admin).
    DELETE   — remove an announcement (admin).
    """
    try:
        ann = Announcement.objects.get(pk=pk)
    except Announcement.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        ann.delete()
        cache.delete(ANNOUNCEMENT_CACHE_KEY)
        return Response(status=status.HTTP_204_NO_CONTENT)

    serializer = AnnouncementSerializer(ann, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    cache.delete(ANNOUNCEMENT_CACHE_KEY)
    return Response(serializer.data)
