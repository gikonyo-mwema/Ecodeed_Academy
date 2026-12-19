"""
Post serializers — blog posts, categories and tags.

PostListSerializer   Cards and tables (lists, search, trending, recommended):
                     no article HTML; `thumbnail` gives the card image.
PostSerializer       One post (post page, editor): everything, incl. content.

`category` is the category's slug, readable and writable ('' or
'uncategorized' means none); `category_detail` nests the full category.
camelCase aliases (_id, createdAt, …) remain for existing frontend code.
`views` is only included for staff.
"""

from django.utils.text import slugify
from rest_framework import serializers

from users.serializers import PublicUserSerializer

from .models import Category, Post, Tag


# -----------------------------------------------------------------------
# Category / Tag
# -----------------------------------------------------------------------
class CategorySerializer(serializers.ModelSerializer):
    """Category with `post_count` = number of published posts."""

    post_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description", "emoji", "color_class", "order", "post_count"]
        read_only_fields = ["slug", "post_count"]


class TagSerializer(serializers.ModelSerializer):
    """Tag with `post_count` = number of published posts."""

    post_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Tag
        fields = ["id", "name", "slug", "post_count"]
        read_only_fields = ["slug", "post_count"]

    def validate_name(self, value):
        name = " ".join(value.split())
        if not slugify(name):
            raise serializers.ValidationError("Use at least one letter or number.")
        clash = Tag.objects.filter(name__iexact=name)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("A tag with this name already exists.")
        return name


class CategorySlugField(serializers.SlugRelatedField):
    """Category by slug. '' / null / 'uncategorized' mean no category."""

    def to_internal_value(self, data):
        if data in ("", None, "uncategorized"):
            return None
        return super().to_internal_value(data)


# -----------------------------------------------------------------------
# Posts
# -----------------------------------------------------------------------
class _PostFieldsMixin(serializers.Serializer):
    """Fields shared by the list and detail serializers."""

    _id = serializers.IntegerField(source="id", read_only=True)
    userId = serializers.IntegerField(source="user_id", read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)
    publishedAt = serializers.DateTimeField(source="published_at", read_only=True)
    user = PublicUserSerializer(read_only=True)
    category = CategorySlugField(
        slug_field="slug", queryset=Category.objects.all(), allow_null=True, required=False,
    )
    category_detail = CategorySerializer(source="category", read_only=True)
    tags_detail = TagSerializer(source="tags", many=True, read_only=True)
    numberOfLikes = serializers.SerializerMethodField()

    def get_numberOfLikes(self, obj):
        # Annotated in PostViewSet.get_queryset; count() as a fallback
        annotated = getattr(obj, "like_count", None)
        return annotated if annotated is not None else obj.likes.count()

    def to_representation(self, instance):
        # View counts are an admin-only metric
        data = super().to_representation(instance)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated and user.is_staff):
            data.pop("views", None)
        return data


class PostListSerializer(_PostFieldsMixin, serializers.ModelSerializer):
    """Lightweight post for cards and tables. No content, no like lists."""

    class Meta:
        model = Post
        fields = [
            "_id", "id", "userId", "user", "slug",
            "title", "excerpt", "image", "thumbnail",
            "category", "category_detail", "tags_detail",
            "status", "published_at", "publishedAt", "scheduled_for", "featured",
            "meta_description", "reading_time", "views", "numberOfLikes",
            "created_at", "updated_at", "createdAt", "updatedAt",
        ]
        read_only_fields = fields


class PostSerializer(_PostFieldsMixin, serializers.ModelSerializer):
    """
    One full post (post page, editor).

    Writes: `slug` is optional — leave it out and a never-published post's
    slug follows its title; once published it stays put unless set
    explicitly. Leave `excerpt` blank to have it generated from the content.
    New posts are drafts unless `status` says otherwise.
    """

    scheduledFor = serializers.DateTimeField(source="scheduled_for", read_only=True)
    tag_ids = serializers.PrimaryKeyRelatedField(
        queryset=Tag.objects.all(), many=True, write_only=True, required=False, source="tags",
    )
    slug = serializers.CharField(max_length=255, required=False, allow_blank=True)
    likedByMe = serializers.SerializerMethodField()

    class Meta:
        model = Post
        fields = [
            # Identity
            "_id", "id", "userId", "user", "slug",
            # Content
            "title", "content", "excerpt", "image", "thumbnail",
            # Classification
            "category", "category_detail", "tags", "tags_detail", "tag_ids",
            # Workflow
            "status", "published_at", "publishedAt", "scheduled_for", "scheduledFor", "featured",
            # SEO
            "meta_title", "meta_description", "canonical_url", "og_image", "twitter_image",
            # Metrics
            "reading_time", "views", "numberOfLikes", "likedByMe",
            # Timestamps
            "created_at", "updated_at", "createdAt", "updatedAt",
        ]
        read_only_fields = [
            "views", "created_at", "updated_at", "reading_time", "published_at", "thumbnail", "tags",
        ]

    def get_likedByMe(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated):
            return False
        return obj.likes.filter(pk=user.pk).exists()

    def validate_slug(self, value):
        if not value.strip():
            return ""  # blank = regenerate from the title
        slug = slugify(value)[:255]
        if not slug:
            raise serializers.ValidationError("Use letters, numbers or hyphens.")
        clash = Post.objects.filter(slug=slug)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("Another post already uses this URL.")
        return slug

    def validate(self, attrs):
        status = attrs.get("status", getattr(self.instance, "status", None))
        scheduled_for = attrs.get("scheduled_for", getattr(self.instance, "scheduled_for", None))
        if status == Post.Status.SCHEDULED and not scheduled_for:
            raise serializers.ValidationError({"scheduled_for": "Choose when the post should go live."})
        return attrs

    def create(self, validated_data):
        tags = validated_data.pop("tags", [])
        validated_data.setdefault("status", Post.Status.DRAFT)
        post = super().create(validated_data)
        if tags:
            post.tags.set(tags)
        return post

    def update(self, instance, validated_data):
        tags = validated_data.pop("tags", None)
        # Never-published posts: the URL follows the title until an explicit slug is given
        if (
            "slug" not in validated_data
            and instance.published_at is None
            and validated_data.get("title", instance.title) != instance.title
        ):
            validated_data["slug"] = ""
        post = super().update(instance, validated_data)
        if tags is not None:
            post.tags.set(tags)
        return post
