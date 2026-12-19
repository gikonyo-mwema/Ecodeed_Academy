"""
Posts API views.

  - Lists (list, search, trending, recommended) use the lightweight
    PostListSerializer; single posts (retrieve, by-slug) the full one.
  - GET /posts/by-slug/<slug>/ loads a post for the post page. It has no
    side effects; the page then sends POST /posts/<id>/view/ once, which
    counts a view at most once per visitor per 30 minutes (staff and
    link-preview bots are not counted).
  - Staff see posts of every status on single-post actions (editing,
    preview); lists need ?showAll=1.
  - Response envelope for lists: { posts, totalPosts, pagination }.
  - Image upload to Cloudinary with content-type validation.
"""

import hashlib
import logging
import os
import re
import uuid

import cloudinary.uploader
from django.conf import settings
from django.core.cache import cache
from django.db.models import Case, Count, Exists, F, IntegerField, OuterRef, Q, Value, When
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.utils.decorators import method_decorator
from django.views.decorators.cache import cache_page
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Category, Post, Tag
from .pagination import PostPageNumberPagination, SmallResultsPagination
from .serializers import CategorySerializer, PostListSerializer, PostSerializer, TagSerializer
from .throttles import ImageUploadThrottle

logger = logging.getLogger(__name__)

# Max image upload size (5 MB)
MAX_IMAGE_SIZE = getattr(settings, "MAX_POST_IMAGE_SIZE", 5 * 1024 * 1024)
ALLOWED_IMAGE_TYPES = {
    ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif",
}
# MIME magic-byte signatures that imghdr can detect
ALLOWED_MIME_TYPES = {
    "jpeg", "png", "gif", "webp",
}


def promote_due_scheduled_posts():
    """
    Safety net for scheduled publishing.

    Celery beat runs posts.publish_due_posts every minute, but if beat is
    down (or in local dev without Celery) this lazily promotes due posts on
    read traffic instead.  Cache-throttled to at most once per 60s so it
    adds a single cheap UPDATE query per minute at worst.
    """
    if not cache.add("posts:promote_scheduled_lock", "1", timeout=60):
        return
    now = timezone.now()
    Post.objects.filter(
        status=Post.Status.SCHEDULED,
        scheduled_for__isnull=False,
        scheduled_for__lte=now,
    ).update(status=Post.Status.PUBLISHED, published_at=F("scheduled_for"), updated_at=now)


def _int_param(params, name, default=None, minimum=None, maximum=None):
    """
    Read an integer query parameter. Bad input is a 400, never a 500.
    Values are clamped to [minimum, maximum] when given.
    """
    raw = params.get(name)
    if raw in (None, ""):
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise ValidationError({name: "Must be a whole number."})
    if minimum is not None:
        value = max(minimum, value)
    if maximum is not None:
        value = min(maximum, value)
    return value


def _date_param(params, name):
    """Read a YYYY-MM-DD query parameter (400 on bad input)."""
    raw = params.get(name)
    if not raw:
        return None
    try:
        value = parse_date(raw)
    except ValueError:
        value = None
    if value is None:
        raise ValidationError({name: "Use the date format YYYY-MM-DD."})
    return value


# Views from the same visitor within this window count once
VIEW_DEDUP_SECONDS = 30 * 60
# Crawlers and link-preview fetchers (not people reading the post)
BOT_USER_AGENT_RE = re.compile(
    r"bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|embedly|headless|lighthouse",
    re.IGNORECASE,
)



# ===================================================================
# Post ViewSet
# ===================================================================
class PostViewSet(viewsets.ModelViewSet):
    """
    CRUD + list / retrieve for blog posts.

    Public users see only published posts.
    Admins with ?showAll=1 see all statuses (draft, scheduled, archived).
    """

    serializer_class = PostSerializer
    pagination_class = PostPageNumberPagination
    lookup_field = "pk"
    # Ordering is decided in get_queryset (?sort / ?order, relevance for
    # searches). No filter backends: DRF's OrderingFilter would re-apply a
    # default ordering afterwards and silently override it.
    filter_backends = []

    # ---------- permissions ----------
    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "destroy"):
            return [permissions.IsAdminUser()]
        # Everything else: the class default (IsAuthenticatedOrReadOnly) or
        # the permission_classes given on an @action (e.g. the view beacon)
        return super().get_permissions()

    # ---------- throttling ----------
    def get_throttles(self):
        # Writes are admin-only (see get_permissions), so they aren't
        # throttled: the editor autosaves and must never be locked out.
        # Reads aren't throttled either; view counting is de-duplicated
        # in the `view` action instead.
        return []

    def get_serializer_class(self):
        if self.action in ("list", "trending", "recommended"):
            return PostListSerializer
        return PostSerializer

    def _is_staff(self):
        user = self.request.user
        return bool(user and user.is_authenticated and user.is_staff)

    # ---------- queryset ----------
    def get_queryset(self):
        # Publish any scheduled posts that are now due (cache-throttled)
        promote_due_scheduled_posts()

        qs = (
            Post.objects
            .select_related("user", "category")
            .prefetch_related("tags")
            .annotate(like_count=Count("likes", distinct=True))
        )

        user = self.request.user
        show_all = self.request.query_params.get("showAll")

        # Visibility: the public sees published posts only. Staff see every
        # status when acting on one post (edit, autosave, preview, delete)
        # and in lists with ?showAll=1.
        if not self._is_staff() or (self.action == "list" and not show_all):
            qs = qs.filter(status=Post.Status.PUBLISHED)

        # ---------- filters ----------
        params = self.request.query_params

        category = params.get("category")
        if category and category != "uncategorized":
            qs = qs.filter(category__slug=category)

        slug = params.get("slug")
        if slug:
            qs = qs.filter(slug=slug)

        post_id = _int_param(params, "postId")
        if post_id is not None:
            qs = qs.filter(id=post_id)

        user_id = _int_param(params, "userId")
        if user_id is not None:
            qs = qs.filter(user__id=user_id)

        tag = params.get("tag")
        if tag:
            qs = qs.filter(tags__slug=tag).distinct()

        featured = params.get("featured")
        if featured is not None:
            qs = qs.filter(featured=featured.lower() in ("1", "true"))

        status_filter = params.get("status")
        if status_filter not in Post.Status.values:
            status_filter = None
        if status_filter and user.is_authenticated and user.is_staff:
            qs = qs.filter(status=status_filter)

        exclude = _int_param(params, "exclude")
        if exclude is not None:
            qs = qs.exclude(id=exclude)

        search_term = (params.get("searchTerm") or "").strip()
        if search_term:
            # MySQL FULLTEXT is not available via Django ORM natively.
            # Use a weighted icontains search: title matches rank highest,
            # then excerpt, then tags, then content. The tag match is an
            # EXISTS subquery, not a join, so a post with several tags
            # can't come back as several rows with different scores.
            tag_match = Exists(
                Tag.objects.filter(posts=OuterRef("pk"), name__icontains=search_term)
            )
            qs = qs.annotate(_tag_match=tag_match).filter(
                Q(title__icontains=search_term)
                | Q(excerpt__icontains=search_term)
                | Q(content__icontains=search_term)
                | Q(_tag_match=True)
            ).annotate(
                _relevance=Case(
                    When(title__icontains=search_term, then=Value(4)),
                    When(excerpt__icontains=search_term, then=Value(3)),
                    When(_tag_match=True, then=Value(2)),
                    When(content__icontains=search_term, then=Value(1)),
                    default=Value(0),
                    output_field=IntegerField(),
                ),
            )

        # ---------- date range filter (by publish date, as shown on cards) ----------
        date_from = _date_param(params, "dateFrom")
        if date_from:
            qs = qs.filter(published_at__date__gte=date_from)

        date_to = _date_param(params, "dateTo")
        if date_to:
            qs = qs.filter(published_at__date__lte=date_to)

        # ---------- ordering ----------
        order = params.get("order", "desc")
        
        # Determine default sort field based on status filter:
        # - PUBLISHED (default): sort by published_at (when posts went live)
        # - DRAFT/SCHEDULED/ARCHIVED: sort by created_at (when they were created)
        # This fixes the bug where scheduled posts appeared below manually published posts
        # because scheduled posts had older created_at than same-day published posts.
        default_sort = "published_at"  # Default for published posts
        if status_filter and status_filter != Post.Status.PUBLISHED:
            default_sort = "created_at"  # Non-published posts sort by creation time
        
        sort_by = params.get("sort", default_sort)

        # Whitelist sortable fields
        allowed_sorts = {"created_at", "published_at", "views", "title", "updated_at"}
        if sort_by not in allowed_sorts:
            sort_by = default_sort

        prefix = "" if order == "asc" else "-"
        if search_term and "sort" not in params and "order" not in params:
            # No explicit sort requested: most relevant first
            qs = qs.order_by("-_relevance", "-published_at")
        else:
            qs = qs.order_by(f"{prefix}{sort_by}")

        return qs

    # ---------- list (paginated) ----------
    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)
        extra = {}
        if self._is_staff() and request.query_params.get("showAll"):
            # Counts for the admin status tabs, across all posts, in one query
            extra["statusCounts"] = Post.objects.aggregate(
                all=Count("pk"),
                **{value: Count("pk", filter=Q(status=value)) for value in Post.Status.values},
            )
        return self.paginator.get_paginated_response(serializer.data, **extra)

    # ---------- create ----------
    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    # ---------- custom actions ----------

    @action(detail=False, methods=["get"], url_path=r"by-slug/(?P<slug>[-\w]+)")
    def by_slug(self, request, slug=None):
        """
        GET /api/v1/posts/by-slug/<slug>/ — the post page's data.

        Published posts for everyone; staff can open any status (preview).
        No side effects: views are counted by the `view` action.
        """
        post = self.get_queryset().filter(slug=slug).first()
        if post is None:
            return Response({"message": "Post not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(self.get_serializer(post).data)

    @action(detail=True, methods=["post"], url_path="view", permission_classes=[permissions.AllowAny])
    def count_view(self, request, pk=None):
        """
        POST /api/v1/posts/<id>/view/ — count one read of a published post.

        At most once per visitor (IP + browser) per post per 30 minutes.
        Staff, the editor and link-preview bots are not counted. Sent by the
        post page after it loads; always answers 204.
        """
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        if BOT_USER_AGENT_RE.search(user_agent) or self._is_staff():
            return Response(status=status.HTTP_204_NO_CONTENT)
        ident = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip() or request.META.get("REMOTE_ADDR", "")
        # sha1, not hash(): hash() is salted per process, so gunicorn workers would disagree
        visitor = hashlib.sha1(f"{ident}|{user_agent}".encode()).hexdigest()[:16]
        key = f"posts:viewed:{pk}:{visitor}"
        if cache.add(key, 1, timeout=VIEW_DEDUP_SECONDS):
            Post.objects.filter(pk=pk, status=Post.Status.PUBLISHED).update(views=F("views") + 1)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"], url_path="search-suggestions")
    def search_suggestions(self, request):
        """
        Lightweight autocomplete endpoint.
        GET /api/v1/posts/search-suggestions/?q=clim
        Returns up to 5 post titles matching the query prefix.
        """
        q = request.query_params.get("q", "").strip()
        if len(q) < 2:
            return Response({"suggestions": []})
        titles = list(
            Post.objects
            .filter(status=Post.Status.PUBLISHED, title__icontains=q)
            .values_list("title", flat=True)
            .order_by("-published_at")[:5]
        )
        return Response({"suggestions": titles})

    @action(detail=False, methods=["get"])
    @method_decorator(cache_page(60 * 5))  # cache 5 min
    def trending(self, request):
        """
        Most-read published posts (all-time views; shown as "Popular").
        GET /api/v1/posts/trending/?limit=5
        """
        limit = _int_param(request.query_params, "limit", default=5, minimum=1, maximum=20)
        qs = (
            Post.objects
            .filter(status=Post.Status.PUBLISHED)
            .select_related("user", "category")
            .annotate(like_count=Count("likes", distinct=True))
            .order_by("-views")[:limit]
        )
        serializer = self.get_serializer(qs, many=True)
        # Public, cache_page-cached widget: always strip the admin-only
        # `views` metric so an admin request can't seed the shared cache.
        data = serializer.data
        for item in data:
            item.pop("views", None)
        return Response({"posts": data})

    @action(detail=False, methods=["get"], url_path=r"recommended/(?P<post_id>[0-9]+)")
    def recommended(self, request, post_id=None):
        """
        Up to N recommended posts: same category first, then recent.
        GET /api/v1/posts/recommended/42/?limit=3
        """
        limit = _int_param(request.query_params, "limit", default=3, minimum=1, maximum=10)
        post = Post.objects.filter(pk=post_id).only("pk", "category_id").first()
        if post is None:
            return Response({"posts": []})

        base_qs = (
            Post.objects
            .filter(status=Post.Status.PUBLISHED)
            .exclude(pk=post.pk)
            .select_related("user", "category")
            .annotate(like_count=Count("likes", distinct=True))
        )

        picks = []
        if post.category_id:
            picks = list(base_qs.filter(category_id=post.category_id).order_by("-published_at")[:limit])
        if len(picks) < limit:
            filler = base_qs.exclude(pk__in=[p.pk for p in picks]).order_by("-published_at")
            picks.extend(filler[: limit - len(picks)])

        serializer = self.get_serializer(picks, many=True)
        return Response({"posts": serializer.data})

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def like(self, request, pk=None):
        """Toggle like on a post."""
        post = self.get_object()
        user = request.user
        if post.likes.filter(id=user.id).exists():
            post.likes.remove(user)
            liked = False
        else:
            post.likes.add(user)
            liked = True
        return Response({
            "liked": liked,
            "numberOfLikes": post.likes.count(),
        })


# ===================================================================
# Category ViewSet
# ===================================================================
class _TaxonomyViewSet(viewsets.ModelViewSet):
    """Public read, admin write. Lookup by slug. Small tables: not cached,
    so a new category or tag shows up immediately (e.g. in the editor)."""

    pagination_class = SmallResultsPagination
    lookup_field = "slug"
    model = None

    def get_queryset(self):
        # Count published posts only: drafts shouldn't inflate public counts
        return self.model.objects.annotate(
            post_count=Count("posts", filter=Q(posts__status=Post.Status.PUBLISHED), distinct=True),
        )

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "destroy"):
            return [permissions.IsAdminUser()]
        return [permissions.AllowAny()]


class CategoryViewSet(_TaxonomyViewSet):
    """Blog categories: /api/v1/categories/<slug>/"""

    model = Category
    serializer_class = CategorySerializer


class TagViewSet(_TaxonomyViewSet):
    """Blog tags: /api/v1/tags/<slug>/ (admins can create them from the editor)."""

    model = Tag
    serializer_class = TagSerializer


# ===================================================================
# Image Upload (Cloudinary)
# ===================================================================
def _validate_image_file(file_obj, max_size=MAX_IMAGE_SIZE):
    """
    Validate an uploaded image file by size, extension, AND actual content.

    Returns (is_valid: bool, error_message: str | None).
    """
    # 1. Size check
    if file_obj.size > max_size:
        return False, f"File too large. Maximum size is {max_size // (1024 * 1024)} MB."

    # 2. Extension check
    file_ext = os.path.splitext(file_obj.name)[1].lower()
    if file_ext not in ALLOWED_IMAGE_TYPES:
        return False, (
            f"Unsupported image type '{file_ext}'. "
            f"Allowed: {', '.join(sorted(ALLOWED_IMAGE_TYPES))}"
        )

    # 3. Content-based MIME check using Pillow — verify real image type.
    #    This prevents "rename malware.exe → malware.jpg" attacks.
    try:
        from PIL import Image as PILImage
        file_obj.seek(0)
        img = PILImage.open(file_obj)
        img.verify()  # raises if not a valid image
        detected_format = (img.format or "").lower()  # e.g. 'jpeg', 'png', 'gif', 'webp'
        file_obj.seek(0)  # rewind for the actual upload
    except Exception:
        return False, (
            "File content is not a valid image. "
            "Allowed: JPEG, PNG, GIF, WebP, AVIF."
        )

    if detected_format not in ALLOWED_MIME_TYPES:
        return False, (
            f"File content does not match a supported image format "
            f"(detected: {detected_format or 'unknown'}). "
            f"Allowed: JPEG, PNG, GIF, WebP, AVIF."
        )

    return True, None


class CanUploadContentImages(permissions.BasePermission):
    """Content authors only: staff, admins and mentors (course images)."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return bool(
            user.is_staff
            or user.is_superuser
            or getattr(user, "user_type", None) in ("ADMIN", "MENTOR")
        )


class UploadImageView(APIView):
    """
    Upload an image for use in blog posts (featured image or inline).

    Validates file size, extension, and MIME content type.
    Uploads to Cloudinary and returns { secureUrl, public_id }.
    """

    parser_classes = [MultiPartParser, FormParser]
    permission_classes = [CanUploadContentImages]
    throttle_classes = [ImageUploadThrottle]

    def post(self, request, *args, **kwargs):
        if "image" not in request.FILES:
            return Response(
                {"error": "No image provided"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        file_obj = request.FILES["image"]

        # --- Validate ---
        is_valid, error_msg = _validate_image_file(file_obj)
        if not is_valid:
            return Response(
                {"error": error_msg},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # --- Upload to Cloudinary ---
        try:
            result = cloudinary.uploader.upload(
                file_obj,
                folder="ecodeed/posts",
                resource_type="image",
                # Auto-optimize: serve best format (WebP/AVIF) at good quality
                transformation=[
                    {"quality": "auto:good", "fetch_format": "auto"},
                ],
                # Give each upload a unique public_id
                public_id=f"post_{uuid.uuid4().hex[:12]}",
                overwrite=False,
            )
        except Exception:
            logger.exception("Cloudinary image upload failed")
            return Response(
                {"error": "Image upload failed. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        return Response(
            {
                "secureUrl": result["secure_url"],
                "public_id": result["public_id"],
                "width": result.get("width"),
                "height": result.get("height"),
                "format": result.get("format"),
                "bytes": result.get("bytes"),
            },
            status=status.HTTP_201_CREATED,
        )
