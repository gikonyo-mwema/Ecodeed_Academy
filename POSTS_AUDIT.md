# Posts Workflow Audit

**Date:** 2026-10-30
**Scope:** The full blog lifecycle: post cards → listing/search → post detail page → comments → reader sign-in → admin dashboard (posts list, editor, comment moderation) → backend API (posts, comments, social auth).

**Method:** I read the code from end to end. Backend findings marked **✅ Verified** were reproduced against a throwaway SQLite test run (`APITestCase` in the scratchpad; nothing was added to the repo). The rest come from reading the code, with file and line references.

**Severity key**

| Level | Meaning |
|---|---|
| **P0 – Critical** | Security hole, privacy leak, or silent data loss. Fix before anything else. |
| **P1 – High** | A feature is broken or badly misbehaves for real users or admins. |
| **P2 – Medium** | Frontend and backend disagree, data is inconsistent, or an industry-standard behaviour is missing. |
| **P3 – Low** | UX/UI polish, accessibility, performance hygiene. |
| **OE** | Over-engineering or dead code. Adds maintenance cost and gives nothing back. |

---

## 1. Executive summary

The reader-facing surface looks good: skeletons, TOC, share buttons, JSON-LD. Underneath it, these problems need attention now:

1. **Anyone can sign in as anyone, including an admin.** The Google endpoint accepts a bare email with no token. The X/Twitter "complete" endpoint does the same. ✅ Verified
2. **Any logged-in reader can edit, delete or approve any comment**, including their own spam. The default DRF router routes have no ownership check. ✅ Verified
3. **Every commenter's and author's email and phone number are public.** They appear in the API, and the email is shown on the page as `@username`. ✅ Verified
4. **The editor autosave silently destroys work.** It uses a stale snapshot of the content, it hits a 20-saves-per-hour throttle after about 10 minutes (which then blocks Publish), and "Save Draft" on a live post unpublishes it.
5. **The admin dashboard numbers are wrong.** "Total Posts" and "Total Comments" show the page size (≤ 9), not the real totals. Comment moderation exists in the backend but has no UI.

---

## 2. P0 – Critical

### 2.1 Account takeover via Google sign-in (no token verification) ✅ Verified
- **Where:** [backend/users/social_auth.py:142-158](backend/users/social_auth.py#L142-L158), [frontend/src/components/OAuth.jsx:113-119](frontend/src/components/OAuth.jsx#L113-L119)
- **What:** In the "Firebase flow" branch the backend trusts `request.data['email']` and returns JWTs. The frontend sends only `{email, name, googlePhotoUrl}` and never sends the Firebase ID token. Its docblock says it does.
- **Proof:** `POST /api/v1/auth/google/ {"email":"admin@x.com"}` → `200`, `access` token returned, `isAdmin: true`.
- **Fix:** Send `await result.user.getIdToken()` from the frontend. On the backend, verify it with `firebase_admin.auth.verify_id_token()` (or Google's `id_token.verify_oauth2_token` with your client ID as audience). Then require `email_verified`. Delete the email-only branch.
- **Related:** the `access_token` branch calls `/userinfo` but never checks the token's audience, so a Google token issued to *any* app is accepted. Use ID tokens with an `aud` check instead.

### 2.2 Account takeover via X/Twitter "complete" endpoint ✅ Verified
- **Where:** [backend/users/social_auth.py:390-420](backend/users/social_auth.py#L390-L420)
- **What:** `POST /api/v1/auth/twitter/complete/ {"email": <victim>, "twitter_id": <anything>}` returns tokens for the victim's existing account. Nothing ties `twitter_id` to a real, completed OAuth exchange, and the email is never verified.
- **Context:** The frontend no longer offers X or Facebook sign-in ([OAuth.jsx](frontend/src/components/OAuth.jsx) is "Google only"), so these endpoints are dead code with live risk.
- **Fix:** Remove the X and Facebook routes from [backend/users/urls.py:64-68](backend/users/urls.py#L64-L68) until they're needed. If X comes back, keep the verified `twitter_id` server-side (session) between callback and complete, and send an email-verification link before linking to an existing account.
- **Also broken:** the X `redirect_uri` is `/api/auth/twitter/callback/` ([social_auth.py:257](backend/users/social_auth.py#L257), [:306](backend/users/social_auth.py#L306)), but the route is mounted at `/api/v1/auth/...`, so the flow could never finish anyway.
- **Facebook:** the token is checked via `/me` but not against your app ID (`debug_token` / `appsecret_proof`), so token substitution from another app works.

### 2.3 Any authenticated user can edit, delete, or approve any comment ✅ Verified
- **Where:** [backend/comments/views.py:80-84](backend/comments/views.py#L80-L84), [backend/comments/urls.py:411-417](backend/comments/urls.py#L411-L417)
- **What:** `CommentViewSet` is a full `ModelViewSet` registered on a router with only `IsAuthenticatedOrReadOnly`. The legacy `editComment`/`deleteComment` actions have an owner check, but the router also exposes the default `PUT/PATCH/DELETE /api/v1/comments/comments/{id}/`, which has none. `status` is writable in `CommentSerializer`.
- **Proof (as user "mallory"):**
  - `PATCH` alice's comment → `200`, content becomes `"hacked"`
  - `PATCH` own spam comment `{"status":"approved"}` → `200`, now approved
  - `DELETE` alice's comment → `204`, gone
- **The same pattern exists in `LessonCommentViewSet`** ([views.py:325-329](backend/comments/views.py#L325-L329)).
- **Fix:** Use `mixins.ListModelMixin` and the specific mixins you need (or `http_method_names`). Apply `IsOwnerOrAdmin` at viewset level. Make `status`, `post`, `user` and `parent` read-only in the public serializer.

### 2.4 Moderated, spam and rejected comments are publicly listable ✅ Verified
- **Where:** same router; `queryset = Comment.objects.all()`
- **Proof:** an anonymous `GET /api/v1/comments/comments/` returns the spam comment.
- **Fix:** Filter the public queryset to `status=APPROVED` and to published posts, and keep the full list for admins only.

### 2.5 Email and phone number of every commenter and author are public ✅ Verified
- **Where:** [backend/users/serializers.py:57-60](backend/users/serializers.py#L57-L60) is nested into [posts/serializers.py:172](backend/posts/serializers.py#L172) and [comments/serializers.py:197,269](backend/comments/serializers.py#L269)
- **What:** `UserSerializer` exposes `email`, `username` (= email alias), `phone_number`, `user_type`, `hasEnrollments` and `isAdmin`. It is embedded in every post, comment and reply payload, all public.
- **On screen:** [Comments.jsx:142](frontend/src/components/Comments.jsx#L142) renders `@${user.username}`, which prints the commenter's **email address** under every comment. [CommentSection.jsx:231](frontend/src/components/CommentSection.jsx#L231) does the same for "Signed in as".
- **Legal:** This is a personal-data exposure under Kenya's Data Protection Act 2019 and GDPR.
- **Fix:** Create a `PublicAuthorSerializer` (`id`, `display_name`, `avatar`) for posts and comments. Show the full name (or a chosen display name) instead of `@username`.
- **Performance side effect:** `hasEnrollments` runs one `Enrollment` query **per user per comment/reply** (N+1).

### 2.6 Editor autosave overwrites newer content with a stale snapshot (data loss)
- **Where:** [frontend/src/pages/PostEditorPage.jsx:363-372](frontend/src/pages/PostEditorPage.jsx#L363-L372)
- **What:** The interval is created with `saveDraft` captured at the time `status` or `title` last changed. Its dependency list deliberately leaves out content (`eslint-disable`). Every 30 s it `PUT`s the **content as it was when the title was last edited**.
- **Scenario:** Type a title, write 1,000 words, click Save Draft (correct). 30 s later autosave runs and replaces the draft with the empty or early body.
- **Fix:** Keep the latest form data in a `useRef`, or use a debounced save keyed on a dirty flag. Only save when something changed.

### 2.7 Autosave exhausts the 20-saves-per-hour write throttle, then Publish fails ✅ Verified
- **Where:** [backend/posts/throttles.py:28-31](backend/posts/throttles.py#L28-L31), [views.py:95-100](backend/posts/views.py#L95-L100)
- **What:** `PostWriteThrottle` allows 20 create/update calls per hour. Autosave sends one every 30 s even when nothing changed, so the 21st write (about 10 minutes in) returns `429`. Autosave errors are swallowed (`silent`), so the admin keeps typing unaware. When they click **Publish/Update**, it fails for up to an hour.
- **Proof:** 22 consecutive admin `PATCH`es end with `[200, 429, 429]`.
- **Fix:** Exempt staff, or raise the limit a lot (e.g. 600/hour). Add a dirty check so unchanged content is never sent. Show autosave failures.

### 2.8 "Save Draft" on a published post silently unpublishes it
- **Where:** [PostEditorPage.jsx:400-401](frontend/src/pages/PostEditorPage.jsx#L400-L401)
- **What:** `saveDraft` always sends `status: 'draft'`. An admin fixing a typo on a live article who clicks "Save Draft" takes it offline (it vanishes from the site, feeds and sitemap).
- **Related:** in edit mode the primary button says **"Update"**. For a draft, it sets `status: 'published'` ([line 450](frontend/src/pages/PostEditorPage.jsx#L450)), so "Update" publishes the draft live.
- **Industry standard:** WordPress and Ghost show **Save draft / Preview / Publish** for drafts and **Update / Unpublish** for live posts. Saving never changes visibility, and visibility changes always need an explicit action.

### 2.9 Readers can upload images to your Cloudinary account
- **Where:** [backend/posts/views.py:488](backend/posts/views.py#L488)
- **What:** `UploadImageView` uses `IsAuthenticated`, so any registered reader can upload up to 30 images per hour. A reader account got past the permission check (✅ verified: `400 No image provided`, not `403`). The upload exception text is also returned to the client (`"Cloudinary upload failed: {exc}"`).
- **Fix:** `IsAdminUser` (or staff/author role), and return a generic error message.

---

## 3. P1 – High (broken features)

### 3.1 Callouts and YouTube embeds are lost when a post is re-edited
- **Where:** [backend/posts/models.py:23-34](backend/posts/models.py#L23-L34) and the TipTap extensions
- **What:** The nh3 allow-list drops `data-callout-type` and `data-youtube-video` (✅ verified with the real allow-list). TipTap's parse rules need those attributes (`div[data-callout-type]`, `div[data-youtube-video] iframe`). When an admin reopens the post, those blocks can't be parsed and are dropped from the document, so the next save deletes them for good.
- **Fix:** Add `data-callout-type` to `div`, add `data-youtube-video` to `div`, and add `allow` to `iframe`. Restrict `iframe src` to an allow-list of hosts (YouTube/Vimeo) using nh3 `attribute_filter`.

### 3.2 Comments containing `<`, `>` or `&` display as `&lt;`, `&gt;`, `&amp;` ✅ Verified
- **Where:** [backend/comments/models.py:20-26](backend/comments/models.py#L20-L26), [Comments.jsx:178](frontend/src/components/Comments.jsx#L178)
- **What:** The backend treats comments as HTML and escapes them (`"a < b & c"` → `"a &lt; b &amp; c"`). The frontend renders them as plain text, so readers see the entities. `<script>` content is also dropped silently.
- **Fix:** Pick one model. Recommended: **plain text**. Store the raw text (strip tags), let React escape it on render, and convert newlines and links on the client.

### 3.3 Edited comment bypasses the length limit
- `CommentCreateSerializer` limits content to 2000 characters, but `editComment` ([views.py:249-262](backend/comments/views.py#L249-L262)) has no limit. `TextField(max_length=2000)` isn't enforced by the database. The frontend limits new comments to **200** characters ([CommentSection.jsx:132](frontend/src/components/CommentSection.jsx#L132)) and edits to nothing. That gives three different limits.

### 3.4 Threaded replies exist in the backend but never appear
- The backend returns `replies[]` and accepts `parentId`. The frontend has no Reply button and never renders `comment.replies`. Any reply created through the API or Django admin is invisible.

### 3.5 Search "Sort By → Oldest First" does nothing
- **Where:** [frontend/src/pages/Search.jsx:442](frontend/src/pages/Search.jsx#L442), [:291](frontend/src/pages/Search.jsx#L291), [:332](frontend/src/pages/Search.jsx#L332)
- **What:** The select writes `asc`/`desc` into the **`sort`** (field) key instead of **`order`**. After the URL sync, `order` is `undefined`, so the URL becomes `?sort=asc&order=undefined`. The backend rejects `sort=asc`, falls back to `published_at`, and sorts descending.
- **Also:** because the UI always sends `sort`, the backend's **relevance ranking for search is never used** ([views.py:183](backend/posts/views.py#L183)).

### 3.6 Search can return duplicate posts and wrong counts
- **Where:** [backend/posts/views.py:167-181](backend/posts/views.py#L167-L181)
- **What:** `.distinct()` followed by an annotation over the `tags` join. A post with two tags where one row scores 2 (tag match) and another scores 1 (content match) produces two rows. Pagination totals are inflated too.
- **Fix:** Annotate with a subquery or `Max(Case(...))` before ordering, or use MySQL FULLTEXT through raw SQL or `django-mysql`.

### 3.7 Author links all go to a 404
- `/user/:id` is linked from [PostCard.jsx:79](frontend/src/components/PostCard.jsx#L79), [PostPage.jsx:293](frontend/src/pages/PostPage.jsx#L293) and the JSON-LD `author.url`, but [App.jsx](frontend/src/App.jsx#L88-L130) has no such route. Google also sees a broken author URL in structured data.

### 3.8 "Forgot password?" goes to a 404
- [SignIn.jsx](frontend/src/pages/SignIn.jsx) links to `/forgot-password`. There's no route and no backend reset endpoint. Readers who signed up with email and forgot their password can't recover the account.

### 3.9 Scheduled time shifts by the UTC offset on every save
- **Where:** [PostEditorPage.jsx:341-343](frontend/src/pages/PostEditorPage.jsx#L341-L343), [:614](frontend/src/pages/PostEditorPage.jsx#L614)
- **What:** The stored UTC time is put into `<input type="datetime-local">` with `toISOString().slice(0,16)`, which is UTC, but the input reads it as **local** time. In Nairobi (UTC+3), a post scheduled for 10:00 shows as 07:00. Saving without touching it reschedules it to 07:00 local (3 hours earlier), and each further save moves it back again. The `min` attribute has the same mistake, so you can pick times up to 3 hours in the past.
- **Fix:** Format with local components (`date-fns` `format(d, "yyyy-MM-dd'T'HH:mm")`) and show the timezone next to the field.

### 3.10 Publishing a scheduled post sends the admin to an error page
- [PostEditorPage.jsx:467](frontend/src/pages/PostEditorPage.jsx#L467) always navigates to `/post/{slug}`. Scheduled posts are hidden from the public API, so the admin lands on "Failed to load post". Go back to the dashboard with a "Scheduled for …" toast instead.

### 3.11 Admin dashboard "Total Posts" and "Total Comments" are wrong
- **Where:** [frontend/src/components/Admin/DashboardComponent.jsx:171](frontend/src/components/Admin/DashboardComponent.jsx#L171), [:197-198](frontend/src/components/Admin/DashboardComponent.jsx#L197-L198)
- **What:** The code reads `response.count`, but posts return `totalPosts` and comments return `totalComments`. The fallback is `responseData.length`, so the stat cards show **9 at most**. It also calls `/api/v1/posts/` without `showAll`, so drafts are left out anyway.
- **Fix:** Use the existing (but unused) `/api/v1/posts/stats/` endpoint, and read `totalComments`.

### 3.12 Comment moderation is backend-only
- The backend has `status` (pending/approved/spam/rejected), `PATCH /moderate/`, `POST /moderate-bulk/`, a status filter, `pendingCount` and `spamCount`. [DashComments.jsx](frontend/src/components/Admin/Comments/DashComments.jsx) only offers **Delete**. New comments default to `APPROVED` ([comments/models.py:70-75](backend/comments/models.py#L70-L75)), so there's no pre-moderation either.
- The admin table shows a numeric **PostId** (no title or link), a ✓/✗ icon in the **"UserId"** column instead of a name, no status, no parent/reply context, and failed deletes give no feedback.

### 3.13 Deleted post stays in the admin list after "Show More"
- [usePostFetch.js](frontend/src/components/Admin/Posts/hooks/usePostFetch.js) refetches the *current* page after a delete. For page > 1 it **appends with de-duplication** onto the old list, so the deleted row stays. Reset to page 1 or remove the row locally.

### 3.14 Admin fetch error can't be dismissed
- [DashPosts.jsx:104](frontend/src/components/Admin/Posts/DashPosts.jsx#L104): `onDismiss` clears only `publishError`. If `fetchError` is set, the alert can't be closed.

### 3.15 Unvalidated query params crash with 500s ✅ Verified
- `GET /api/v1/posts/?exclude=abc`, `/posts/?postId=abc`, `/posts/trending/?limit=x`, `/posts/recommended/1/?limit=x`, `/comments/getPostComments/abc`, `/comments/getComments?startIndex=x`, `?dateFrom=garbage` all raise `ValueError` or `ValidationError`, which return 500. `getComments` also has **no maximum** on `limit`.
- **Fix:** Use `django-filter` FilterSets (already in `DEFAULT_FILTER_BACKENDS`) or `int()` with try/except and clamping.

---

## 4. P2 – Medium (frontend/backend mismatches and data consistency)

### 4.1 Two category systems that disagree
- `Post.category` (legacy string) and `Post.category_fk` (FK) both exist. The editor sends only the `category` slug and **never sends `category_id`** ([PostEditorPage.jsx:379](frontend/src/pages/PostEditorPage.jsx#L379)). The model comment says the FK will be "populated on save", but nothing does that. As a result:
  - `category_detail` is `null` for every editor-created post, so the post page falls back to `formatCategoryLabel(slug)` and ignores the admin-defined name, emoji and `color_class`.
  - `Category.post_count` (`Count("posts")` on the FK) stays **0** for those posts, so Home's "Browse Categories" (sorted by count) is effectively unsorted.
  - RSS category feeds and `feeds.py` category tags (FK-based) miss them.
  - `/posts/stats/ byCategory` groups by the legacy string.
- **Fix:** Send `category_id`, backfill `category_fk` with a data migration, then drop the CharField.

### 4.2 Category counts include drafts, and the category list is cached for 15 minutes
- `Count("posts")` counts drafts, scheduled and archived posts. The public category list is wrapped in `cache_page(15 min)`, so a category an admin creates doesn't appear in the editor dropdown for up to 15 minutes. Home *also* polls categories every 60 s ([Home.jsx:176](frontend/src/pages/Home.jsx#L176)), which does nothing against a 15-minute server cache.

### 4.3 Tags can't be created from the dashboard
- `TagViewSet` is read-only. The editor's `TagSelect` only toggles existing tags, even though the docblock says "free-form". New tags need Django admin.

### 4.4 Excerpt and slug are fixed at the first save
- **Where:** [posts/models.py:233-250](backend/posts/models.py#L233-L250) ✅ Verified
- Excerpt is generated only `if not self.excerpt`, and slug only `if not self.slug`. With autosave, the first save is often an early draft (title "Draft", body "first draft words"), so the published post keeps `slug=draft` and an excerpt from the draft text forever. ✅ Verified: after editing the content and title, the excerpt was still `first draft words` and the slug still `draft`.
- No editor field exists for either.
- **Industry standard:** regenerate the slug from the title until first publish, then lock it. Show an editable slug and excerpt. Regenerate the auto-excerpt whenever the excerpt wasn't set by hand.

### 4.5 View counting has the wrong design
- **Where:** [PostPage.jsx:162-168](frontend/src/pages/PostPage.jsx#L162-L168), [views.py:242-248](backend/posts/views.py#L242-L248), [throttles.py:14-24](backend/posts/throttles.py#L14-L24)
- The page loads the post via `?slug=` and then makes a **second full GET** of the same post just to bump the counter. That means two full HTML payloads per view.
- The increment happens on a **GET**, so bots, link-preview fetchers, prefetchers and the editor (`/posts/{id}/?showAll=1`) inflate views. **Every editor load counts as a view.**
- The throttle comment says "1 per post per IP per minute", but the rate is `60/min`. When it trips it returns **429 for the whole post fetch**, instead of just not counting.
- **Fix:** Retrieve by slug (`lookup_field="slug"`). Count views with a `POST /posts/{id}/view/` beacon, de-duplicated by cache key (IP+post, 30 min) or session, and skip staff and bots.

### 4.6 Admin list order buries new drafts
- With `showAll=1` the default sort is `-published_at`. Drafts have `published_at = NULL`, which MySQL sorts **last** in DESC, so a new draft appears at the bottom of "Manage Posts". The admin list should sort by `-updated_at` by default. The table already shows "updatedAt" in its Date column.

### 4.7 Overview, list and public counts disagree
- The Overview shows published-only (and page-capped) numbers. Manage Posts shows all statuses. The `/posts/stats/` endpoint, built for this, is unused (**OE**). `includeStats`/`lastMonthPosts` on the list endpoint is also unused.

### 4.8 Dates are inconsistent across surfaces
- Card text shows `publishedAt`, but `<time dateTime>` uses `createdAt` ([PostCard.jsx:211](frontend/src/components/PostCard.jsx#L211)).
- Trending widget shows `createdAt` ([Home.jsx](frontend/src/pages/Home.jsx)).
- Search date filters use `created_at`, not `published_at`.
- Republishing keeps the old `published_at`.

### 4.9 `featured` flag does nothing on the public site
- The editor has a star toggle and the backend has an index and a filter, but Home never asks for `featured=1`. Either build a featured hero slot or remove the flag.

### 4.10 "Trending" is really "most viewed of all time"
- `order_by("-views")` with no time window, cached 5 min. Old posts stay there forever. Use views over the last 7 or 30 days, which needs a `PostView` table or a daily rollup.

### 4.11 Like-post feature: backend only
- `Post.likes` and `POST /posts/{id}/like/` exist, but there's no like UI on the post page. Meanwhile the payload ships `likes: [user_ids…]` for every post and comment, which leaks who liked what and grows without bound.

### 4.12 Comments are allowed on unpublished posts
- `create` accepts any `postId`, including drafts, and replies to spam or rejected parents.

### 4.13 Default `status=published` on create
- [posts/serializers.py:236-242](backend/posts/serializers.py#L236-L242): an API create without `status` publishes straight away. Default to draft.

### 4.14 Sign-in from the comment box loses your place
- "Sign In" ([CommentSection.jsx:237](frontend/src/components/CommentSection.jsx#L237)) and like-while-logged-out (`navigate('/sign-in')`) don't pass `?redirect=`. After signing in, the reader lands on `/` instead of back on the article. `withRedirect()` already exists in [utils/redirect.js](frontend/src/utils/redirect.js); use it.

### 4.15 Social sign-in overwrites custom avatars
- `_get_or_create_social_user` replaces `profile_picture` with the provider photo **on every login**, so a user-uploaded avatar gets reverted. It also auto-links a social login to an existing email+password account without confirmation (pre-hijack risk; see 2.1).

### 4.16 Tokens live in `localStorage`
- JWTs are kept in `localStorage` ([utils/api.js](frontend/src/utils/api.js)), even though the backend is set up for `JWTCookieAuthentication` (httpOnly cookies). Any XSS, such as through the permissive `style`/`iframe` allowance, can steal the token. Move to httpOnly cookies.

---

## 5. P3 – UX / UI

### Post cards and listings
- **Card image state goes stale:** `useState(post?.image …)` runs only once. If the card first renders with `isLoading`/no post and data arrives later, it keeps the default image ([PostCard.jsx:98](frontend/src/components/PostCard.jsx#L98)).
- **The list API sends full HTML `content`** for every card, just so the card can find a fallback image. That's a large payload on Home and Search. Add a lightweight `PostListSerializer` (no content, no likes) with `thumbnail` computed on the server.
- Card category badge uses the legacy string and the hard-coded colour map, not `category_detail.color_class`.
- Default avatar is a **960 px Pixabay hot-link** (the comment says "32×32"). It's used in 4 places. Self-host a tiny SVG.
- Home pagination isn't in the URL (`?page=`), so Back, refresh and sharing all reset to page 1. Search's "Show more" uses `fetched.length === 9` instead of `hasNextPage`, so a button appears when exactly 9 results exist.
- **Home shows a fake "Sample Post (Dev Fallback)" in dev** when the API fails ([Home.jsx:120](frontend/src/pages/Home.jsx#L120)). This hides real errors during development.
- Search fetches have no `AbortController`, so quick filter changes can race and show stale results.

### Post detail page
- **TOC links jump to the wrong heading.** [PostContent.jsx:88](frontend/src/components/PostPage/PostContent.jsx#L88) numbers *all* h1–h6, while [TableOfContents.jsx:22](frontend/src/components/PostPage/TableOfContents.jsx#L22) numbers only h2/h3. Any h1 or h4 earlier in the article shifts every link after it. Generate slug IDs once, in one place (`slugify(heading text)`), which also gives readable, shareable anchors.
- **Share previews are blank on Facebook, LinkedIn, WhatsApp and X.** OG and Twitter tags are only injected by `react-helmet` at runtime. Social crawlers don't run JS, and no SSR or prerender exists. Have Django serve `/post/<slug>` with the meta tags in the HTML shell, or prerender.
- **Share URL includes `#heading-N`** after a TOC click, because the share buttons use `window.location.href` ([SocialShareButtons.jsx:51](frontend/src/components/PostPage/SocialShareButtons.jsx#L51)). Use the canonical URL. Also add `navigator.share()` on mobile (the standard), and rebrand Twitter as X.
- **Auto-excerpt shown as the subtitle repeats the first paragraph** word for word.
- Hero image is rendered **below** the TOC. The usual order is title → meta → hero → (TOC sidebar) → body.
- 404 and network failure share one message. "Try Again" does a full `window.location.reload()`. No proper not-found handling (soft-404 for SEO).
- The scroll-progress state lives in `PostPage`, so **the whole article tree re-renders on every scroll frame**. Move it into a small `<ReadingProgress/>` component.
- `hljs.highlightAuto` runs twice per block (`'pre code, pre'`) and ignores the editor's `language-*` class.
- The editor toolbar allows **H1 in the body**, which gives multiple `<h1>` per page. Limit to H2–H4.
- Category pill shows even for "uncategorized".
- Skeleton widths use `Math.random()` in render, so they jitter.
- **No admin preview of drafts at the real URL.** The editor "Preview" is a simplified layout (no author, meta or category), so it doesn't match the published page.

### Comments
- **No submit loading or disabled state** (double-post risk), empty or whitespace comments aren't blocked on the client, and edit and delete errors only go to `console.error`.
- "(edited)" is never shown even though `is_edited` is returned. Cancelling an edit doesn't reset the text.
- The comment list becomes a nested `max-h-96` scroll box on mobile, which is poor UX on touch.
- No pagination: all comments load at once. The count shows top-level comments only.
- `text-gray-500` body text has no dark-mode variant. The like button has no `aria-label` or `aria-pressed`. Timestamps aren't `<time>` elements.
- "Signed in as" shows `<img src={undefined}>` when the user has no avatar.
- No guidance on rules or moderation, no report/flag button, and links aren't `rel="nofollow ugc"`. Industry standard for comment links is `nofollow ugc`; nh3 adds only `noopener noreferrer`.

### Reader sign-in
- Only email/password and Google are available, which is reasonable for an audience in Kenya. If you want more readers to comment, a **magic link (email OTP)** has the least friction and avoids the forgotten-password dead end (3.8).
- Sign-in requires 6+ characters while registration requires 8. Pick one.

### Admin posts list
- No search box, status tabs (All / Published / Drafts / Scheduled / Archived) or category filter, even though the backend supports `status`. These are standard in WordPress and Ghost.
- No "View" link to the live post, and the title isn't clickable.
- Delete is a permanent hard delete with no undo, even though an **Archived** status exists. Offer Archive as the default and Delete as a second step. The confirm dialog doesn't name the post.
- No unsaved-changes guard (`beforeunload` / router blocker) in the editor. "Back" is `navigate(-1)`.
- `Ctrl+S` is documented in the editor docblock but not implemented.
- Concurrent autosave and manual save on a new post can both `POST`, which **creates duplicate drafts**.
- The status dropdown has no "Archived" option, so an archived post opens with the wrong value shown.

---

## 6. Over-engineering and dead code (OE)

| Item | Where | Note |
|---|---|---|
| Legacy inline post form | `frontend/src/components/Admin/Posts/PostForm/*`, `hooks/usePostForm.js` (~550 lines) | Not imported anywhere. `handleEditPost` in `usePostActions` is also dead. |
| Duplicate `src/` tree | `Ecodeed_Academy/src/` | Stale copy of `frontend/src` (different `CreatePost.jsx`, `PostPage.jsx`, etc.). Confusing; delete it. |
| Unused `IsOwnerOrAdmin` | [backend/posts/permissions.py](backend/posts/permissions.py) | Never applied. |
| X / Facebook auth | `social_auth.py`, `userSlice.jsx` thunks | Not wired in the UI; security liability (2.2). |
| `/posts/stats/`, `includeStats`, `like`, `featured`, `moderate*`, `replies`, `search` relevance | backend | Built but unused by the frontend (see §3–4). |
| Two parallel sort systems | `OrderingFilter (?ordering=)` + manual `sort`/`order` | Keep one. |
| Four copies of "publish due scheduled posts" | `Post.save()`, `promote_due_scheduled_posts()` (runs on **every** list/retrieve), Celery task, management command | Keep the Celery task and the command. Drop the read-path side effect. |
| Field alias duplication | `_id`/`id`, `userId`/`user.id`, `createdAt`/`created_at`, `publishedAt`/`published_at`, `scheduledFor`/`scheduled_for`, `category`/`category_fk`/`category_detail`/`category_id`, `tags`/`tags_detail`/`tag_ids` | Every payload carries both casings. The frontend then checks `a \|\| b \|\| c \|\| d` everywhere. Pick snake_case (or use `djangorestframework-camel-case`) and delete the aliases. |
| `startIndex` → page conversion | `pagination.py` | Only exists for legacy callers. Use `page` everywhere. |
| Unused `AbortController` | `usePostFetch.js` | Created, never passed to fetch. |
| Category polling every 60 s | `Home.jsx` | Server caches for 15 min (4.2). |
| Massive docblocks | Most components | Many describe behaviour that doesn't exist (CommentSection "GET /posts/{id}/comments", OAuth "sends ID token", Comments "only post owner", editor "slug editable", "excerpt field", "Ctrl+S", "/posts/{id}/publish/"). Misleading docs are worse than none; trim them to what's true. |
| Stale URL docs | [posts/urls.py:12-35](backend/posts/urls.py#L12-L35) | Wrong paths (`/posts/{id}/recommended/`, "admin/author" edit). |

---

## 7. Comparison with industry practice

| Area | Industry standard (WordPress / Ghost / Medium / dev.to) | Ecodeed today |
|---|---|---|
| Social login | Verify a provider-signed ID token server-side (aud, iss, exp, email_verified) | Trusts a client-sent email ❌ |
| Public author data | Display name + avatar only | Email, phone, role exposed ❌ |
| Comment permissions | Owner/mod-only edit and delete; status not user-writable | Anyone can edit, delete or approve ❌ |
| Comment moderation | Pending queue, approve/spam/trash, first-time-commenter hold, link limits, `nofollow ugc` | Backend only; default auto-approve ⚠️ |
| Comment threading | 1–2 levels, reply button, collapsed threads | Backend only ⚠️ |
| Editor saving | Debounced autosave of *changes*, revisions, "Saved" indicator, unsaved-changes guard | Stale autosave, throttled, no guard ❌ |
| Publish states | Save never changes visibility; explicit Publish/Unpublish/Schedule | "Save Draft" unpublishes; "Update" publishes ❌ |
| Draft preview | Preview at the real URL with a signed token | Simplified in-editor preview ⚠️ |
| Slug / excerpt | Editable; slug locks at first publish | Frozen at first autosave, not editable ❌ |
| Scheduling | Local-time picker with timezone label | UTC/local mix-up shifts time ❌ |
| SEO / sharing | Server-rendered meta tags, slug-based retrieve, canonical, correct 404s | Client-only meta, no SSR ❌ |
| View counts | De-duplicated beacon, bots excluded | Counted on GET, editor counts as a view ⚠️ |
| List payloads | Lightweight list serializer | Full HTML + likes arrays per card ⚠️ |
| Taxonomy | One category system, inline tag creation | Two category systems, read-only tags ⚠️ |
| Admin list | Search, status tabs, bulk actions, view link, archive/trash | Load-more table only ⚠️ |

---

## 8. Recommended fix order

**Sprint 1: security and data loss (P0)**

> **Status (2026-10-30): done, uncommitted.** All of 2.1–2.9 plus the scheduling timezone (3.9) and scheduled-post redirect (3.10). Also found and fixed: sign-in never stored the refresh token, so every session ended after 60 minutes. Firebase project id comes from `FIREBASE_PROJECT_ID`, falling back to `VITE_FIREBASE_PROJECT_ID`. Deploy frontend and backend together (the old frontend's email-only Google request now gets 401).

1. Verify Firebase ID tokens on Google sign-in; delete the email-only branch. Remove the X and Facebook routes.
2. Lock down `CommentViewSet` and `LessonCommentViewSet` (mixins, `IsOwnerOrAdmin`, read-only `status`). Filter public lists to approved comments.
3. Add `PublicAuthorSerializer`; stop rendering `@username`.
4. Fix autosave (ref-based, dirty check), lift the staff write throttle, and stop "Save Draft" from unpublishing.
5. Make image upload admin-only.

**Sprint 2: broken features (P1)**

> **Status (2026-10-30): done, uncommitted.** 14 acceptance tests pass (scratchpad only); full suite unchanged from the baseline. Changes:
> - **Sanitizer (3.1):** keeps `data-callout-type` and `data-youtube-video`, so callouts and videos survive re-editing. Iframes are limited to YouTube/Vimeo embeds; unknown callout types become `info`. Posts saved before this already lost those attributes and need the blocks re-inserted.
> - **Comments (3.2–3.4):** stored and shown as plain text, exactly as typed (migration `comments/0006` decodes old `&lt;`/`&amp;` entities). One 2000-character limit everywhere. Replies show under their comment with a Reply button. "(edited)", submit state, visible errors, and a Sign in link that returns to the post.
> - **Search (3.5, 3.6):** the dropdown now drives `order`, with "Most relevant" as the default for searches. The tag match is an `EXISTS` subquery, so no duplicate rows. **Found while testing:** the viewset's `OrderingFilter` re-applied `-published_at` after `get_queryset`, so "Oldest first" and relevance never worked for any caller. It's removed.
> - **Author links (3.7):** shown as plain text, and the dead URL is gone from JSON-LD, until an author page exists.
> - **Forgot password (3.8):** `/forgot-password` and `/reset-password` pages; `POST /auth/password/reset/` (same reply whether or not the account exists, 10/hour per IP) and `/confirm/` (Django password validators, link valid 2 h and only once, signs out all sessions). The email goes through Brevo via a Celery task that builds the link itself.
> - **TOC (§5):** article and TOC share one id function over the same sanitized HTML, giving readable anchors.
> - **Bad params (3.15):** `postId`, `userId`, `exclude`, `limit`, `dateFrom`/`dateTo` now return 400. Date filters use the publish date (4.8).
> - **Admin posts (3.14):** the fetch-error alert can be dismissed.
> - Already done by the admin-dashboard audit: dashboard totals (3.11), moderation UI (3.12), stale list after delete (3.13), `getComments` 500s.

6. Fix the nh3 allow-list for callouts and YouTube. Switch comments to plain text.
7. Fix Search sort/order, the duplicate-result query, the TOC IDs, the scheduling timezone, the dashboard stat counts, the delete-then-stale admin list, and the 500s on bad params.
8. Add `/forgot-password` (or magic link) and either an author page or remove the author links.
9. Build the comment moderation UI (status tabs, approve/spam, post title link, author name).

**Sprint 3: consistency and UX (P2/P3)**

> **Status (2026-10-30): done, uncommitted.** 19 more acceptance tests pass (33 across Sprints 2–3, scratchpad only), including a migration test; full suite unchanged from the baseline; nginx routing tested in Docker. Changes:
> - **One category system (4.1, 4.2):** migration `posts/0006` links every post to a category from its old text value (creating categories where none matched), drops the text column and renames `category_fk` to `category`. The API's `category` is the slug, readable and writable. Category and tag counts include published posts only, and those lists are no longer cached for 15 minutes.
> - **Tags (4.3):** admins can create tags from the editor.
> - **Slug and excerpt (4.4):** editable in the editor. The URL follows the title until first publish; the excerpt follows the content until someone writes one. Excerpts no longer show `&amp;` (also fixed in existing posts).
> - **Views (4.5):** the post page loads via `GET /posts/by-slug/<slug>/` (no side effects) and sends one `POST /posts/<id>/view/`, counted once per visitor per 30 minutes; staff, bots and drafts aren't counted.
> - **Found and fixed:** staff could only see unpublished posts with `?showAll=1`, which the editor's save requests didn't send. Draft saves after the first were likely returning 404 (from code reading). Staff now see every status on single-post actions. Separately, the viewset ignored per-action permissions.
> - **Share previews (§5):** nginx sends link-preview bots for `/post/<slug>` to `GET /api/v1/share/post/<slug>/` (og:/twitter: tags); people and search engines get the app. **Also found:** `/feed/`, `/sitemap.xml` and `/robots.txt` were never proxied to Django in production, so feeds and the sitemap returned the SPA. They're proxied now.
> - **Payloads (§5, 4.11):** lists use a light serializer (no article HTML, no like lists) with a server-computed `thumbnail`. Comments expose `likedByMe` instead of liker ids. The post page has a Like button.
> - **Admin posts list (4.6, §5):** status tabs with counts, search, View/Preview link, Archive / Restore, delete confirmation that names the post; newest-edited first. Staff can preview unpublished posts on the real page.
> - **Post page and cards:** hero image before the TOC, separate "not found" and "didn't load" states, a reading-progress bar that no longer re-renders the article, share buttons that use the clean URL (X branding, native share on phones), card dates and categories from the API.
> - **Home (4.9, 4.10):** featured posts shown on page 1. "Trending" is renamed "Popular", since it's all-time views. Category polling and the dev-only fake post removed.
> - **Comments:** load 20 threads at a time with "Show more comments".
> - **Defaults (4.13, 4.15):** API-created posts are drafts; Google sign-in no longer replaces an avatar the user uploaded.
> - **Dead code (§6):** removed the unused admin post form (~550 lines), `posts/permissions.py`, `/posts/stats/`, `includeStats`, the read-throttle class, and the stale root `src/` copy (all recoverable from git).
> - **Not done:**
>   - Tokens are still in `localStorage` (4.16); moving to httpOnly cookies touches every request.
>   - The duplicate camelCase/snake_case API fields remain.
>   - "Popular" is still all-time; true trending needs per-day view counts.
>   - No author pages.
>   - Posts saved before Sprint 2 have already lost their callouts and videos.

10. Move fully to `category_fk` and drop the legacy field. Add tag creation. Make slug and excerpt editable.
11. Retrieve posts by slug, add a view beacon, and serve OG meta from the server.
12. Add a lightweight list serializer, admin status tabs and search, archive instead of delete, and an unsaved-changes guard.
13. Delete the dead code in §6 and trim the docblocks to what's true.
