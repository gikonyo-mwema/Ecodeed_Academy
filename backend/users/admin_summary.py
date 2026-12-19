"""
Admin dashboard Overview: every count the Overview tab shows, in one request.

Replaces downloading the users, posts, comments and services lists just to
count them. Course numbers (courses, enrollments, revenue) still come from
/api/v1/courses/stats/.
"""

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from comments.models import Comment
from leads.models import Lead
from messages_app.models import EmailCampaign
from posts.models import Post

User = get_user_model()


class AdminSummaryView(APIView):
    """GET /api/v1/auth/admin/summary/ (admins only)."""

    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        month_start = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        users = User.objects.aggregate(
            total=Count('pk'),
            new_this_month=Count('pk', filter=Q(date_joined__gte=month_start)),
        )
        posts = Post.objects.aggregate(**{
            status: Count('pk', filter=Q(status=status)) for status in Post.Status.values
        })
        return Response({
            'users': users,
            'posts': posts,
            'needsAttention': {
                'pendingComments': Comment.objects.filter(status=Comment.Status.PENDING).count(),
                'newLeads': Lead.objects.filter(conversion_status='pending').count(),
                'campaignsAwaitingApproval': EmailCampaign.objects.filter(
                    status=EmailCampaign.Status.APPROVAL_REQUIRED,
                ).count(),
            },
        })
