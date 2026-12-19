"""
Comments are now stored as plain text.

The previous nh3 HTML sanitizer stored entities ("&lt;", "&amp;", "&#39;")
and kept a few formatting tags. Readers saw those entities literally,
because the frontend renders comments as text. Decode them back to the
characters people typed. Tags left by the old sanitizer (<p>, <b>, ...)
are reduced to their text, since nothing renders comment HTML any more.
"""

import html

import nh3
from django.db import migrations, models


def _to_plain_text(content):
    # Drop leftover formatting tags first (nh3 keeps the text inside them),
    # then decode entities. Old content was produced by nh3, so it is
    # well-formed and this round-trip is safe.
    return html.unescape(nh3.clean(content, tags=set())).strip()


def decode_entities(apps, schema_editor):
    for model_name in ("Comment", "LessonComment"):
        Model = apps.get_model("comments", model_name)
        changed = []
        for obj in Model.objects.only("pk", "content").iterator():
            plain = _to_plain_text(obj.content or "")
            if plain != obj.content:
                obj.content = plain
                changed.append(obj)
        # bulk_update skips save(), so updated_at and is_edited stay as they were
        Model.objects.bulk_update(changed, ["content"], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("comments", "0005_keep_content_on_user_delete"),
    ]

    operations = [
        migrations.AlterField(
            model_name="comment",
            name="content",
            field=models.TextField(
                help_text="Comment body as plain text (escape when rendering).",
                max_length=2000,
            ),
        ),
        migrations.RunPython(decode_entities, migrations.RunPython.noop),
    ]
