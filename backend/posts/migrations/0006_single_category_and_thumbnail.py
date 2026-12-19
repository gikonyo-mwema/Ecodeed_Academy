"""
One category system, plus a stored card thumbnail.

1. Link every post's category foreign key from the legacy `category`
   text value (matching an existing category by slug or name, or creating
   one), so no classification is lost.
2. Drop the legacy text column and rename `category_fk` to `category`.
3. Add `thumbnail` (featured image, else first image in the content) so
   list responses don't need the full article HTML.
4. Rebuild auto-generated excerpts that still contain HTML entities
   ("&amp;") from the old excerpt code. Hand-written excerpts are kept.
"""

import html
import re
import uuid

from django.db import migrations, models
from django.db.models.deletion import SET_NULL
from django.utils.text import slugify

TAG_RE = re.compile(r"<[^>]+>")
IMG_SRC_RE = re.compile(r"""<img\b[^>]*?\bsrc=["']([^"']+)["']""", re.IGNORECASE)


def _excerpt(text, max_length=300):
    if len(text) <= max_length:
        return text
    return text[:max_length].rsplit(" ", 1)[0] + "…"


def _old_excerpt(content):
    """The excerpt the previous code generated (entities left encoded)."""
    return _excerpt(TAG_RE.sub(" ", content).strip())


def _new_excerpt(content):
    return _excerpt(" ".join(html.unescape(TAG_RE.sub(" ", content)).split()))


def link_categories(apps, schema_editor):
    Post = apps.get_model("posts", "Post")
    Category = apps.get_model("posts", "Category")

    by_key = {}
    for cat in Category.objects.all():
        by_key[cat.slug.lower()] = cat
        by_key[cat.name.lower()] = cat

    posts = Post.objects.filter(category_fk__isnull=True).exclude(category__in=["", "uncategorized"])
    for post in posts.iterator():
        raw = (post.category or "").strip()
        slug = slugify(raw)
        cat = by_key.get(raw.lower()) or by_key.get(slug)
        if cat is None:
            name = raw.replace("-", " ").title()[:100] or slug
            cat = Category.objects.filter(name__iexact=name).first() or Category.objects.create(
                name=name, slug=slug or uuid.uuid4().hex[:8],
            )
            by_key[raw.lower()] = by_key[slug] = cat
        Post.objects.filter(pk=post.pk).update(category_fk=cat)


def fill_thumbnails_and_excerpts(apps, schema_editor):
    Post = apps.get_model("posts", "Post")
    changed = []
    for post in Post.objects.only("pk", "content", "excerpt", "image").iterator():
        content = post.content or ""
        match = IMG_SRC_RE.search(content)
        post.thumbnail = post.image or (html.unescape(match.group(1)) if match else "")
        if content and post.excerpt == _old_excerpt(content):
            post.excerpt = _new_excerpt(content)
        changed.append(post)
    Post.objects.bulk_update(changed, ["thumbnail", "excerpt"], batch_size=200)


class Migration(migrations.Migration):

    dependencies = [
        ("posts", "0005_keep_content_on_user_delete"),
    ]

    operations = [
        migrations.RunPython(link_categories, migrations.RunPython.noop),
        migrations.RemoveField(model_name="post", name="category"),
        migrations.RenameField(model_name="post", old_name="category_fk", new_name="category"),
        migrations.AlterField(
            model_name="post",
            name="category",
            field=models.ForeignKey(
                blank=True, null=True, on_delete=SET_NULL,
                related_name="posts", to="posts.category",
            ),
        ),
        migrations.AddField(
            model_name="post",
            name="thumbnail",
            field=models.URLField(
                blank=True, default="", editable=False, max_length=1000,
                help_text="Card image: the featured image, else the first image in the content (computed on save).",
            ),
        ),
        migrations.RunPython(fill_thumbnails_and_excerpts, migrations.RunPython.noop),
    ]
