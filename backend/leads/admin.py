from django.contrib import admin
from .models import Lead

@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    """Admin interface for managing course leads."""
    
    list_display = [
        'email', 'course_title', 'conversion_status', 'marketing_consent',
        'created_at', 'contacted_at',
    ]
    list_filter = [
        'conversion_status', 'marketing_consent', 'created_at', 'contacted',
    ]
    search_fields = ['email', 'phone', 'course_title']
    readonly_fields = ['created_at', 'updated_at', 'consented_at']
    
    fieldsets = (
        ('Contact Information', {
            'fields': ('email', 'phone')
        }),
        ('Marketing Consent', {
            'fields': ('marketing_consent', 'consented_at')
        }),
        ('Course Details', {
            'fields': ('course_id', 'course_slug', 'course_title')
        }),
        ('Follow-up Status', {
            'fields': ('conversion_status', 'contacted', 'contacted_at', 'notes')
        }),
        ('Timestamps', {
            'fields': ('created_at', 'updated_at'),
            'classes': ('collapse',)
        }),
    )
    
    actions = ['mark_as_contacted', 'mark_as_converted']
    
    def mark_as_contacted(self, request, queryset):
        """Bulk action to mark leads as contacted."""
        count = 0
        for lead in queryset:
            lead.mark_as_contacted()
            count += 1
        self.message_user(request, f'{count} leads marked as contacted.')
    mark_as_contacted.short_description = 'Mark selected leads as contacted'
    
    def mark_as_converted(self, request, queryset):
        """Bulk action to mark leads as converted."""
        updated = queryset.update(conversion_status='converted')
        self.message_user(request, f'{updated} leads marked as converted.')
    mark_as_converted.short_description = 'Mark selected leads as converted'
