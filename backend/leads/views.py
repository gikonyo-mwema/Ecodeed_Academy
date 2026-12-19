import csv
import re

from django.http import HttpResponse
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, BasePermission
from django.db.models import Count, Q
from .models import Lead
from .serializers import LeadSerializer, LeadCreateSerializer

class LeadPermission(BasePermission):
    """Allow public lead capture but restrict lead data to administrators."""

    def has_permission(self, request, view):
        if request.method == 'POST':
            return True
        user = request.user
        return bool(user and user.is_authenticated and user.is_staff)


def _csv_safe(value):
    """Stop spreadsheet apps treating user-typed text as a formula."""
    value = '' if value is None else str(value)
    risky = value[:1] in ('=', '@') or (
        # +/- are fine in phone numbers like "+254 712 345678"
        value[:1] in ('+', '-') and not re.fullmatch(r'[+\-][\d\s()\-]*', value)
    )
    return f"'{value}" if risky else value


class LeadViewSet(viewsets.ModelViewSet):
    """
    API endpoint for managing course interest leads.
    
    Allows unauthenticated users to submit their email and phone
    to express interest in courses without requiring signup.
    """
    queryset = Lead.objects.all()
    permission_classes = [LeadPermission]
    filterset_fields = ['conversion_status', 'course_id', 'marketing_consent']
    search_fields = ['email', 'phone', 'course_title', 'course_slug']
    ordering_fields = ['created_at', 'updated_at', 'conversion_status', 'course_title']
    ordering = ['-created_at']
    
    def get_serializer_class(self):
        """Use LeadCreateSerializer for create actions."""
        if self.action == 'create':
            return LeadCreateSerializer
        return LeadSerializer
    
    def create(self, request, *args, **kwargs):
        """
        Create a new lead.
        
        POST /api/v1/leads/
        {
            "email": "student@example.com",
            "phone": "+254712345678",
            "course_id": 1,
            "course_slug": "sustainable-business",
            "course_title": "Sustainable Business Practices"
        }
        
        Returns:
        {
            "id": 1,
            "email": "student@example.com",
            "phone": "+254712345678",
            "course_id": 1,
            "course_slug": "sustainable-business",
            "course_title": "Sustainable Business Practices",
            "created_at": "2026-09-17T10:30:00Z",
            "conversion_status": "pending"
        }
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        
        # Return success response with created lead data
        headers = self.get_success_headers(serializer.data)
        return Response(
            {
                'success': True,
                'message': 'Thanks for your interest! Our sales team will reach out soon.',
                'lead': serializer.data
            },
            status=status.HTTP_201_CREATED,
            headers=headers
        )
    
    @action(detail=False, methods=['get'])
    def by_course(self, request):
        """
        Get all leads for a specific course.
        
        GET /api/v1/leads/by_course/?course_id=1
        """
        course_id = request.query_params.get('course_id')
        if not course_id:
            return Response(
                {'error': 'course_id parameter is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        leads = self.queryset.filter(course_id=course_id)
        serializer = self.get_serializer(leads, many=True)
        return Response(serializer.data)
    
    @action(detail=False, methods=['get'])
    def unconverted(self, request):
        """
        Get all unconverted leads (for sales team).
        
        GET /api/v1/leads/unconverted/
        """
        leads = self.queryset.filter(
            conversion_status__in=['pending', 'contacted', 'interested']
        )
        serializer = self.get_serializer(leads, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def export(self, request):
        """
        Download every lead matching the current search/status filters as CSV.

        GET /api/v1/leads/export/?search=...&conversion_status=...
        """
        leads = self.filter_queryset(self.get_queryset())
        response = HttpResponse(content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = 'attachment; filename="ecodeed-leads.csv"'
        response.write('\ufeff')  # BOM so Excel reads UTF-8
        writer = csv.writer(response)
        writer.writerow(['Email', 'Phone', 'Course', 'Status', 'Marketing consent', 'Created'])
        for lead in leads.iterator():
            writer.writerow([_csv_safe(value) for value in (
                lead.email, lead.phone, lead.course_title, lead.get_conversion_status_display(),
                'Yes' if lead.marketing_consent else 'No', lead.created_at.isoformat(),
            )])
        return response

    @action(detail=False, methods=['get'])
    def stats(self, request):
        """Return lead counts for dashboard summary cards."""
        counts = self.queryset.aggregate(
            total=Count('id'),
            pending=Count('id', filter=Q(conversion_status='pending')),
            contacted=Count('id', filter=Q(conversion_status='contacted')),
            converted=Count('id', filter=Q(conversion_status='converted')),
        )
        return Response(counts)
    
    @action(detail=True, methods=['post'])
    def mark_contacted(self, request, pk=None):
        """
        Mark a lead as contacted by sales team.
        
        POST /api/v1/leads/{id}/mark_contacted/
        """
        lead = self.get_object()
        lead.mark_as_contacted()
        serializer = self.get_serializer(lead)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def mark_converted(self, request, pk=None):
        """
        Mark a lead as converted (enrolled).
        
        POST /api/v1/leads/{id}/mark_converted/
        """
        lead = self.get_object()
        lead.conversion_status = 'converted'
        lead.save()
        serializer = self.get_serializer(lead)
        return Response(serializer.data)
