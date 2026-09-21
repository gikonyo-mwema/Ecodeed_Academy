from django.utils import timezone
from rest_framework import serializers
from .models import Lead

class LeadSerializer(serializers.ModelSerializer):
    """Serializer for Lead model."""
    
    class Meta:
        model = Lead
        fields = [
            'id',
            'email',
            'phone',
            'course_id',
            'course_slug',
            'course_title',
            'marketing_consent',
            'consented_at',
            'created_at',
            'updated_at',
            'contacted',
            'conversion_status',
            'notes'
        ]
        read_only_fields = [
            'id', 'created_at', 'updated_at', 'contacted', 'conversion_status',
            'consented_at',
        ]

class LeadCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating leads with minimal fields."""
    
    class Meta:
        model = Lead
        fields = [
            'email',
            'phone',
            'course_id',
            'course_slug',
            'course_title',
            'marketing_consent',
        ]

    def validate_marketing_consent(self, value):
        if not value:
            raise serializers.ValidationError(
                'Please agree to receive course updates and promotional email.'
            )
        return value

    def create(self, validated_data):
        validated_data['consented_at'] = timezone.now()
        return super().create(validated_data)
    
    def validate_email(self, value):
        """Ensure email is unique per course to avoid duplicates."""
        course_id = self.initial_data.get('course_id')
        if Lead.objects.filter(email=value, course_id=course_id).exists():
            raise serializers.ValidationError(
                "You're already on our list for this course. We'll reach out soon!"
            )
        return value
