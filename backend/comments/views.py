"""
Comment views — threaded, moderated, paginated.

All legacy URL patterns (``/create``, ``/getPostComments/<id>``, etc.) are
preserved for backward compatibility.  New ``/v1/`` routes use cleaner
REST conventions.
"""

from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from courses.models import Lesson
from posts.models import Post

from .lesson_models import LessonComment
from .models import Comment
from .serializers import (
    AdminCommentSerializer,
    CommentCreateSerializer,
    CommentSerializer,
    LessonCommentSerializer,
)


# ---------------------------------------------------------------------------
# Permissions
# ---------------------------------------------------------------------------
class IsOwnerOrAdmin(permissions.BasePermission):
    """
    Reads are open; writes to an existing comment are limited to its
    author or staff.

    Applied at viewset level so the router's default PUT/PATCH/DELETE
    routes get the same ownership check as the legacy edit/delete actions.
    """

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if user.is_superuser or user.is_staff:
            return True
        return obj.user_id == user.id


# ---------------------------------------------------------------------------
# Throttling — spam protection
# ---------------------------------------------------------------------------
COMMENT_MAX_LENGTH = 2000


class CommentCreateThrottle(UserRateThrottle):
    """Limit comment creation to 10 per minute per user."""
    rate = "10/min"
    scope = "comment_create"


# ---------------------------------------------------------------------------
# Pagination
# ---------------------------------------------------------------------------
class CommentPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _approved_replies_prefetch():
    """Prefetch approved child replies with their users + likes."""
    return Prefetch(
        "replies",
        queryset=(
            Comment.objects
            .filter(status=Comment.Status.APPROVED)
            .select_related("user")
            .prefetch_related("likes")
            .order_by("created_at")  # oldest reply first
        ),
    )


# ============================================================================
# Blog Comments
# ============================================================================
class CommentViewSet(viewsets.ModelViewSet):
    queryset = Comment.objects.all()
    serializer_class = CommentSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly, IsOwnerOrAdmin]
    lookup_field = "id"

    # ---- helpers ----------------------------------------------------------

    def _base_qs(self):
        """Queryset with joins and prefetches — avoids N+1."""
        return (
            Comment.objects
            .select_related("user")
            .prefetch_related("likes", _approved_replies_prefetch())
        )

    def _is_staff(self):
        user = self.request.user
        return bool(user and user.is_authenticated and (user.is_staff or user.is_superuser))

    def get_queryset(self):
        """
        Staff see everything. Everyone else sees approved comments on
        published posts, plus their own comments (so authors can still
        edit or delete a comment that is pending or was moderated).
        """
        qs = self._base_qs()
        if self._is_staff():
            return qs
        visible = Q(status=Comment.Status.APPROVED)
        if self.request.user.is_authenticated:
            visible |= Q(user=self.request.user)
        return qs.filter(visible, post__status=Post.Status.PUBLISHED)

    def perform_update(self, serializer):
        serializer.save(is_edited=True)

    # ---- Create -----------------------------------------------------------

    def get_throttles(self):
        if self.action == "create":
            return [CommentCreateThrottle()]
        return super().get_throttles()

    def create(self, request, *args, **kwargs):
        ser = CommentCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        post = get_object_or_404(
            Post, id=ser.validated_data["postId"], status=Post.Status.PUBLISHED,
        )

        parent = None
        parent_id = ser.validated_data.get("parentId")
        if parent_id:
            parent = get_object_or_404(
                Comment, id=parent_id, post=post, status=Comment.Status.APPROVED,
            )
            # Only allow one level of nesting: if parent already is a reply,
            # attach to the root parent instead.
            if parent.parent_id:
                parent = parent.parent

        comment = Comment.objects.create(
            content=ser.validated_data["content"],
            post=post,
            user=request.user,
            parent=parent,
        )

        # Re-fetch with joins for the response
        comment = (
            self._base_qs()
            .get(pk=comment.pk)
        )
        return Response(
            CommentSerializer(comment, context=self.get_serializer_context()).data,
            status=status.HTTP_201_CREATED,
        )

    # ---- List comments for a post (legacy) --------------------------------

    @action(detail=False, methods=["get"])
    def get_post_comments(self, request, postId=None):
        """
        GET /api/comments/getPostComments/<postId>

        Returns top-level approved comments for a post, each with nested
        ``replies`` array.  Backward-compatible: the old frontend calls this
        and receives a flat array — replies are simply an extra field it can
        ignore until the UI adds threading support.
        """
        if not postId:
            postId = request.query_params.get("postId")
        if not str(postId or "").isdigit():
            return Response(
                {"message": "A numeric postId is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        comments = (
            self._base_qs()
            .filter(
                post_id=postId,
                parent__isnull=True,            # top-level only
                status=Comment.Status.APPROVED,
            )
            .order_by("-created_at")
        )
        if not self._is_staff():
            comments = comments.filter(post__status=Post.Status.PUBLISHED)

        # Optional pagination via ?page= query param
        page = request.query_params.get("page")
        if page:
            paginator = CommentPagination()
            page_qs = paginator.paginate_queryset(comments, request)
            return paginator.get_paginated_response(
                CommentSerializer(page_qs, many=True, context=self.get_serializer_context()).data
            )

        serializer = CommentSerializer(comments, many=True, context=self.get_serializer_context())
        return Response(serializer.data)

    # ---- Admin: list all comments -----------------------------------------

    @action(detail=False, methods=["get"])
    def getComments(self, request):
        """
        GET /api/comments/getComments?startIndex=0&limit=9&sort=desc&status=...

        Admin endpoint — returns all comments with pagination and stats.
        """
        if not request.user.is_superuser and not request.user.is_staff:
            return Response(
                {"message": "Unauthorized"}, status=status.HTTP_403_FORBIDDEN,
            )

        try:
            start_index = max(0, int(request.query_params.get("startIndex", 0)))
            limit = min(100, max(1, int(request.query_params.get("limit", 20))))
        except (TypeError, ValueError):
            return Response(
                {"message": "startIndex and limit must be numbers."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        sort_dir = request.query_params.get("sort", "desc")
        order_field = "-created_at" if sort_dir == "desc" else "created_at"

        # Optional status filter for moderation
        status_filter = request.query_params.get("status")
        valid_statuses = {c[0] for c in Comment.Status.choices}
        if status_filter and status_filter not in valid_statuses:
            return Response(
                {"message": f"Invalid status. Choose from: {sorted(valid_statuses)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        qs = self._base_qs().select_related("post").order_by(order_field)
        if status_filter:
            qs = qs.filter(status=status_filter)

        total_comments = qs.count()
        comments = qs[start_index : start_index + limit]

        # Per-status counts for the moderation tabs, in one query.
        counts = Comment.objects.aggregate(
            all=Count("pk"),
            **{value: Count("pk", filter=Q(status=value)) for value in valid_statuses},
        )

        return Response({
            "comments": AdminCommentSerializer(comments, many=True, context=self.get_serializer_context()).data,
            "totalComments": total_comments,
            "statusCounts": counts,
            "pendingCount": counts[Comment.Status.PENDING],
            "spamCount": counts[Comment.Status.SPAM],
        })

    # ---- Like / unlike ----------------------------------------------------

    @action(
        detail=True, methods=["put"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def likeComment(self, request, id=None):
        comment = self.get_object()
        user = request.user

        if comment.likes.filter(id=user.id).exists():
            comment.likes.remove(user)
        else:
            comment.likes.add(user)

        # Re-fetch with joins for consistent response shape
        comment = self._base_qs().get(pk=comment.pk)
        return Response(CommentSerializer(comment, context=self.get_serializer_context()).data)

    # ---- Edit -------------------------------------------------------------

    @action(
        detail=True, methods=["put"],
        permission_classes=[permissions.IsAuthenticated, IsOwnerOrAdmin],
    )
    def editComment(self, request, id=None):
        comment = self.get_object()
        new_content = request.data.get("content", "").strip()
        if not new_content:
            return Response(
                {"message": "Content is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(new_content) > COMMENT_MAX_LENGTH:
            return Response(
                {"message": f"Comments are limited to {COMMENT_MAX_LENGTH} characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        comment.content = new_content
        comment.is_edited = True
        comment.save()

        comment = self._base_qs().get(pk=comment.pk)
        return Response(CommentSerializer(comment, context=self.get_serializer_context()).data)

    # ---- Delete -----------------------------------------------------------

    @action(
        detail=True, methods=["delete"],
        permission_classes=[permissions.IsAuthenticated, IsOwnerOrAdmin],
    )
    def deleteComment(self, request, id=None):
        comment = self.get_object()
        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # ---- Moderation (admin-only) ------------------------------------------

    @action(
        detail=True, methods=["patch"],
        permission_classes=[permissions.IsAdminUser],
        url_path="moderate",
    )
    def moderate(self, request, id=None):
        """
        PATCH /api/comments/comments/<id>/moderate/
        Body: { "status": "approved" | "rejected" | "spam" }
        """
        comment = self.get_object()
        new_status = request.data.get("status")
        valid = {c[0] for c in Comment.Status.choices}
        if new_status not in valid:
            return Response(
                {"message": f"Invalid status. Choose from: {valid}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        comment.status = new_status
        comment.save(update_fields=["status", "updated_at"])
        comment = self._base_qs().get(pk=comment.pk)
        return Response(CommentSerializer(comment, context=self.get_serializer_context()).data)

    @action(
        detail=False, methods=["post"],
        permission_classes=[permissions.IsAdminUser],
        url_path="moderate-bulk",
    )
    def moderate_bulk(self, request):
        """
        POST /api/comments/comments/moderate-bulk/
        Body: { "ids": [1, 2, 3], "status": "approved" }
        """
        ids = request.data.get("ids", [])
        new_status = request.data.get("status")
        valid = {c[0] for c in Comment.Status.choices}
        if new_status not in valid:
            return Response(
                {"message": f"Invalid status. Choose from: {valid}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        updated = Comment.objects.filter(id__in=ids).update(status=new_status)
        return Response({"updated": updated})


# ============================================================================
# Lesson Comments (unchanged — kept for course system)
# ============================================================================
class LessonCommentViewSet(viewsets.ModelViewSet):
    queryset = LessonComment.objects.all()
    serializer_class = LessonCommentSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly, IsOwnerOrAdmin]
    lookup_field = "id"

    def create(self, request, *args, **kwargs):
        lesson_id = request.data.get("lessonId")
        if not lesson_id:
            return Response(
                {"message": "Lesson ID required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        lesson = get_object_or_404(Lesson, id=lesson_id)

        comment = LessonComment.objects.create(
            content=request.data.get("content"),
            lesson=lesson,
            user=request.user,
        )

        return Response(
            self.get_serializer(comment).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=["get"])
    def get_lesson_comments(self, request, lessonId=None):
        if not lessonId:
            lessonId = request.query_params.get("lessonId")

        if not lessonId:
            return Response(
                {"message": "Lesson ID required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        comments = self.queryset.filter(lesson__id=lessonId).order_by("-created_at")
        serializer = self.get_serializer(comments, many=True)
        return Response(serializer.data)

    @action(
        detail=True, methods=["put"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def likeComment(self, request, id=None):
        comment = self.get_object()
        user = request.user

        if comment.likes.filter(id=user.id).exists():
            comment.likes.remove(user)
        else:
            comment.likes.add(user)

        return Response(self.get_serializer(comment).data)

    @action(detail=True, methods=['put'], permission_classes=[permissions.IsAuthenticated, IsOwnerOrAdmin])
    def editComment(self, request, id=None):
        comment = self.get_object()
        comment.content = request.data.get('content', comment.content)
        comment.save()
        return Response(self.get_serializer(comment).data)

    @action(detail=True, methods=['delete'], permission_classes=[permissions.IsAuthenticated, IsOwnerOrAdmin])
    def deleteComment(self, request, id=None):
        return self.destroy(request)

