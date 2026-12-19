"""
═══════════════════════════════════════════════════════════════════════════════
POST URLS — Blog post management endpoints.

URL configuration for blog content including posts, comments, categories, tags,
and image uploads. All endpoints mounted under /api/v1/ in config/urls.py.

═══════════════════════════════════════════════════════════════════════════════
ENDPOINTS
═══════════════════════════════════════════════════════════════════════════════

Posts:
  GET    /posts/                          - List (published; staff + ?showAll=1 for all)
  POST   /posts/                          - Create (admin; draft by default)
  GET    /posts/{id}/                     - One post (staff: any status)
  PUT    /posts/{id}/                     - Update (admin)
  PATCH  /posts/{id}/                     - Partial update, e.g. {status} (admin)
  DELETE /posts/{id}/                     - Delete (admin)
  GET    /posts/by-slug/{slug}/           - Post page data (staff: any status)
  POST   /posts/{id}/view/                - Count a read (de-duplicated)
  POST   /posts/{id}/like/                - Like / unlike (signed in)
  GET    /posts/trending/                 - Most-read posts
  GET    /posts/recommended/{id}/         - Related posts (same category first)
  GET    /posts/search-suggestions/?q=    - Title autocomplete

Categories / Tags (lookup by slug; write = admin):
  GET    /categories/   /tags/            - List with published post counts
  POST   /categories/   /tags/            - Create
  GET/PUT/PATCH/DELETE /categories/{slug}/  /tags/{slug}/

Images:
  POST   /upload/upload                   - Upload an image (staff, admins, mentors)

Link previews (config/urls.py):
  GET    /share/post/{slug}/              - og:/twitter: tags for social bots

═══════════════════════════════════════════════════════════════════════════════
"""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import CategoryViewSet, PostViewSet, TagViewSet, UploadImageView

# ── Versioned router (v1) ──────────────────────────────────────────
router_v1 = DefaultRouter()
router_v1.register(r"posts", PostViewSet, basename="posts")
router_v1.register(r"categories", CategoryViewSet, basename="categories")
router_v1.register(r"tags", TagViewSet, basename="tags")

# ── URL patterns ───────────────────────────────────────────────────
urlpatterns = [
    # ── Versioned API (v1) ─────────────────────────────────────────
    path("", include(router_v1.urls)),
    path("upload/upload", UploadImageView.as_view(), name="v1-image-upload"),
]
