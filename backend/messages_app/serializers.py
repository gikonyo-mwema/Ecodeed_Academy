"""
Serializers for the Messages & Newsletter app.
"""

from rest_framework import serializers
from .models import NewsletterSubscriber, ContactMessage, EmailCampaign, EmailDeliveryLog, Announcement


class NewsletterSubscribeSerializer(serializers.Serializer):
    """Validates the email submitted from the subscribe form."""
    email = serializers.EmailField()
    source = serializers.CharField(max_length=50, required=False, default='website')


class NewsletterUnsubscribeSerializer(serializers.Serializer):
    """Validates the token used for unsubscription."""
    token = serializers.UUIDField()


class NewsletterSubscriberSerializer(serializers.ModelSerializer):
    """Full representation of a subscriber (admin use)."""

    class Meta:
        model = NewsletterSubscriber
        fields = [
            'id', 'email', 'status', 'source',
            'subscribed_at', 'confirmed_at', 'unsubscribed_at',
        ]
        read_only_fields = fields


class ContactMessageSerializer(serializers.ModelSerializer):
    """Validates and creates a contact form submission."""

    class Meta:
        model = ContactMessage
        fields = ['id', 'name', 'email', 'subject', 'message', 'created_at']
        read_only_fields = ['id', 'created_at']


class ContactMessageListSerializer(serializers.ModelSerializer):
    """Read-only list representation for admin (includes is_read)."""

    class Meta:
        model = ContactMessage
        fields = [
            'id', 'name', 'email', 'subject', 'message',
            'is_read', 'created_at',
        ]
        read_only_fields = fields


class EmailCampaignCreateSerializer(serializers.ModelSerializer):
    """Used when an admin/instructor creates a new broadcast."""

    recipient_emails = serializers.ListField(
        child=serializers.EmailField(),
        required=False,
        allow_empty=True,
    )

    class Meta:
        model = EmailCampaign
        fields = [
            'id', 'subject', 'body', 'audience_type', 'course',
            'recipient_emails',
            'lead_status', 'lead_course_id',
            'scheduled_at', 'status', 'recipient_count', 'sent_at', 'created_at',
        ]
        read_only_fields = ['id', 'status', 'recipient_count', 'sent_at', 'created_at']

    def validate(self, attrs):
        audience_type = attrs.get('audience_type')
        recipient_emails = attrs.get('recipient_emails', [])

        if audience_type == EmailCampaign.AudienceType.INDIVIDUAL and not recipient_emails:
            raise serializers.ValidationError({
                'recipient_emails': 'Add at least one valid email address.',
            })
        if audience_type != EmailCampaign.AudienceType.INDIVIDUAL and recipient_emails:
            raise serializers.ValidationError({
                'recipient_emails': 'Specific recipients are only valid for that audience.',
            })
        if audience_type not in (
            EmailCampaign.AudienceType.LEADS,
            EmailCampaign.AudienceType.COURSE_LEADS,
        ) and (attrs.get('lead_status') or attrs.get('lead_course_id')):
            raise serializers.ValidationError({
                'lead_status': 'Lead filters are only valid for lead audiences.',
            })
        if audience_type == EmailCampaign.AudienceType.COURSE_LEADS and not attrs.get('lead_course_id'):
            raise serializers.ValidationError({
                'lead_course_id': 'Choose a course for course leads.',
            })

        attrs['recipient_emails'] = list(dict.fromkeys(
            email.strip().lower() for email in recipient_emails
        ))
        return attrs


class EmailCampaignListSerializer(serializers.ModelSerializer):
    """Read-only representation of past campaigns."""
    sent_by_email = serializers.EmailField(source='sent_by.email', read_only=True)

    class Meta:
        model = EmailCampaign
        fields = [
            'id', 'subject', 'audience_type', 'status',
            'recipient_count', 'sent_by_email', 'scheduled_at', 'sent_at', 'created_at',
        ]
        read_only_fields = fields


class AnnouncementSerializer(serializers.ModelSerializer):
    """Serializer for the site-wide announcement banner."""
    linkUrl = serializers.CharField(source='link_url', required=False, allow_blank=True)
    linkLabel = serializers.CharField(source='link_label', required=False, allow_blank=True)
    isActive = serializers.BooleanField(source='is_active', required=False)
    expiresAt = serializers.DateTimeField(source='expires_at', required=False, allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)
    updatedAt = serializers.DateTimeField(source='updated_at', read_only=True)

    class Meta:
        model = Announcement
        fields = [
            'id', 'text', 'link_url', 'linkUrl', 'link_label', 'linkLabel',
            'is_active', 'isActive', 'created_at', 'createdAt',
            'updated_at', 'updatedAt', 'expires_at', 'expiresAt',
        ]
        read_only_fields = ['id', 'created_at', 'createdAt', 'updated_at', 'updatedAt']
