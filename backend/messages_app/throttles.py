"""
Rate-limit classes for public-facing messages endpoints.

These protect the contact form and newsletter subscribe endpoints from
spam bots and abuse.  Rates are intentionally low because legitimate
visitors rarely submit these forms more than once per session.
"""

from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class ContactFormThrottle(AnonRateThrottle):
    """5 contact-form submissions per IP per hour."""
    rate = "5/hour"
    scope = "contact_form"


class NewsletterSubscribeThrottle(AnonRateThrottle):
    """5 newsletter subscriptions per IP per hour."""
    rate = "5/hour"
    scope = "newsletter_subscribe"


class CourseNotifyThrottle(UserRateThrottle):
    """5 course notifications per instructor per hour (each reaches a whole cohort)."""
    rate = "5/hour"
    scope = "course_notify"

    def allow_request(self, request, view):
        # Only sending counts; viewing past updates is not limited.
        if request.method != 'POST':
            return True
        return super().allow_request(request, view)
