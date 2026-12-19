"""
Celery tasks for the users app.
"""

import logging
from html import escape

from celery import shared_task
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60, time_limit=30)
def send_password_reset_email(self, user_id: int):
    """
    Email a password-reset link to *user_id*.

    The token is generated here, not by the caller, so the link never sits
    in the broker or in task arguments, and is never logged.
    """
    from messages_app.email_utils import send_transactional_email

    User = get_user_model()
    user = User.objects.filter(pk=user_id, is_active=True).first()
    if not user:
        return {'success': False}

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    frontend = getattr(settings, 'FRONTEND_URL', '').rstrip('/')
    link = f'{frontend}/reset-password?uid={uid}&token={token}'
    hours = max(1, settings.PASSWORD_RESET_TIMEOUT // 3600)
    name = escape(user.first_name or 'there')

    html_content = (
        f'<p>Hi {name},</p>'
        f'<p>Someone asked to reset the password for your Ecodeed account. '
        f'If that was you, choose a new password here:</p>'
        f'<p><a href="{escape(link)}" style="display:inline-block;padding:10px 18px;'
        f'background:#1e5e45;color:#ffffff;border-radius:6px;text-decoration:none">'
        f'Reset my password</a></p>'
        f'<p>This link works once and expires in {hours} hour{"s" if hours != 1 else ""}. '
        f'If you didn\'t ask for this, you can ignore this email; your password stays the same.</p>'
        f'<p>— The Ecodeed Team</p>'
    )
    text_content = (
        f'Hi {user.first_name or "there"},\n\n'
        f'Reset your Ecodeed password here (expires in {hours} hour(s)):\n{link}\n\n'
        f"If you didn't ask for this, ignore this email.\n"
    )

    sent = send_transactional_email(
        to_email=user.email,
        to_name=user.first_name or user.email.split('@')[0],
        subject='Reset your Ecodeed password',
        html_content=html_content,
        text_content=text_content,
    )
    if not sent:
        logger.warning('Password reset email to user %s failed; retrying', user_id)
        raise self.retry(countdown=60 * (2 ** self.request.retries))
    logger.info('Password reset email sent to user %s', user_id)
    return {'success': True}
