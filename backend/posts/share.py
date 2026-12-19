"""
Link previews for social networks and chat apps.

Facebook, X, LinkedIn, WhatsApp, Slack, etc. don't run JavaScript, so
the React app's <Helmet> tags are invisible to them and shared posts
show no title or image. nginx (frontend/nginx.conf) sends requests for
/post/<slug> from those link-preview bots here instead; everyone else,
including search engines, gets the normal app.

  GET /api/v1/share/post/<slug>/
"""

from django.conf import settings
from django.http import HttpResponse, HttpResponseNotFound
from django.utils.html import escape

from .models import Post

SITE_NAME = "Ecodeed"
DEFAULT_IMAGE = "https://res.cloudinary.com/dcrubaesi/image/upload/v1737333837/ECODEED_COLORED_LOGO_wj2yy8.png"


def _absolute(url):
    if not url or url.startswith(("http://", "https://")):
        return url
    return f"{settings.FRONTEND_URL.rstrip('/')}/{url.lstrip('/')}"


def post_share_preview(request, slug):
    post = (
        Post.objects.select_related("user", "category")
        .filter(slug=slug, status=Post.Status.PUBLISHED)
        .first()
    )
    if post is None:
        return HttpResponseNotFound("<!doctype html><title>Not found</title>", content_type="text/html")

    page_url = f"{settings.FRONTEND_URL.rstrip('/')}/post/{post.slug}"
    title = post.meta_title or post.title
    description = post.meta_description or post.excerpt or ""
    image = _absolute(post.og_image or post.image or post.thumbnail) or DEFAULT_IMAGE
    twitter_image = _absolute(post.twitter_image) or image
    author = ""
    if post.user:
        author = f"{post.user.first_name} {post.user.last_name}".strip()

    meta = [
        ("property", "og:type", "article"),
        ("property", "og:site_name", SITE_NAME),
        ("property", "og:title", title),
        ("property", "og:description", description),
        ("property", "og:url", post.canonical_url or page_url),
        ("property", "og:image", image),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:title", title),
        ("name", "twitter:description", description),
        ("name", "twitter:image", twitter_image),
        ("name", "description", description),
    ]
    if post.published_at:
        meta.append(("property", "article:published_time", post.published_at.isoformat()))
    if post.category:
        meta.append(("property", "article:section", post.category.name))
    if author:
        meta.append(("property", "article:author", author))

    tags = "\n".join(
        f'<meta {attr}="{escape(key)}" content="{escape(value)}">' for attr, key, value in meta
    )
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{escape(title)} | {SITE_NAME}</title>
<link rel="canonical" href="{escape(post.canonical_url or page_url)}">
{tags}
</head>
<body>
<h1>{escape(post.title)}</h1>
<p>{escape(description)}</p>
<p><a href="{escape(page_url)}">Read on {SITE_NAME}</a></p>
</body>
</html>"""
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "public, max-age=300"
    return response
