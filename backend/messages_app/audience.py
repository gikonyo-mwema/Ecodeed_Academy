"""
Broadcast audiences and unsubscribe links.

Shared by the broadcast views (preview, recipient counts) and the
send_bulk_broadcast task, which resolves the audience at send time so
people who unsubscribe after a campaign is scheduled are not emailed.
"""

import html

import nh3
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing

from courses.models import Enrollment
from leads.models import Lead

from .models import EmailCampaign, EmailDeliveryLog, MarketingOptOut, NewsletterSubscriber

UNSUBSCRIBE_SALT = 'messages.campaign-unsubscribe'
# Brevo fills this per recipient from the message version's params.
UNSUBSCRIBE_TOKEN_PARAM = '{{ params.unsubscribe_token }}'


def resolve_audience(campaign):
    """
    Return [{'email': ..., 'name': ...}] for *campaign*, one entry per
    address (lower-cased), excluding marketing opt-outs. Course updates
    are service email, so opt-outs do not apply to them. Lead audiences
    skip people already enrolled (in that course, for course leads).
    """
    User = get_user_model()
    audience = campaign.audience_type
    Audience = EmailCampaign.AudienceType

    if audience == Audience.ALL_USERS:
        rows = _users(User.objects.filter(is_active=True))
    elif audience == Audience.ALL_STUDENTS:
        # A student is anyone with an enrollment; the STUDENT role is unused.
        student_ids = Enrollment.objects.values_list('user_id', flat=True)
        rows = _users(User.objects.filter(is_active=True, id__in=student_ids))
    elif audience == Audience.ALL_MENTORS:
        rows = _users(User.objects.filter(is_active=True, user_type='MENTOR'))
    elif audience == Audience.COURSE_STUDENTS:
        if not campaign.course_id:
            return []
        student_ids = (
            Enrollment.objects
            .filter(course_id=campaign.course_id, status='active')
            .values_list('user_id', flat=True)
        )
        rows = _users(User.objects.filter(is_active=True, id__in=student_ids))
    elif audience == Audience.NEWSLETTER_SUBSCRIBERS:
        emails = (
            NewsletterSubscriber.objects
            .filter(status=NewsletterSubscriber.Status.ACTIVE)
            .values_list('email', flat=True)
        )
        rows = [(email, '') for email in emails]
    elif audience == Audience.INDIVIDUAL:
        rows = [(email, '') for email in campaign.recipient_emails]
    elif audience in (Audience.LEADS, Audience.COURSE_LEADS):
        leads = Lead.objects.filter(marketing_consent=True)
        if audience == Audience.COURSE_LEADS:
            leads = leads.filter(course_id=campaign.lead_course_id)
        if campaign.lead_status:
            leads = leads.filter(conversion_status=campaign.lead_status)
        enrolled = Enrollment.objects.all()
        if audience == Audience.COURSE_LEADS:
            enrolled = enrolled.filter(course_id=campaign.lead_course_id)
        excluded = {
            e.lower() for e in User.objects.filter(
                id__in=enrolled.values_list('user_id', flat=True),
            ).values_list('email', flat=True)
        }
        rows = [
            (email, '') for email in leads.values_list('email', flat=True)
            if (email or '').strip().lower() not in excluded
        ]
    else:
        return []

    opted_out = (
        set() if campaign.is_course_update
        else set(MarketingOptOut.objects.values_list('email', flat=True))
    )
    recipients, seen = [], set()
    for email, name in rows:
        email = (email or '').strip().lower()
        if email and email not in seen and email not in opted_out:
            seen.add(email)
            recipients.append({'email': email, 'name': name})
    return recipients


def _users(queryset):
    return [(u.email, u.get_full_name()) for u in queryset.only('email', 'first_name', 'last_name')]


def make_unsubscribe_token(delivery_log_id):
    """Signed, non-expiring token naming a delivery log row (no email in the URL)."""
    return signing.dumps(delivery_log_id, salt=UNSUBSCRIBE_SALT)


def email_for_unsubscribe_token(token):
    """Return the address a campaign unsubscribe token belongs to, or None."""
    try:
        log_id = signing.loads(token, salt=UNSUBSCRIBE_SALT)
    except signing.BadSignature:
        return None
    return (
        EmailDeliveryLog.objects
        .filter(pk=log_id)
        .values_list('recipient_email', flat=True)
        .first()
    )


def campaign_html(body, unsubscribe_token=UNSUBSCRIBE_TOKEN_PARAM):
    """Campaign body plus the marketing footer with a working unsubscribe link."""
    unsubscribe_url = f'{settings.SITE_URL.rstrip("/")}/unsubscribe?token={unsubscribe_token}'
    footer = (
        '<hr><p style="font-size:12px;color:#666">'
        'You are receiving this email from Ecodeed. '
        f'<a href="{unsubscribe_url}">Unsubscribe from marketing emails</a>.'
        '</p>'
    )
    return f'{body}{footer}'


# Formatting plus links; no scripts, styles, forms or event attributes.
COURSE_UPDATE_TAGS = {
    'a', 'b', 'blockquote', 'br', 'code', 'em', 'h1', 'h2', 'h3', 'h4', 'hr',
    'i', 'li', 'ol', 'p', 'pre', 'strong', 'u', 'ul',
}


def clean_course_update_body(body):
    """Instructor-written HTML reduced to safe formatting and links."""
    return nh3.clean(body, tags=COURSE_UPDATE_TAGS, attributes={'a': {'href'}}).strip()


def course_update_html(body, course):
    """Instructor update plus a footer saying why the student received it."""
    title = html.escape(course.title) if course else 'your course'
    footer = (
        '<hr><p style="font-size:12px;color:#666">'
        f'You are receiving this because you are enrolled in {title} on Ecodeed.'
        '</p>'
    )
    return f'{body}{footer}'
