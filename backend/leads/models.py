from django.db import models
from django.core.validators import EmailValidator
from django.utils import timezone

class Lead(models.Model):
    """
    Lead model to capture interested students who haven't enrolled yet.
    Used for sales pipeline and follow-up marketing.
    """
    email = models.EmailField(validators=[EmailValidator()])
    phone = models.CharField(max_length=20)
    course_id = models.IntegerField()
    course_slug = models.CharField(max_length=200, blank=True)
    course_title = models.CharField(max_length=500, blank=True)
    marketing_consent = models.BooleanField(
        default=False,
        help_text='Whether the lead agreed to receive promotional email.',
    )
    consented_at = models.DateTimeField(null=True, blank=True)
    
    # Metadata
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    # Follow-up tracking
    contacted = models.BooleanField(default=False)
    contacted_at = models.DateTimeField(null=True, blank=True)
    conversion_status = models.CharField(
        max_length=20,
        choices=[
            ('pending', 'Pending'),
            ('contacted', 'Contacted'),
            ('interested', 'Interested'),
            ('converted', 'Converted'),
            ('not_interested', 'Not Interested'),
        ],
        default='pending'
    )
    notes = models.TextField(blank=True)
    
    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['email']),
            models.Index(fields=['course_id']),
            models.Index(fields=['conversion_status']),
            models.Index(fields=['marketing_consent']),
        ]
        verbose_name_plural = "Leads"
    
    def __str__(self):
        return f"{self.email} - {self.course_title}"
    
    def mark_as_contacted(self):
        """Mark lead as contacted by sales team."""
        self.contacted = True
        self.contacted_at = timezone.now()
        self.conversion_status = 'contacted'
        self.save()
