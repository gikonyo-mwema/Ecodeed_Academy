/**
 * PostEditorPage — Unified blog post creation and editing interface
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Professional blog post editor combining content creation, media management, SEO
 * optimization, and publishing workflow. Used for both creating new posts and
 * editing existing ones.
 * 
 * When `postId` is present in the URL → Edit mode
 * When no `postId` → Create mode (new post)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * 1. **Rich Text Editor (TipTap)**
 *    - Industry-standard editor (used by Substack, GitLab, etc.)
 *    - Formatting: Bold, italic, underline, code, lists, quotes, links
 *    - Headings (H1-H6), blockquotes, code blocks
 *    - Paste from Word/Google Docs (clean conversion)
 *    - Undo/Redo support
 *    - Word count display
 * 
 * 2. **Featured Image Management**
 *    - Drag-and-drop image upload
 *    - Paste image from clipboard
 *    - Image URL input (direct link)
 *    - Image preview in editor
 *    - Cloudinary integration for storage
 * 
 * 3. **Metadata**
 *    - Post title (required)
 *    - Slug generation (auto-generated from title, editable)
 *    - Category picker (loaded from API, no hardcoded list)
 *    - Tag picker (multi-select, free-form or from API suggestions)
 *    - Excerpt/Summary
 * 
 * 4. **SEO Optimization Panel**
 *    - Meta title and description
 *    - Canonical URL (for syndicated content)
 *    - Open Graph (OG) image and tags (for social sharing)
 *    - Twitter Card configuration
 *    - Schema.org structured data
 * 
 * 5. **Publishing Workflow**
 *    - Draft mode: Auto-save every 30 seconds
 *    - Publish: Immediate publication
 *    - Schedule: Future publication date/time
 *    - Featured/Unfeatured toggle (appears in homepage featured)
 * 
 * 6. **Live Preview**
 *    - Toggle between editor and preview view
 *    - Preview shows rendered HTML with styling
 *    - Real-time preview updates as you type
 * 
 * 7. **Form Validation**
 *    - Title is required
 *    - Content is required
 *    - Category is required
 *    - URL validation for links
 *    - Image optimization before upload
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * API INTEGRATION
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * **Endpoints:**
 *   GET /api/v1/categories/ — Fetch available post categories
 *   GET /api/v1/tags/ — Fetch available tags for autocomplete
 *   POST /api/v1/tags/ — Create a tag (from the tag picker)
 *   POST /api/v1/posts/ — Create new blog post (draft by default)
 *   GET /api/v1/posts/{postId}/ — Fetch post data for editing (any status for staff)
 *   PUT /api/v1/posts/{postId}/ — Update existing post (status decides publish/unpublish)
 *   POST /api/v1/upload/upload — Upload an image (featured or inline)
 * 
 * **Post Data Structure:**
 *   - title, slug, content (HTML from TipTap)
 *   - excerpt (summary text)
 *   - featuredImage (Cloudinary URL)
 *   - category, tags (relationship to taxonomies)
 *   - status (draft, published, scheduled)
 *   - publishedAt, scheduledFor (publication timing)
 *   - isFeatured (boolean for homepage display)
 *   - seoTitle, seoDescription, seoCanonical (SEO fields)
 *   - ogImage, twitterImage (social media images)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * STATE MANAGEMENT
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Local state:
 * - isEditMode: boolean (create vs edit)
 * - postData: { title, slug, content, category, tags, excerpt, etc. }
 * - featuredImage: File object or URL string
 * - categories: Array from API
 * - tags: Array from API
 * - loading: boolean (initial fetch for edit mode)
 * - saving: boolean (save in progress)
 * - error: string | null (error messages)
 * - showPreview: boolean (preview toggle)
 * - savedStatus: status as last persisted (decides draft vs live controls)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * AUTO-SAVE WORKFLOW
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Not yet live (new post / draft):
 *   - Every 30s, saves as draft IF the content changed since the last save
 *   - Reads the latest form state from a ref (no stale snapshots)
 *   - One save at a time (prevents duplicate drafts); failures shown in the top bar
 *   - Primary button publishes (or schedules)
 *
 * Live (published / scheduled):
 *   - No auto-save and no "Save Draft": saving never changes visibility
 *   - Primary button "Update" keeps the selected status; choosing Draft in
 *     the Status dropdown turns it into an explicit "Unpublish" (confirmed)
 * 
 * Leaving the page with unsaved changes triggers the browser's warning.
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * KEYBOARD SHORTCUTS
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * TipTap Editor supports standard formatting shortcuts:
 * - Ctrl+B / Cmd+B: Bold
 * - Ctrl+I / Cmd+I: Italic
 * - Ctrl+U / Cmd+U: Underline
 * - Ctrl+` : Code
 * 
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 * // In App.jsx router:
 * <Route path=\"/posts/create\" element={<PostEditorPage />} />
 * <Route path=\"/posts/:postId/edit\" element={<PostEditorPage />} />
 * 
 * // Navigation:
 * navigate('/posts/create'); // Create new
 * navigate(`/posts/${postId}/edit`); // Edit existing
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Alert, Spinner, Badge } from 'flowbite-react';
import {
  FiSave, FiEye, FiSend, FiClock, FiStar, FiArrowLeft, FiCheck,
} from 'react-icons/fi';

import TipTapEditor from '../components/Editor/TipTapEditor';
import FeaturedImageUpload from '../components/Editor/FeaturedImageUpload';
import SEOPanel from '../components/Editor/SEOPanel';
import PostContent from '../components/PostPage/PostContent';
import { apiFetch } from '../utils/api';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const AUTOSAVE_INTERVAL = 30_000; // 30 seconds

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft', icon: <FiSave size={14} />, color: 'gray' },
  { value: 'published', label: 'Published', icon: <FiSend size={14} />, color: 'success' },
  { value: 'scheduled', label: 'Scheduled', icon: <FiClock size={14} />, color: 'warning' },
];

// Statuses where the post is (or will automatically become) visible to readers.
// For these, saving must never silently change visibility.
const LIVE_STATUSES = ['published', 'scheduled'];

/**
 * Format a date as the value a <input type="datetime-local"> expects,
 * in the browser's LOCAL time. (toISOString() would give UTC, which the
 * input then misreads as local — shifting schedules by the UTC offset.)
 */
function toLocalInputValue(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** API payload for the current form state. */
function buildPayload(formData) {
  return {
    title: formData.title,
    content: formData.content,
    category: formData.category || 'uncategorized',
    image: formData.image || '',
    status: formData.status,
    scheduled_for: formData.status === 'scheduled' && formData.scheduled_for
      ? new Date(formData.scheduled_for).toISOString()
      : null,
    featured: formData.featured,
    tag_ids: formData.tag_ids,
    meta_title: formData.meta_title || '',
    meta_description: formData.meta_description || '',
    canonical_url: formData.canonical_url || '',
    og_image: formData.og_image || '',
    twitter_image: formData.twitter_image || '',
    // Sent only when edited by hand; otherwise the server keeps the URL
    // following the title (until first publish) and the excerpt following
    // the content.
    ...(formData.slugEdited ? { slug: formData.slug } : {}),
    ...(formData.excerptEdited ? { excerpt: formData.excerpt } : {}),
  };
}

/** Snapshot of the editable content, used to detect unsaved changes. */
function contentSnapshot(formData) {
  // eslint-disable-next-line no-unused-vars
  const { status, scheduled_for, ...content } = buildPayload(formData);
  return JSON.stringify(content);
}

// ---------------------------------------------------------------------------
// Category picker (fetches from API instead of hardcoded)
// ---------------------------------------------------------------------------
function CategorySelect({ value, onChange }) {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchCategories = async () => {
      try {
        const data = await apiFetch('/api/v1/categories/');
        if (!cancelled) {
          const cats = data?.results || data || [];
          setCategories(cats);
        }
      } catch {
        // Fallback: let the user type manually
        console.warn('Failed to fetch categories from API');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchCategories();
    return () => { cancelled = true; };
  }, []);

  return (
    <select
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-800 dark:text-white focus:ring-1 focus:ring-teal-500 focus:border-teal-500 min-w-[200px]"
      disabled={loading}
    >
      <option value="">Select category…</option>
      {categories.map((cat) => (
        <option key={cat.id || cat.slug} value={cat.slug}>
          {cat.emoji ? `${cat.emoji} ` : ''}{cat.name}
        </option>
      ))}
      {/* Allow legacy "uncategorized" */}
      {!categories.find((c) => c.slug === 'uncategorized') && (
        <option value="uncategorized">Uncategorized</option>
      )}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Tag multi-select (fetches from API, allows adding)
// ---------------------------------------------------------------------------
function TagSelect({ selected = [], onChange }) {
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newTag, setNewTag] = useState('');
  const [creating, setCreating] = useState(false);
  const [tagError, setTagError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const fetchTags = async () => {
      try {
        const data = await apiFetch('/api/v1/tags/?limit=200');
        if (!cancelled) setTags(data?.results || data || []);
      } catch {
        // Non-critical
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchTags();
    return () => { cancelled = true; };
  }, []);

  const toggle = (tagId) => {
    const next = selected.includes(tagId)
      ? selected.filter((id) => id !== tagId)
      : [...selected, tagId];
    onChange(next);
  };

  // Create a tag (or select the existing one with that name)
  const addTag = async () => {
    const name = newTag.trim().replace(/^#/, '');
    if (!name || creating) return;
    const existing = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (!selected.includes(existing.id)) onChange([...selected, existing.id]);
      setNewTag('');
      return;
    }
    setCreating(true);
    setTagError(null);
    try {
      const tag = await apiFetch('/api/v1/tags/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setTags((prev) => [...prev, tag].sort((a, b) => a.name.localeCompare(b.name)));
      onChange([...selected, tag.id]);
      setNewTag('');
    } catch (err) {
      setTagError(err.message || 'The tag could not be created.');
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <p className="text-xs text-gray-400">Loading tags…</p>;

  return (
    <div className="flex flex-col gap-2">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => {
            const isActive = selected.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => toggle(tag.id)}
                aria-pressed={isActive}
                className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${
                  isActive
                    ? 'bg-teal-100 dark:bg-teal-900 border-teal-400 text-teal-700 dark:text-teal-300'
                    : 'border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-teal-300'
                }`}
              >
                #{tag.name}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          id="new-tag"
          type="text"
          value={newTag}
          onChange={(e) => { setNewTag(e.target.value); setTagError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
          placeholder="Add a tag…"
          maxLength={80}
          aria-label="New tag name"
          className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1.5 bg-white dark:bg-gray-800 dark:text-white focus:ring-1 focus:ring-teal-500 w-48"
        />
        <Button size="xs" color="gray" onClick={addTag} disabled={!newTag.trim() || creating} isProcessing={creating}>
          Add tag
        </Button>
      </div>
      {tagError && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{tagError}</p>}
    </div>
  );
}

// =========================================================================
// Main component
// =========================================================================
export default function PostEditorPage() {
  const { postId } = useParams();
  const isEdit = Boolean(postId);
  const navigate = useNavigate();

  // ── Form state ──────────────────────────────────────────────────────
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    category: '',
    image: '',
    status: 'draft',
    scheduled_for: '',
    featured: false,
    tag_ids: [],
    slug: '',
    slugEdited: false,
    excerpt: '',
    excerptEdited: false,
    // SEO
    meta_title: '',
    meta_description: '',
    canonical_url: '',
    og_image: '',
    twitter_image: '',
  });
  const [loadingPost, setLoadingPost] = useState(isEdit);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [showPreview, setShowPreview] = useState(false);
  const [lastSaved, setLastSaved] = useState(null);
  const [autosaveError, setAutosaveError] = useState(null);
  // Status and URL slug as last persisted on the server (null = not saved yet)
  const [savedStatus, setSavedStatus] = useState(null);
  const [savedSlug, setSavedSlug] = useState(null);

  const existingPostId = useRef(null); // for auto-save of new posts that become drafts
  // Always-current form state for timers/callbacks (avoids stale closures)
  const formRef = useRef(formData);
  formRef.current = formData;
  // Content snapshot as last persisted; compared to detect unsaved changes
  const savedSnapshot = useRef(contentSnapshot(formData));
  // Guards against overlapping saves (which could POST duplicate drafts)
  const savingRef = useRef(false);

  const isLive = LIVE_STATUSES.includes(savedStatus);
  const isDirty = contentSnapshot(formData) !== savedSnapshot.current;

  // ── Field updater shorthand ─────────────────────────────────────────
  const update = useCallback((field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError(null);
    setSuccess(null);
  }, []);

  const updateSEO = useCallback((seoData) => {
    setFormData((prev) => ({ ...prev, ...seoData }));
  }, []);

  // ── Load existing post in edit mode ─────────────────────────────────
  useEffect(() => {
    if (!isEdit) return;

    let cancelled = false;
    const fetchPost = async () => {
      try {
        setLoadingPost(true);
        // Staff get posts of any status here (drafts, scheduled, archived)
        const data = await apiFetch(`/api/v1/posts/${postId}/?showAll=1`);
        if (cancelled) return;

        const post = data;
        existingPostId.current = post._id || post.id;
        const loaded = {
          title: post.title || '',
          content: post.content || '',
          category: post.category_detail?.slug || post.category || '',
          image: post.image || '',
          status: post.status || 'published',
          scheduled_for: post.scheduled_for ? toLocalInputValue(post.scheduled_for) : '',
          featured: post.featured || false,
          tag_ids: post.tags?.map((t) => (typeof t === 'object' ? t.id : t)) || [],
          meta_title: post.meta_title || '',
          meta_description: post.meta_description || '',
          canonical_url: post.canonical_url || '',
          og_image: post.og_image || '',
          twitter_image: post.twitter_image || '',
          slug: post.slug || '',
          slugEdited: false,
          excerpt: post.excerpt || '',
          excerptEdited: false,
        };
        savedSnapshot.current = contentSnapshot(loaded);
        setSavedStatus(loaded.status);
        setSavedSlug(post.slug || null);
        setFormData(loaded);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load post');
      } finally {
        if (!cancelled) setLoadingPost(false);
      }
    };
    fetchPost();
    return () => { cancelled = true; };
  }, [isEdit, postId]);

  // ── Save helpers ────────────────────────────────────────────────────
  /**
   * Create or update the post with `status`, from the CURRENT form state.
   * Returns the saved post, or null if another save was already running.
   */
  const persist = useCallback(async (status) => {
    if (savingRef.current) return null;
    savingRef.current = true;
    try {
      const snapshotForm = formRef.current;
      const payload = { ...buildPayload(snapshotForm), status };
      const id = existingPostId.current || postId;

      const data = id
        ? await apiFetch(`/api/v1/posts/${id}/`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/api/v1/posts/', { method: 'POST', body: JSON.stringify(payload) });

      existingPostId.current = data._id || data.id;
      savedSnapshot.current = contentSnapshot(snapshotForm);
      setSavedStatus(data.status || status);
      setSavedSlug(data.slug || null);
      // Show the server's automatic URL / excerpt unless the author is editing them
      setFormData((prev) => ({
        ...prev,
        slug: prev.slugEdited ? prev.slug : (data.slug || prev.slug),
        excerpt: prev.excerptEdited ? prev.excerpt : (data.excerpt ?? prev.excerpt),
      }));
      setLastSaved(new Date());
      setAutosaveError(null);
      return data;
    } finally {
      savingRef.current = false;
    }
  }, [postId]);

  /** Save as draft. Only offered while the post is not live. */
  const saveDraft = useCallback(async (silent = false) => {
    if (!formRef.current.title.trim()) return;
    if (!silent) setIsSubmitting(true);

    try {
      const data = await persist('draft');
      if (data && !silent) setSuccess('Draft saved');
    } catch (err) {
      const message = err.message || 'Failed to save draft';
      if (silent) setAutosaveError(message);
      else setError(message);
    } finally {
      if (!silent) setIsSubmitting(false);
    }
  }, [persist]);

  // ── Auto-save (drafts only, every 30s, only when something changed) ──
  useEffect(() => {
    if (isLive) return undefined; // never auto-change a live post

    const timer = setInterval(() => {
      const current = formRef.current;
      if (!current.title.trim()) return;
      if (contentSnapshot(current) === savedSnapshot.current) return;
      saveDraft(true);
    }, AUTOSAVE_INTERVAL);

    return () => clearInterval(timer);
  }, [isLive, saveDraft]);

  // ── Warn before leaving with unsaved changes ────────────────────────
  useEffect(() => {
    if (!isDirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  /**
   * Status the primary button will save. Drafts get published; a live
   * post keeps whatever the Status dropdown says (choosing Draft there is
   * an explicit unpublish).
   */
  const targetStatus = isLive || formData.status !== 'draft' ? formData.status : 'published';

  const primaryLabel = (() => {
    if (targetStatus === 'draft') return 'Unpublish';
    if (targetStatus === 'scheduled') return savedStatus === 'scheduled' ? 'Update' : 'Schedule';
    if (targetStatus === 'published') return savedStatus === 'published' ? 'Update' : 'Publish';
    return 'Save';
  })();

  const handlePublish = useCallback(async () => {
    const current = formRef.current;
    // Validation
    if (!current.title.trim()) {
      setError('Title is required');
      return;
    }
    if (!current.content.trim() || current.content === '<p></p>') {
      setError('Content is required');
      return;
    }
    if (targetStatus === 'scheduled' && !current.scheduled_for) {
      setError('Please set a publish date/time for scheduled posts');
      return;
    }
    if (targetStatus === 'draft' && !window.confirm('Unpublish this post? It will be hidden from readers until you publish it again.')) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const data = await persist(targetStatus);
      if (!data) {
        setError('A save is already in progress — please try again in a moment.');
        return;
      }
      // Only published posts have a public page to land on
      if (data.status === 'published') navigate(`/post/${data.slug}`);
      else navigate('/dashboard?tab=posts');
    } catch (err) {
      setError(err.message || 'Failed to save');
    } finally {
      setIsSubmitting(false);
    }
  }, [persist, targetStatus, navigate]);

  // ── Loading state ───────────────────────────────────────────────────
  if (loadingPost) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Spinner size="xl" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      {/* ── Top bar ────────────────────────────────────────────────────── */}
      <div className="sticky top-0 z-40 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-4 py-2">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          {/* Back */}
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 transition-colors"
          >
            <FiArrowLeft size={16} />
            Back
          </button>

          {/* Title */}
          <h1 className="text-sm font-medium text-gray-600 dark:text-gray-300 hidden sm:block">
            {isEdit ? 'Edit Post' : 'New Post'}
          </h1>

          {/* Actions */}
          <div className="flex items-center gap-2">
            {autosaveError ? (
              <span className="text-xs text-red-500 hidden sm:inline" role="status">
                Autosave failed — save manually
              </span>
            ) : isDirty ? (
              <span className="text-xs text-gray-400 hidden sm:inline">Unsaved changes</span>
            ) : lastSaved && (
              <span className="text-xs text-gray-400 hidden sm:flex items-center gap-1">
                <FiCheck size={12} />
                Saved {lastSaved.toLocaleTimeString()}
              </span>
            )}

            {/* Live posts are saved with Update; "Save Draft" would unpublish them */}
            {!isLive && (
              <Button
                size="sm"
                color="gray"
                onClick={() => saveDraft(false)}
                disabled={isSubmitting || !formData.title.trim()}
              >
                <FiSave size={14} className="mr-1" />
                Save Draft
              </Button>
            )}

            <Button
              size="sm"
              color="gray"
              onClick={() => setShowPreview((v) => !v)}
            >
              <FiEye size={14} className="mr-1" />
              {showPreview ? 'Edit' : 'Preview'}
            </Button>

            {/* The real page; staff can open unpublished posts (preview banner) */}
            {savedSlug && (
              <a
                href={`/post/${savedSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-teal-600 dark:text-teal-400 hover:underline hidden md:inline"
              >
                Open on site{isDirty ? ' (last save)' : ''}
              </a>
            )}

            <Button
              size="sm"
              className="bg-teal-500 hover:bg-teal-600 text-white"
              onClick={handlePublish}
              disabled={isSubmitting}
              isProcessing={isSubmitting}
            >
              <FiSend size={14} className="mr-1" />
              {primaryLabel}
            </Button>
          </div>
        </div>
      </div>

      {/* ── Error / Success alerts ─────────────────────────────────────── */}
      <div className="max-w-5xl mx-auto px-4 mt-4">
        {error && (
          <Alert color="failure" onDismiss={() => setError(null)} className="mb-4">
            {error}
          </Alert>
        )}
        {success && (
          <Alert color="success" onDismiss={() => setSuccess(null)} className="mb-4">
            {success}
          </Alert>
        )}
      </div>

      {/* ── Preview mode ───────────────────────────────────────────────── */}
      {showPreview ? (
        <div className="max-w-4xl mx-auto px-4 py-8">
          <h1 className="text-3xl lg:text-4xl font-serif font-bold mb-4">{formData.title || 'Untitled Post'}</h1>
          {formData.image && (
            <img src={formData.image} alt="" className="w-full max-h-96 object-cover rounded-lg mb-6" />
          )}
          <PostContent html={formData.content} />
        </div>
      ) : (
        /* ── Edit mode ───────────────────────────────────────────────── */
        <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">

          {/* ── Title ───────────────────────────────────────────────── */}
          <input
            type="text"
            value={formData.title}
            onChange={(e) => update('title', e.target.value)}
            placeholder="Post title…"
            className="w-full text-3xl lg:text-4xl font-serif font-bold border-0 border-b-2 border-transparent focus:border-teal-400 bg-transparent dark:text-white placeholder-gray-300 dark:placeholder-gray-600 focus:ring-0 pb-2 transition-colors"
            autoFocus={!isEdit}
          />

          {/* ── Metadata row ────────────────────────────────────────── */}
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label className="text-xs text-gray-500 dark:text-gray-400 block mb-1">Category</label>
              <CategorySelect
                value={formData.category}
                onChange={(v) => update('category', v)}
              />
            </div>

            <div>
              <label className="text-xs text-gray-500 dark:text-gray-400 block mb-1">Status</label>
              <select
                value={formData.status}
                onChange={(e) => update('status', e.target.value)}
                className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-800 dark:text-white focus:ring-1 focus:ring-teal-500 min-w-[140px]"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
                {formData.status === 'archived' && <option value="archived">Archived</option>}
              </select>
            </div>

            {/* Schedule datetime — shown only when status === 'scheduled' */}
            {formData.status === 'scheduled' && (
              <div>
                <label className="text-xs text-gray-500 dark:text-gray-400 block mb-1">Publish At</label>
                <input
                  type="datetime-local"
                  value={formData.scheduled_for}
                  onChange={(e) => update('scheduled_for', e.target.value)}
                  min={toLocalInputValue(new Date())}
                  className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-800 dark:text-white focus:ring-1 focus:ring-teal-500 min-w-[200px]"
                  required
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 dark:text-gray-400">Featured</label>
              <button
                type="button"
                onClick={() => update('featured', !formData.featured)}
                className={`p-1.5 rounded-full transition-colors ${
                  formData.featured
                    ? 'bg-amber-100 dark:bg-amber-900 text-amber-600'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-400'
                }`}
                title={formData.featured ? 'Unfeatured' : 'Mark as featured'}
              >
                <FiStar size={16} fill={formData.featured ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          {/* ── Tags ─────────────────────────────────────────────────── */}
          <div>
            <label className="text-xs text-gray-500 dark:text-gray-400 block mb-1.5">Tags</label>
            <TagSelect
              selected={formData.tag_ids}
              onChange={(ids) => update('tag_ids', ids)}
            />
          </div>

          {/* ── Featured Image ───────────────────────────────────────── */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-2">
              Featured Image
            </label>
            <FeaturedImageUpload
              value={formData.image}
              onChange={(url) => update('image', url)}
            />
          </div>

          {/* ── Editor ───────────────────────────────────────────────── */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-2">
              Content
            </label>
            <TipTapEditor
              content={formData.content}
              onChange={(html) => update('content', html)}
              placeholder="Start writing your article…"
              minHeight="400px"
            />
          </div>

          {/* ── URL and excerpt ──────────────────────────────────────── */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="post-slug" className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1">
                Post URL
              </label>
              <div className="flex items-center rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 focus-within:ring-1 focus-within:ring-teal-500">
                <span className="pl-3 text-sm text-gray-400 select-none">/post/</span>
                <input
                  id="post-slug"
                  type="text"
                  value={formData.slug}
                  placeholder="generated-from-the-title"
                  onChange={(e) => setFormData((prev) => ({ ...prev, slug: e.target.value, slugEdited: true }))}
                  className="flex-1 min-w-0 text-sm border-0 bg-transparent dark:text-white focus:ring-0 py-2 pr-3 pl-1"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {savedStatus === 'published'
                  ? 'Changing this breaks links people have already shared.'
                  : 'Follows the title until you publish, unless you change it here.'}
              </p>
            </div>
            <div className="min-w-0">
              <label htmlFor="post-excerpt" className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1">
                Excerpt
              </label>
              <textarea
                id="post-excerpt"
                rows={3}
                maxLength={300}
                value={formData.excerpt}
                placeholder="Leave blank to use the opening of the post."
                onChange={(e) => setFormData((prev) => ({ ...prev, excerpt: e.target.value, excerptEdited: true }))}
                className="w-full text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-800 dark:text-white focus:ring-1 focus:ring-teal-500"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Shown on post cards, in search results and as the subtitle. {formData.excerpt.length}/300
              </p>
            </div>
          </div>

          {/* ── SEO Panel ────────────────────────────────────────────── */}
          <SEOPanel formData={formData} onChange={updateSEO} />
        </div>
      )}
    </div>
  );
}
