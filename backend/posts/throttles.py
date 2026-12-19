"""
Custom throttle classes for the posts API.

Prevents abuse of expensive endpoints (image upload). View counting
is de-duplicated in PostViewSet.count_view instead of throttled.
"""

from rest_framework.throttling import UserRateThrottle


class ImageUploadThrottle(UserRateThrottle):
    """Limit image uploads to 30/hour per authenticated user."""
    rate = "30/hour"
    scope = "image_upload"
