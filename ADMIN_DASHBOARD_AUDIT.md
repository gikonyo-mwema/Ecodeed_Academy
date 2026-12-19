# Admin Dashboard Audit

**Date:** 2026-10-30
**Scope:** Every item in the admin sidebar, in order: Overview → Profile → Courses → Posts → Users → Comments → Newsletter → Announcement → Services → About Us → Leads. For each one: the CRUD screens, frontend↔backend contract, broken workflows, unnecessary complexity, UI/UX, and how it behaves with thousands of rows and hundreds of concurrent visitors.

**Method**
- I read each tab's component, its hooks, and every backend view, serializer and permission it calls.
- **✅ Verified** means I reproduced the issue in a throwaway `APITestCase` run on SQLite (scratchpad only; nothing was added to the repo). 14 scenarios, all ran.
- **Scale numbers** come from a separate seeded database: 5,021 users, 3,000 enrollments, 40 courses, 1,000 posts, 5,000 comments, 3,000 leads, 2,000 subscribers and 300 campaigns. It was served by gunicorn with the production worker config (`gthread`, 3 workers × 4 threads) on this 2-core machine. §14.1 lists the caveats.
- The Courses and Posts areas already have their own audits ([COURSES_AUDIT.md](COURSES_AUDIT.md), [POSTS_AUDIT.md](POSTS_AUDIT.md)). Here I list only what's new or still open.

**Severity key** (same as the earlier audits)

| Level | Meaning |
|---|---|
| **P0 – Critical** | Security hole, privacy leak, or silent data loss. Fix first. |
| **P1 – High** | A feature is broken or badly misbehaves. |
| **P2 – Medium** | Frontend and backend disagree, wrong numbers, missing standard behaviour. |
| **P3 – Low** | UX/UI polish, accessibility, hygiene. |
| **OE** | Over-engineering, dead code, baggage. |

---

## 1. Executive summary

1. **Anyone can sign up as an admin.** `POST /auth/register/` accepts `user_type: "ADMIN"` (or `"MENTOR"`). The new account then gets the admin dashboard, reads all 3,000 leads (names, phones, emails), creates services, rewrites About Us, and can even delete it. ✅ Verified
2. **Deleting a user silently deletes all their blog posts and comments.** An admin can also delete or demote *themselves* (via the Profile tab or the API), leaving the platform with zero admins. ✅ Verified
3. **Newsletter: three broken workflows.** A cancelled scheduled campaign is still sent. The unsubscribe link in every broadcast is dead ("Missing unsubscribe token"). The "All Students" audience always resolves to 0 people. Export CSV returns 401. ✅ Verified
4. **Services: unpublished drafts are public, and half the form is thrown away.** SEO title/description, "Featured", Project Types and Examples aren't saved. Process steps are saved but never displayed. ✅ Verified
5. **"Admin" means three different things** (`user_type == ADMIN`, `is_staff`, `is_superuser`), and each backend app checks a different one. This is the root cause behind #1 and several of the role bugs.
6. **Scale:** the backend copes with thousands of *rows*. The **Users** tab sends 103 queries per page (N+1) and is the slowest admin screen. The public site saturates at about 95–140 req/s on 2 cores, mostly because list endpoints ship full HTML bodies. With 150 concurrent visitors plus an admin using the dashboard, median latency reaches about 3 s.
7. **Baggage:** 7 admin components (2,154 lines) are never imported. Several files are 60–80% banner comments.

---

## 2. Cross-cutting issues (affect every tab)

### 2.1 P0: Self-registration as ADMIN / MENTOR ✅ Verified
- **Where:** [backend/users/serializers.py:135](backend/users/serializers.py#L135) lists `user_type` as a writable registration field. [serializers.py:169](backend/users/serializers.py#L169) passes it straight to `create_user`.
- **Proof** (registering `evil@x.com` with `user_type: "ADMIN"`):

  | Request | Result |
  |---|---|
  | `POST /auth/register/` | `201`, `isAdmin: true` → frontend shows the admin dashboard |
  | `GET /api/v1/leads/` | **200**: full lead list with phone numbers |
  | `POST /api/v1/services/` | **201**: new public service page |
  | `PATCH /api/v1/aboutus/1/` | **200**: About page defaced |
  | `DELETE /api/v1/aboutus/1/` | **204** |
  | `GET /auth/users/getUsers` | 403 (this one checks `is_staff`) |
  | register with `MENTOR` | `isInstructor: true` → instructor dashboard |

- **Why only some endpoints:** `leads` ([leads/views.py:19](backend/leads/views.py#L19)) and `IsAdminOrReadOnly` ([users/permissions.py:40](backend/users/permissions.py#L40), used by Services and About Us) trust `user.is_admin`, which is derived from `user_type`. Everything else checks `is_staff`.
- **Fix:** Remove `user_type` from `UserRegistrationSerializer.fields`. New accounts are always `READER`. Then see 2.2.
- **Second path (found while fixing):** `PATCH /auth/profile/` used `UserSerializer` with `user_type` writable, so any signed-in reader could set their own role to `ADMIN`. ✅ Verified. Fixed in Sprint A: `user_type` is now read-only there.

### 2.2 P2: "Admin" is defined three ways
| Check | Used by |
|---|---|
| `user_type == 'ADMIN'` (`is_admin`) | Leads, Services, About Us, `IsOwnerOrAdmin` in users |
| `is_staff` (`IsAdminUser`) | Users, Posts, Comments, Newsletter, Announcements, Courses |
| `isAdmin` in the API = `ADMIN or is_staff or is_superuser` | All frontend gating |

Consequences, ✅ verified:
- Demoting a **superuser** through the Users tab sets `is_staff=False` but leaves `is_superuser=True`. The frontend still shows them the admin dashboard, but every admin API returns 403.
- `updateRole` keeps `user_type` and `is_staff` in sync, but the router's own `PATCH /auth/users/{id}/` and Django admin don't.

**Fix:** Pick one source of truth. Suggestion: a single `is_platform_admin` property = `is_staff`. Use one DRF permission class everywhere. Make `isAdmin` in `UserSerializer` return exactly that.

### 2.3 P2: The content area has no role gate
[AdminDashboard.jsx](frontend/src/components/Admin/AdminDashboard.jsx) renders whatever `?tab=` says, so an instructor who types `?tab=users` or `?tab=leads` gets that component. The backend mostly blocks them (except Leads/Services via 2.1), but the UX is a half-rendered page or a misleading "You have no Comments yet!". An unknown `?tab=` renders a blank page.
**Fix:** One `ADMIN_TABS` set checked in `AdminDashboard`. Redirect unknown tabs to `dash`.

### 2.4 P3: Layout and router glitches
- The sidebar wrapper is fixed at `md:w-56` ([AdminDashboard.jsx:142](frontend/src/components/Admin/AdminDashboard.jsx#L142)), so collapsing the sidebar to `w-20` leaves a ~144 px empty gutter.
- [pages/Dashboard.jsx:124](frontend/src/pages/Dashboard.jsx#L124) treats any `tab` that starts with `course-` as a *student* tab. The `course-detail-*` handling in the sidebar is dead (nothing navigates there any more), so remove both.
- The mobile hamburger is `fixed top-4 left-4` and sits over the site header's logo.

---

## 3. Overview (`?tab=dash`)

| # | Sev | Finding |
|---|---|---|
| 3.1 | P2 | **Fetches four full lists to show one count.** It downloads users, posts, comments and services; **comments and services are never displayed.** At scale that's 49 KB of post HTML (full `content`) plus 36 KB of service descriptions per dashboard open. **Fix:** one `GET /api/v1/admin/summary/` returning counts (users, posts by status, pending comments, leads pending, revenue). |
| 3.2 | P2 | **"Total Posts" counts only published posts.** The call omits `showAll=1`, so drafts and scheduled posts are excluded and the label is misleading. |
| 3.3 | P3 | `StatCard` builds `bg-${color}/10` at runtime. Tailwind can't see dynamic class names, so the icon tint never renders. Pass full class strings. |
| 3.4 | P3 | Failures go only to the console. A card shows "0" or "—" with no error state, so a broken endpoint looks like "no data". |
| 3.5 | P3 | No actionable items: pending comments, new leads, campaigns awaiting approval. Those are what an admin opens the dashboard for. |

---

## 4. Profile (`?tab=profile`)

| # | Sev | Finding |
|---|---|---|
| 4.1 | P0 | **An admin can delete their own account** from Profile. The Users tab disables self-actions, but Profile calls the same admin endpoint `DELETE /auth/users/delete/{id}`. ✅ Verified: the only admin deletes themselves → `admins_left = 0`, and their posts go too (see 6.1). |
| 4.2 | P1 | **"Delete account" is broken for instructors.** It calls an admin-only endpoint → **403** ✅ Verified. Add a proper `DELETE /auth/profile/` (self) with re-authentication, and block it for the last admin. |
| 4.3 | P3 | There's no password change anywhere in the dashboard. `password` state exists in [DashProfile.jsx](frontend/src/components/Admin/Users/DashProfile.jsx) but no input or endpoint uses it. |

---

## 5. Courses (`?tab=courses`)

Already audited and fixed in [COURSES_AUDIT.md](COURSES_AUDIT.md). New observations:

| # | Sev | Finding |
|---|---|---|
| 5.1 | P2 | `GET /courses/my-taught-courses/` returns **every** course for admins, unpaginated, with modules (25 KB for 40 courses). The Newsletter tab reuses it just to fill a course `<select>`. Add a slim `?fields=id,title` or a `/courses/options/` endpoint. |
| 5.2 | — | `/courses/stats/` was fast (3 queries, ~38 ms on 3,000 enrollments). The earlier aggregation fix holds up. |
| 5.3 | P2 | Courses-audit item #6 ("admin is defined two ways") is in fact three ways, and exploitable. See 2.1/2.2. |

---

## 6. Posts (`?tab=posts`)

Most issues are covered in [POSTS_AUDIT.md](POSTS_AUDIT.md) (Sprint 1 done; Sprints 2–3 open).

| # | Sev | Finding |
|---|---|---|
| 6.1 | P0 | **Deleting a user deletes their posts.** `Post.user` is `CASCADE`. ✅ Verified: delete the author → `posts_left = 0`, `comments_left = 0`. The confirm modal says only "will permanently delete the user account". **Fix:** `on_delete=SET_NULL` (show "Former author"), or reassign to a chosen admin. Better still, deactivate users (`is_active=False`) instead of hard-deleting. |
| 6.2 | P2 | **A deleted post stays in the list after "Show more".** `onDeleteSuccess` re-fetches only the *current* page and merges it into the old array ([usePostFetch.js:80](frontend/src/components/Admin/Posts/hooks/usePostFetch.js#L80)), so the removed row is never dropped unless you're on page 1. **Fix:** filter the deleted id out of local state. |
| 6.3 | P2 | No search, no status filter (draft/scheduled/archived), no sort in the admin list. That's fine at 20 posts and painful at 1,000. The backend already supports `searchTerm`/`status` filters. |
| 6.4 | P2 | The list returns full `content` HTML for each row (≈5 KB/row in the test, more in real posts) only to pull a thumbnail. Use a list serializer without `content`. |
| 6.5 | OE | `usePostActions(currentUser, null, null, …)`: two parameters are always null. The `AbortController` in `usePostFetch` is created but never passed to `fetch`. `pagination`/`postIdToDelete` are returned and unused. |

---

## 7. Users (`?tab=users`)

| # | Sev | Finding |
|---|---|---|
| 7.1 | P0 | Hard delete cascades (see 6.1). There's no deactivate/ban option, which is the industry-standard default. |
| 7.2 | P1 | **No last-admin or self guard in the backend.** ✅ Verified: `PATCH updateRole/{own id} → READER` = 200, and the API lets an admin demote or delete themselves or the superuser. The UI hides these, but the API is the boundary. |
| 7.3 | P1 | **Superuser demotion leaves a broken account** (2.2). ✅ Verified |
| 7.4 | P2 | **Counts and CSV are wrong past 100 users.** The Admin/Instructor/Student/Reader badges and every CSV export use only the *loaded* rows. With 5,021 users the page shows "total 5021" next to "Readers 97". |
| 7.5 | P2 | **N+1 query.** `hasEnrollments` runs one `EXISTS` per row: **103 queries** for 100 users. ✅ Measured: 212 ms → **98 ms, 3 queries** with an `Exists()` annotation. Under 10 concurrent requests the tab managed only **7 req/s, p50 1.3 s**. |
| 7.6 | P2 | No search, no role filter, no server-side sections. Finding one user among thousands means clicking "Load More" repeatedly. **Fix:** server-side `?search=&role=&page=` with standard pagination. Export CSV from the server (like the newsletter export) so it covers everyone. |
| 7.7 | P2 | "Session expired" button goes to `/login`, which doesn't exist (the route is `/sign-in`) ([DashUsers.jsx:323](frontend/src/components/Admin/Users/DashUsers.jsx#L323)). |
| 7.8 | P3 | There's no role column, so the dropdown offers "Set as Admin" to people who already are admins. The role list (READER/MENTOR/ADMIN) doesn't match the section names (Readers/Students/Instructors/Admins); "Student" isn't a settable role because it's derived from enrollments. |
| 7.9 | P3 | `lastMonthUsers` is actually "this calendar month" and uses naive `datetime.now()`. |
| 7.10 | OE | `UserViewSet` is a full `ModelViewSet` (router `GET/POST/PUT/PATCH/DELETE /users/…`) **plus** the legacy `getUsers`/`deleteUser`/`updateRole` routes. Two ways to do everything, and the router `PATCH` bypasses the `is_staff` sync. Keep one. `stats.adminCount/instructorCount` state is computed and never read. |

---

## 8. Comments (`?tab=comments`)

The missing moderation UI is POSTS_AUDIT §3.12 / Sprint 2 item 9, still open. New findings:

| # | Sev | Finding |
|---|---|---|
| 8.1 | P2 | `getComments?startIndex=abc` → **500** ✅ Verified ([comments/views.py:232](backend/comments/views.py#L232)). `limit` has no upper bound (`limit=1000000` will serialise everything). |
| 8.2 | P3 | Table columns: "UserId" shows ✓/✗ instead of the author, and "PostId" shows a raw number instead of a linked title. |
| 8.3 | P3 | Load-more and delete errors are swallowed (`catch {}`). A failed delete closes the modal and looks successful. |
| 8.4 | P3 | An error or an empty result both show "You have no Comments yet!". |
| 8.5 | P3 | `getComments` was the slowest small endpoint (≈100 ms for 9 rows on 5,000 comments): two global `COUNT`s run on every page. Cache them or fold them into one aggregate. |

---

## 9. Newsletter (`?tab=newsletter`)

| # | Sev | Finding |
|---|---|---|
| 9.1 | P1 | **Cancelling a scheduled campaign does not stop it.** ✅ Verified: schedule → cancel (200) → the queued task still runs, sends, and flips the status back to `sent`. [send_bulk_broadcast](backend/messages_app/tasks.py#L354) never re-reads the campaign status. **Fix:** at task start, `select_for_update` the campaign and return unless it's `scheduled`/`sending`. Store the Celery task id and `revoke()` it on cancel. |
| 9.2 | P1 | **The unsubscribe link in every broadcast is dead.** The footer links to `/unsubscribe` with no token ([views.py:616](backend/messages_app/views.py#L616)); the page shows "Missing unsubscribe token" and the API returns 400 ✅ Verified. Marketing email without a working opt-out is a compliance problem (Kenya Data Protection Act 2019, Google/Yahoo bulk-sender rules). **Fix:** per-recipient tokenised link plus a `List-Unsubscribe` header. Add a `marketing_opt_out` flag on users that the All Users/Students/Mentors audiences respect. |
| 9.3 | P1 | **"All Students" always reaches 0 people.** It filters `user_type='STUDENT'` ([views.py:502](backend/messages_app/views.py#L502)), but registration creates `READER`s and "student" means "has an enrollment" everywhere else. ✅ Verified: one enrolled reader → preview count 0. |
| 9.4 | P1 | **Export CSV returns 401.** `window.open()` sends no `Authorization` header, and login doesn't set the `access` cookie that `JWTCookieAuthentication` looks for. ✅ Verified (`login_sets_access_cookie: False`, export without bearer → 401). **Fix:** fetch with `apiFetch` → blob → download, as the Users/Leads CSV already do. |
| 9.5 | P1 *(not verified: needs Redis)* | **Risk of duplicate sends for campaigns scheduled more than 1 h ahead.** With the Redis broker, ETA tasks are redelivered after `visibility_timeout` (default 3600 s), and no `broker_transport_options` is set. Celery documents this behaviour. Combined with 9.1 (no status check), a campaign scheduled for tomorrow can be sent more than once. **Fix:** don't use long ETAs. Store `scheduled_at`, run a Celery-beat job every minute to pick up due campaigns, and use 9.1's status check as the idempotency guard. |
| 9.6 | P2 | **Scheduled campaigns freeze their recipient list at creation.** The full list is serialised into the task message, so people who unsubscribe before the send time still get the email, and a 50k-user audience becomes a multi-MB Redis message. Resolve the audience inside the task, in chunks (`.iterator()`). |
| 9.7 | P2 | **"Approval required" isn't a second pair of eyes.** The admin who created a 500+ recipient campaign can approve it one click later ✅ Verified, and the approver isn't recorded. Either require a different admin and store `approved_by`, or drop the step (OE). |
| 9.8 | P2 | A retry after a partial failure re-sends the *whole* list (`bulk_create(ignore_conflicts)` protects the log rows, not the sends). Skip recipients already marked `SENT`. |
| 9.9 | P3 | Audience preview builds every recipient dict just to count them: **337 ms for 5,021 users** (≈3–4 s at 50k). Use `.count()` plus a 5-row sample. |
| 9.10 | P3 | Campaign history (`GET /broadcast/`) is unpaginated: 300 campaigns = 60 KB, growing forever. |
| 9.11 | OE | 823-line single component (compose, preview, test-send, history, stats, export). Split it into `ComposeCampaign`, `CampaignHistory` and `SubscriberStats`. |

---

## 10. Announcement (`?tab=announcement`)

| # | Sev | Finding |
|---|---|---|
| 10.1 | P2 | **Expiry is 3 hours late for Kenyan admins.** The `datetime-local` value is sent without a timezone and `TIME_ZONE='UTC'`, so "18:00" is stored as 18:00 UTC = 21:00 EAT ✅ Verified (`2026-11-01T18:00:00Z`). Editing round-trips the UTC value back into a local-time input ([DashAnnouncement.jsx:64](frontend/src/components/Admin/DashAnnouncement.jsx#L64)). Use `new Date(local).toISOString()` as the Newsletter tab already does. |
| 10.2 | P2 | Multiple announcements can be "Active" (all highlighted green), but only the newest one shows. Deactivate the others on save, or label the live one "Showing now". |
| 10.3 | P3 | `link_url` accepts `javascript:` URLs ✅ Verified (201). Only staff can write it, but validate `^/` or `https?://`. |
| 10.4 | P3 | The banner shows only on the homepage, while the admin copy says "display a banner on your site". |
| 10.5 | P3 | `announcements/active` is called on every homepage view and isn't cached. A 60 s cache is free throughput (see §14). |

---

## 11. Services (`?tab=services`)

| # | Sev | Finding |
|---|---|---|
| 11.1 | P1 | **Unpublished services are public.** `get_queryset` filters drafts only when the client passes `?isPublished=true`, and `by_slug` ignores even that ([services/views.py:97-129](backend/services/views.py#L97-L129)). ✅ Verified: anonymous list includes the draft, and `GET /services/slug/secret-draft/` → 200. **Fix:** non-staff always get `is_published=True`. Use `self.get_queryset()` in `by_slug`. |
| 11.2 | P1 | **Half the form is silently discarded.** SEO Title, SEO Description, Featured Service, Project Types and Examples have no backend fields ✅ Verified (dropped from the 201 response). Admins see "Service created successfully". |
| 11.3 | P1 | **Process steps never appear on the public page.** They're saved as `process`, but [ServiceDetail.jsx:186](frontend/src/pages/ServiceDetail.jsx#L186) reads `processSteps`, which the API doesn't return. ✅ Verified |
| 11.4 | P2 | The opposite problem: the backend has `price`, `price_suffix`, `faqs`, `deliverables` and `timeline`, with no form inputs and no public display. **Decide on one field list**, then make model, serializer, form and detail page match it. |
| 11.5 | P2 | `createService`/`updateService` are wrapped in a 3× retry ([useServices.js:170](frontend/src/components/Admin/Services/hooks/useServices.js#L170)). A 400 validation error shows three "Create failed" toasts, and a timeout after commit can create duplicate services. Never auto-retry non-idempotent POSTs. |
| 11.6 | P2 | `DashServices` and `DashServicesTable` each call `useServices()`, giving two independent states. The parent's alert never sees the table's actions; the table renders its own. |
| 11.7 | P3 | Services pagination has no ordering (Django warns `UnorderedObjectListWarning`), so items can repeat or vanish between pages. Add `ordering = ['-created_at']`. |
| 11.8 | P3 | The public list ships `full_description` HTML for every card (36 KB for 30 services). Use a list serializer. |
| 11.9 | OE | `duplicateService` calls an endpoint that doesn't exist (404 ✅) and nothing in the UI calls it. Bulk delete is likewise unused. `serviceSanitizer.js` normalises `socialLinks`, `tags` and `projectTypes`, none of which the backend has. `modals/ServiceFormModal.jsx` is never imported. |

---

## 12. About Us (`?tab=aboutus`)

| # | Sev | Finding |
|---|---|---|
| 12.1 | P2 | It's a singleton served by a full `ModelViewSet`. `POST /aboutus/` creates an ignored second row ✅ Verified, and `DELETE /aboutus/1/` wipes the content (the next GET recreates defaults) ✅ Verified. Use `RetrieveUpdateAPIView` (GET/PUT/PATCH only). |
| 12.2 | P3 | Save errors are flattened to "Failed to save About Us content". A bad image URL returns a useful 400 that the user never sees. |
| 12.3 | P3 | `is_published` is in the model and serializer, but neither the admin form nor the public page uses it. |
| 12.4 | P3 | No unsaved-changes warning on a long, tabbed form. Switching sidebar tabs loses edits. |

---

## 13. Leads (`?tab=leads`)

| # | Sev | Finding |
|---|---|---|
| 13.1 | P0 | Readable by self-registered "admins" (2.1). This is the most sensitive data in the dashboard (phone numbers). |
| 13.2 | P2 | **A new search on page > 1 → 404 "Invalid page"** ✅ Verified. `search`/`statusFilter` changes don't reset `page` to 1. |
| 13.3 | P2 | **Export CSV covers only the current page** (10 rows), not the filtered set. |
| 13.4 | P3 | Each keystroke in search fires two requests (list + stats) with no debounce. Stats don't depend on the page, so fetch them once. |
| 13.5 | P3 | Statuses include `interested`/`not_interested` and the model has `notes`, but the UI can only "mark contacted" or "mark converted". |
| 13.6 | P3 | `course_id`/`course_title` are client-supplied with no FK, so the sales table shows whatever title the form posted. Look the course up server-side. |
| — | ✅ | Good: duplicate submissions are rejected (30 identical posts → 1 row). Stats use one aggregate query. |

---

## 14. Load and scale testing

### 14.1 Setup and caveats
- Seeded data as in the Method section. Gunicorn `gthread` 3 × 4 (as in `start.sh`), SQLite, **2 CPU cores**, load generator on the same machine.
- Absolute throughput is pessimistic (the generator competes for CPU) but relative comparisons hold. Production MySQL adds a network round-trip per query, which makes N+1 endpoints (Users) **worse**, not better.
- Writes weren't load-tested: SQLite's single-writer lock would misrepresent MySQL.

### 14.2 Per-request cost of each tab (5,021 users, etc.)

| Tab | Endpoint | Queries | Median | Payload |
|---|---|---:|---:|---:|
| Overview | getUsers (9 rows) | 12 | 85 ms | 3.6 KB |
| Overview | posts/ | 4 | 22 ms | **48.9 KB** |
| Overview | getComments | 7 | 97 ms | 4.1 KB |
| Overview | services/ | 2 | 10 ms | **36.3 KB** |
| Overview | courses/stats/ | 3 | 38 ms | 7.0 KB |
| Courses | my-taught-courses/ | 2 | 42 ms | 25.4 KB |
| Posts | posts/?showAll=1 (10) | 4 | 24 ms | 54.4 KB |
| **Users** | **getUsers limit=100** | **103** | **198 ms** | 39.1 KB |
| Comments | getComments | 7 | 100 ms | 4.1 KB |
| Newsletter | broadcast/ history | 1 | 66 ms | 59.8 KB (unbounded) |
| Newsletter | **preview (all users)** | 6 | **337 ms** | 0.9 KB |
| Newsletter | export CSV | 1 | 94 ms | 110 KB |
| Leads | leads/?page=1 | 2 | 15 ms | 3.0 KB |
| Leads | leads/stats/ | 1 | 6 ms | 0.1 KB |
| Announcement / About | lists | 1 | 4–5 ms | <1.2 KB |
| Public | announcements/active | 1 | 7 ms | 0.3 KB |

Opening the Overview tab costs **5 requests, 28 queries and ~100 KB** to display five numbers.

### 14.3 Concurrency scenarios

| Scenario | Concurrent | Req/s | p50 | p95 | Errors |
|---|---:|---:|---:|---:|---:|
| Public: banner + services list | 50 | 94 | 272 ms | 1.3 s | 0 |
| Public: same | **200** | 94 | **1.8 s** | 2.8 s | 0 |
| Banner endpoint only | 100 | 138 | 608 ms | 1.2 s | 0 |
| Services list only (36 KB) | 100 | 85 | 1.0 s | 1.6 s | 0 |
| Admins opening Overview | 10 | 25 | 335 ms | 872 ms | 0 |
| Admins on Users tab (limit 100) | 10 | **7** | **1.3 s** | 2.1 s | 0 |
| Admins on Leads tab | 10 | 82 | 115 ms | 210 ms | 0 |
| Admins on Posts tab | 10 | 47 | 192 ms | 408 ms | 0 |
| **Mixed: 150 visitors + admins using Overview/Users** | 150 | 45 | **3.1 s** | **5.7 s** | 0 |

### 14.4 What this means
- **Nothing failed.** There were zero errors in every scenario; the system degrades by queueing, not crashing.
- **Hundreds of admins isn't the real risk** (you'll have a handful). The risk is **admin screens and public traffic sharing the same 12 worker threads.** One admin on the Users tab holds a thread ~10× longer than a visitor request. In the mixed run, visitor median latency went from ~0.3 s to ~3 s.
- **Throughput ceiling on this hardware** is roughly 95–140 req/s, set by Django/DRF overhead and payload serialisation, not the database. Each homepage view triggers several API calls, so this is on the order of **30–50 page views/s** before latency climbs.
- **Cheapest wins, in order:**
  1. Cache `announcements/active` and the public services list (60–300 s). They change rarely and are hit on every page.
  2. Slim list serializers, without `content` and `full_description`. That cuts serialisation CPU and payload by about 10×.
  3. Fix the Users N+1 (measured: 103 → 3 queries, 212 → 98 ms).
  4. A single `/admin/summary/` endpoint for Overview.
  5. Count-only audience preview, and audience resolution inside the Celery task.
  6. Paginate campaign history and the course options list.
- Scale gunicorn workers to cores (`2 × cores + 1`) when you move to a bigger box. Today's 3 × 4 on 2 cores is reasonable.

---

## 15. Over-engineering and baggage

| Item | Lines | Recommendation |
|---|---:|---|
| Never-imported admin components: `DashTables`, `DashMetrics`, `Courses/DashEnrollments`, `LiveSessions/DashLiveSessions`, `Resources/DashResources`, `Assignments/DashAssignments`, `Services/modals/ServiceFormModal` | **2,154** | Delete (git keeps history). |
| Banner docblocks: `pages/Dashboard.jsx` is 116 of 148 lines comment, `AdminDashboard.jsx` 102 of 171, `DashSidebar.jsx` 113 of 356 | — | Many describe menus and endpoints that no longer exist (e.g. "Teaching → All Courses", `/auth/social/facebook/`). Cut them to 2–3 lines; stale docs mislead. |
| Duplicate snake_case + camelCase fields in every serializer (`UserSerializer` has 18 fields, 7 of them aliases; Announcement and Services likewise) | — | Pick camelCase at the API boundary (`djangorestframework-camel-case`) or snake_case everywhere. Frontend code is full of `a.foo ?? a.fooBar ?? a.foo_bar`. |
| `UserViewSet` router CRUD and legacy action routes | — | One set of routes (see 7.10). |
| `useServices` retry wrapper, `duplicateService`, bulk delete; `serviceSanitizer` fields that don't exist | ~150 | Delete. |
| `usePostActions` null params; unused AbortController | small | Delete. |
| Campaign "approval" step without a second approver | — | Make it real or remove it (9.7). |
| `Announcement` "only latest active is shown" alongside multiple active flags | — | Enforce single active (10.2). |
| `AboutUs` as a `ModelViewSet` | — | `RetrieveUpdateAPIView` (12.1). |
| Instructor-only `?tab=instructors` route exists but no menu item links to it | — | Remove or link it. |

---

## 16. Fix order

**Sprint A: security and data loss (about 1 day)**

> **Status (2026-10-30): done, uncommitted.** All four items are implemented. 14 acceptance tests pass (scratchpad only). Changes:
> - Sign-up always creates `READER`. `user_type` is read-only on `/auth/profile/` too. `python manage.py audit_roles [--demote-unverified-admins]` lists ADMIN labels without staff and all instructors for review. `set_user_admin` now always sets `is_staff`.
> - Admin = `is_staff`, everywhere (`CustomUser.is_admin`, `IsAdminOrReadOnly`, Leads, `isAdmin` in the API).
> - `UserViewSet` is read-only. Writes go only through `updateRole`, `delete` and the new `setActive` (deactivate/reactivate), all of which refuse your own account and superusers. Google sign-in refuses deactivated accounts.
> - `Post.user`, `Comment.user` and `LessonComment.user` are now `SET_NULL` (migrations `posts/0005`, `comments/0005`). Feeds and the post page handle a missing author, and the RSS author no longer falls back to the email address.
> - Services: non-staff only ever get published services (list, id and slug lookups).
> - Frontend: Users tab has Deactivate/Reactivate and a "Deactivated" badge, shows "You"/"Site owner" instead of actions, has an accurate delete warning, and the `/login` link now points to `/sign-in` (7.7). Profile hides "Delete account" for admins.
> - Still open from this area: instructor self-delete (4.2, Sprint B).
1. Remove `user_type` from registration (2.1). Audit existing users for unexpected `ADMIN`/`MENTOR` rows: `User.objects.filter(user_type__in=['ADMIN','MENTOR'], is_staff=False)`.
2. One admin definition plus one permission class (2.2).
3. Posts/comments `SET_NULL` on user delete. Add a deactivate action, and last-admin and self guards on delete and role change (6.1, 7.1–7.3, 4.1).
4. Services: hide drafts from the public (11.1).

**Sprint B: broken workflows (2–3 days)**

> **Status (2026-10-30): done, uncommitted.** 17 acceptance tests pass (scratchpad only). Changes:
> - **Newsletter (9.1–9.6, 9.8):**
>   - Scheduled campaigns stay in the database, and a new beat job (`dispatch_due_campaigns`, every minute) queues them when due. No more long Celery ETAs, so Cancel simply works and the Redis redelivery risk is gone.
>   - `send_bulk_broadcast(campaign_id)` re-checks status, holds a cache lock against concurrent runs, resolves the audience at send time, and skips anyone already sent to (safe retries). Old queued messages are still accepted.
>   - Every recipient gets a personal signed unsubscribe link (Brevo message versions). Any unsubscribe adds the address to a new `MarketingOptOut` table that every audience excludes, and re-confirming a newsletter subscription clears it. Audiences are de-duplicated.
>   - "All Students" means users with an enrollment. Export CSV downloads through `apiFetch`.
> - **Services (11.2–11.5, 11.7):** new `meta_title`, `meta_description`, `is_featured`, `project_types` and `examples` fields (migration `services/0007`). The API adds `processSteps` and the other camelCase names the frontend reads. Featured services list first (this ordering also fixes unstable pagination). The public page uses the SEO fields and shows project types. Create/update are no longer auto-retried; the unused duplicate and bulk-delete helpers were removed.
> - **Profile (4.2):** `DELETE /auth/profile/` deletes your own account (refused for admins). The Profile tab uses it.
> - **Leads (13.2–13.3):** a new search or filter resets to page 1. Export comes from the new `GET /leads/export/`, covering every row that matches, with protection against spreadsheet formulas.
> - **Posts (6.2):** a deleted post is removed from every loaded page.
> - **Announcement (10.1):** expiry is converted between local time and UTC.
> - Not done here: a `List-Unsubscribe` header (it needs checking whether Brevo fills `params` in headers) and the second-approver rule (9.7).
5. Newsletter: status check in the task plus revoke on cancel; beat-based scheduling instead of long ETAs; tokenised unsubscribe plus `List-Unsubscribe`; fix the All Students audience; export via `apiFetch` (9.1–9.5).
6. Services: align model, form and detail fields; fix `processSteps`; remove the POST retry (11.2–11.5).
7. Profile self-delete endpoint (4.2). Fix the Users `/login` link (7.7).
8. Leads: reset page on filter change; server-side CSV (13.2–13.3).
9. Posts: remove the deleted row locally (6.2). Announcement timezone (10.1).

**Sprint C: scale and UX (2–3 days)**

> **Status (2026-10-30): done, uncommitted.** 14 acceptance tests pass (45 across all sprints, scratchpad only). Changes:
> - **Users (7.4–7.6):** `getUsers` takes `search` and `role` (admins/instructors/students/readers) and returns `roleCounts` across all users. It runs 4 queries regardless of page size (was 103). New `exportUsers` exports every matching user. The tab is now one server-driven table with role chips, debounced search, a Role column, 25 per page, and no role-change options a user already has.
> - **Overview (3.1–3.5):** new `GET /auth/admin/summary/` (users, posts by status, and pending comments, new leads and campaigns awaiting approval). The tab makes 2 requests instead of 5, shows errors, labels "Published Posts" correctly, and has a "Needs attention" row linking to each tab. Tile colors fixed.
> - **Payloads and caching:** visitors get a slim services list (1.9 KB instead of 36 KB); admins keep full rows because the edit form reads them. The active banner is cached up to 60 s, never past its expiry, and cleared on any admin change.
> - **Comments (8.1–8.5 + POSTS_AUDIT #9):** moderation tab with status tabs and counts, author and linked post title, per-row and bulk approve/spam/reject, delete, and visible errors. Bad `startIndex`/`status` now return 400 (was 500), `limit` is capped at 100, and the counts come from one aggregate.
> - **Baggage (§15):**
>   - Deleted 6 unused components.
>   - `AdminDashboard` now has a role-gated tab table: typed URLs can't open another role's tab, and unknown tabs fall back to Overview. The collapsed-sidebar gutter is fixed.
>   - Trimmed stale banners in `Dashboard.jsx`/`AdminDashboard.jsx`/`DashSidebar.jsx`, and removed the dead `course-detail` sidebar code.
>   - Removed dead parameters from the post hooks and sanitizer branches for fields that don't exist. `DashInstructors` now uses the role filter (it used to see only the first 100 users).
> - **Correction to 2.4:** the `course-` prefix in `Dashboard.jsx` is the student dashboard's own tab convention and is correct; only the admin `course-detail` code was dead.
> - **Not done:**
>   - `Courses/DashEnrollments.jsx` is unused but has uncommitted edits from the Courses audit, so it was left for you to decide.
>   - Posts list payloads still include `content`: cards fall back to the first image inside the post body, so trimming it needs a server-side thumbnail first.
>   - The duplicate snake_case/camelCase API fields remain: changing them touches every screen.
>   - `?tab=instructors` still has no sidebar link.

**Re-measured after Sprint C** (same 5,021-user seed and 2-core machine; the load-test files were re-created):

| | Before | After |
|---|---:|---:|
| Users tab request | 103 queries, 198 ms | 4 queries, 33 ms (25/page) |
| Overview open | 5 requests, ~100 KB | 2 requests, 7 KB |
| Public services list | 36 KB | 1.9 KB |
| Banner endpoint | 1 query | 0 queries (cached) |
| Mixed: 150 visitors + admins | 45 req/s, p50 3.1 s, p95 5.7 s | 98 req/s, p50 1.4 s, p95 2.5 s |
| Admins on Users tab (10 concurrent) | 7 req/s, p50 1.3 s | 33 req/s, p50 0.29 s |
| Public only, 200 concurrent | 94 req/s, p50 1.8 s | 103 req/s, p50 1.7 s |

Public-only throughput barely moved: on 2 cores it's capped by per-request Django/DRF overhead. The next lever there is more cores or workers, or caching whole public responses at a CDN or reverse proxy.
10. Users: server-side search, role filter, pagination, CSV, and the `Exists` annotation (7.4–7.6).
11. `/admin/summary/` for Overview, with actionable counts (3.1–3.5).
12. Cache public banner and services. Slim list serializers (§14.4).
13. Comment moderation UI (POSTS_AUDIT Sprint 2 #9) plus 8.1–8.4.
14. Delete the baggage in §15.

---

## Appendix: verification scenarios run

| # | Scenario | Result |
|---|---|---|
| 1 | Register with `user_type=ADMIN`, then read leads, write services and About Us | 201 / 200 / 201 / 200 / DELETE 204 |
| 2 | Admin demotes a superuser, then the superuser calls getUsers | 200, then 403 |
| 2b | Admin demotes self | 200 |
| 3 | Delete a post author | posts 1 → 0, comments 1 → 0 |
| 3b | Only admin deletes self | 200, 0 admins left |
| 4 | Instructor deletes own account from Profile | 403 |
| 5 | getUsers query count, 63 users | 66 queries |
| 6 | `getComments?startIndex=abc` | 500 |
| 7 | Anonymous user lists services / fetches a draft by slug | draft included / 200 |
| 7b | Create service with SEO/featured/examples/projectTypes | all 5 dropped; no `processSteps` |
| 8 | POST to the About Us singleton | 201, 2 rows |
| 9 | Schedule → cancel → task runs | email sent; status `sent` |
| 10 | 501-recipient campaign approved by its author | 200; footer has no token; unsubscribe → 400 |
| 11 | "All Students" with one enrolled reader | count 0 |
| 12 | Login sets cookie / export without bearer | no cookie / 401 |
| 13 | Announcement `18:00` naive / `javascript:` link | stored `18:00Z` / 201 |
| 14 | 30 identical lead POSTs / page 3 + new search | 1 row / 404 |
