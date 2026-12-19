# Courses Audit — Ecodeed Academy

**Date:** 30 Oct 2026 · **Branch:** `develop` (uncommitted working-tree changes)
**Scope:** The full course journey for students, instructors and admins: catalogue → course page → payment → student dashboard → lessons → progress, then the admin/instructor dashboards, database, performance at about 200 concurrent learners, and Redis/Celery.

Every issue below is marked **Fixed** or **Open**. Open items need a decision or are too large to change safely in this pass.

---

## 1. Summary

| Severity | Found | Fixed | Open |
|---|---|---|---|
| Critical: lost revenue / paid content exposed | 8 | 8 | 0 |
| High: data loss, admin vs instructor conflicts | 12 | 12 | 0 |
| Dashboard metrics wrong | 9 | 9 | 0 |
| Student UX | 5 | 5 | 0 |
| Performance / scale | 11 | 10 | 1 |
| Over-engineering / dead code | 9 | 1 | 8 |
| Policy decisions & larger work | 10 | 0 | 10 |

**Verification**
- 27 new automated tests cover the paywall, enrollment, week locks, progress, instructor boundaries, curriculum edits, stats, Paystack verify and the webhook (`backend/courses/tests.py`, `backend/payments/tests.py`). All pass.
- The full backend suite now runs. Before, it could not migrate on SQLite at all. 43 failures remain in `users`/`messages_app`; they are **identical on the untouched code**, so they are pre-existing stale tests and not caused by this work.
- The frontend production build passes. Lint on the changed files adds no new findings compared with the originals.
- Query counts and payload sizes were measured before and after (section 6).

---

## 2. Critical: revenue and paywall (all fixed)

**C1. All paid course content was public.**
`GET /api/v1/courses/`, `/courses/{slug}/` and `/courses/by-category/` returned every lesson's `video_url` and full HTML body, every Zoom link and recording, and every resource file URL, with no login required. The course page and the site footer (loaded on *every* page view) both called these endpoints.
*Fix:* Catalogue and detail responses now carry only the outline (titles, durations, lesson type) for visitors and students. Video and lesson body are included only for lessons marked "free preview". Full content goes only to the course's instructor and admins (`CourseSerializer._can_view_protected`). Students get content through `/content/` and `/weeks/`, which check enrollment.

**C2. Anonymous users could list every lesson, live session, resource and assignment.**
`/api/v1/lessons/` (and the other three) filtered by instructor only *when the user was logged in*, so anonymous requests got everything.
*Fix:* These are now instructor/admin CRUD endpoints only. Anonymous users and students get an empty list.

**C3. Payments never checked the amount.**
Paystack inline checkout lets the browser set the amount and course ID. Paying KES 1 against a KES 5,000 course enrolled the student.
*Fix:* `payments/fulfilment.py` rejects charges below the course price or in another currency. The rejected payment is saved as `failed` with a note, so admins can refund it.

**C4. One payment reference could enroll unlimited accounts.**
`verify` looked up an existing payment by reference and enrolled whoever was logged in.
*Fix:* A reference is bound to the account it was paid for (`metadata.userId`). Replays by other accounts get 403/409.

**C5. The Paystack webhook never worked.**
It required `PAYSTACK_WEBHOOK_SECRET`, which is not set (Paystack signs webhooks with the normal secret key), so every event got a 503. Even when accepted, it stored `user=None` and could not enroll anyone. A student who paid and then closed the tab before the browser's verify call finished **paid and never got access**.
*Fix:* The webhook verifies with `PAYSTACK_SECRET_KEY` (or the dedicated secret if you set one), finds the student from `metadata.userId` or their email, and enrolls them through the same checks as verify.

**C6. Students could move an enrollment from a free course onto a paid one.**
`PATCH /enrollments/{id}/ {"course": <paid id>}` worked; `course` and `status` were writable. Students could also delete enrollments.
*Fix:* Enrollments can no longer be edited through the API. Only admins can revoke.

**C7. `/content/` ignored weekly locks.**
The weeks view hid locked weeks, but `/content/` (used by the dashboard overview and `/learn/:slug`) returned everything.
*Fix:* `/content/` removes paid material from locked weeks and flags each module `is_unlocked`. `complete-lesson` also refuses lessons in locked weeks.

**C8. Saving a course always set it LIVE.**
`EditCourse` sent `status: 'LIVE'` on every save, so editing a draft published it and editing an archived course re-opened it for sale. `CreateCourse` published new courses immediately.
*Fix:* Saving content no longer changes status. New courses start as **Draft** and are published from the Courses list status dropdown.

---

## 3. High: data integrity and admin vs instructor conflicts (all fixed)

| # | Issue | Fix |
|---|---|---|
| H1 | Public `/courses` page listed **DRAFT and ARCHIVED** courses (`by-category` skipped the visibility filter) | Same visibility rules as `list`; optional `?category=` filter now works |
| H2 | Draft course pages were reachable by slug | Drafts are hidden except from staff, the instructor, and students already enrolled (un-publishing never locks out payers) |
| H3 | Admin and instructor editing the same course, or an old autosaved draft: the last save silently deleted the other person's lessons | Edits send `expected_updated_at`; a stale save gets **409** "changed by someone else, reload" |
| H4 | Moving a lesson to another module, or deleting a module, deleted and recreated lessons, **wiping every student's completion** for them | Lessons are matched across the whole course and re-parented; modules are deleted only after their lessons have moved |
| H5 | Any instructor could add lessons, sessions or resources to **another instructor's course** (create skipped the ownership check) | Ownership is checked on create and update |
| H6 | Instructors could mark lessons complete *for* students, and revoke paid enrollments | Students record only their own progress; revoking is admin-only, and the Revoke button is hidden from instructors |
| H7 | Deleting a course with students cascaded away their enrollments and progress | Blocked with "archive instead" |
| H8 | Course completion was never recorded, and a `completed` enrollment would have lost access | Enrollment auto-completes at 100%; completed students keep access for review |
| H9 | Free/paid disagreement: frontend treated price 0 as free, backend required `is_free`, so students got "restricted" errors | One rule, `Course.requires_payment` (free flag **or** price 0) |
| H10 | Students could enroll in Draft or Archived courses | Only LIVE courses accept new enrollments |
| H11 | A student who paid again after being revoked stayed revoked (paid, no access) | `grant_enrollment` reactivates dropped enrollments |
| H12 | A double click on Enroll raised a 500 (unique constraint) | Idempotent enrollment, safe under the verify/webhook race |

All enrollment paths (free, verify, webhook, admin manual-enroll) now go through `courses/access.py:grant_enrollment`, and all lock checks through `compute_week_unlocks`, so the rules can't drift apart again.

---

## 4. Admin and instructor dashboards: wrong numbers (all fixed)

| Screen | What was wrong | Now |
|---|---|---|
| Admin overview, Total Revenue | Summed only the **first 10 payments** | Server-side sum of all successful payments |
| Instructor "My Earnings" | Called `/api/v1/payments/` (the router index, not a list), so revenue was **always KES 0** | `GET /api/v1/courses/stats/` |
| Instructor overview | Revenue = list price × enrollments on **page 1 only** (counted free and manual enrollments as revenue) | Stats endpoint |
| Courses list "Load more" | Sent `startIndex` (ignored by the API), so it **duplicated page 1**; courses after the 10th were unreachable | Full list, no broken pagination |
| Instructors, Enrollments, Newsletter audience pickers | Read `/courses/` page 1, so **only 10 courses** showed | Full course list |
| Footer course count | Capped at 10 | Uses the API total |
| Course roster `progress_percentage` | Read an unused JSON field, so it was **always 0%** | Computed from lesson completions |
| Delete-course errors | Shown only in the browser console | Shown in the UI |
| Admin overview data loading | Downloaded the full course, payment and enrollment lists just to show counts | One `stats` call |

**New endpoint:** `GET /api/v1/courses/stats/`. Admins see all courses; instructors see their own; students get 403. It returns totals (courses, live, enrollments, completions, unique students, revenue), a per-course breakdown, and the 5 most recent enrollments.

---

## 5. Student experience (all fixed)

- **Failed enrollment replaced the whole course page** with "Course Unavailable". Errors now show as a dismissible alert.
- **"Mark as complete" pretended to succeed when the save failed.** The tick disappeared on reload and the next week never unlocked. The error is now shown and the tick is not set.
- **Course weeks were fetched twice** every time a student opened a course. Now fetched once.
- **"Self-paced" was hard-coded** on the course page, even for weekly courses. Now shows the real pacing.
- **When payment confirmation failed after a successful charge**, students got a generic error. They now see their payment reference and are told access will follow (via the webhook) or to contact support with that reference.

---

## 6. Performance: running 200 students at once

### Measured (15 courses, 60 enrollments, 20 lessons per course)

| Endpoint | Before | After |
|---|---|---|
| Public catalogue (`/courses/by-category/`) | 6 queries, **658 KB** | 1 query, **6 KB** |
| Student dashboard (`/enrollments/my-courses/`) | 22 queries, **662 KB** | 3 queries, **10 KB** |
| Admin enrollments (`?page_size=500`) | 68 queries, **2.6 MB** | 4 queries, **41 KB** |
| Initial JS for every visitor | ~2.15 MB | ~0.80 MB (dashboards and editors load on demand) |

Before the fix, query counts grew with every enrollment (an N+1 pattern), and enrollment progress counts used `COUNT` over JOINs (enrollments × lessons × completions rows). Both now use correlated subqueries, so cost stays flat as data grows.

### Bottlenecks fixed

| Bottleneck | Fix |
|---|---|
| Every catalogue, course page, footer and dashboard response carried the full curriculum of every course | Lightweight `CourseListSerializer`; full curriculum only where needed |
| Gunicorn: 3 sync workers = 3 requests at a time | `gthread` 3 × 4 threads = 12 concurrent (env `GUNICORN_WORKERS`, `GUNICORN_THREADS`) |
| Paystack verify had **no timeout**, so a slow Paystack held a worker for up to 120 s | 15 s timeout, with a clean 502 message to the student |
| A new MySQL connection for every request | `CONN_MAX_AGE=60` with health checks (12 + 4 connections, well under `max_connections=50`) |
| Rate limits stored per process (LocMem), so limits were ×3 and inconsistent | Shared Redis cache (`REDIS_CACHE_URL`, Redis DB 2) |
| Course announcement emails sent **inside the web request** (a cohort of 200 blocked a worker for minutes) | Queued to Celery; the API answers 202 immediately |
| Celery `--pool=solo` ignored `--concurrency=2`, so one long broadcast blocked every other email | `--pool=threads --concurrency=4` |
| No index on `Course.status` (filtered on every catalogue request) | Index added (migration `courses/0018`) |
| Admin/editor code shipped to every visitor | Route-level code splitting |

### Capacity estimate (not load-tested)
200 concurrent learners clicking every 10–20 s works out to about 10–20 requests/s. With the hot endpoints at 1–4 queries and a few KB each, and 12 request threads, the single 2 GB server should have plenty of headroom. Lesson video is streamed by Vimeo/YouTube, not this server. **Open:** run a k6 or Locust test against staging before a big cohort launch to confirm.

---

## 7. Redis and Celery: are they needed?

**Student/course flow:** they are **not used and not needed**. Browsing, enrolling, paying, watching and progress are all quick, synchronous database operations, and they should stay that way.

**Where they earn their place:** bulk newsletters and broadcasts, course announcements (now), contact-form emails, Brevo sync, scheduled blog posts (beat), and now the shared rate-limit cache. Redis costs about 30 MB inside the backend container. **Keep them.**

Problems found:
- Fixed: the `solo` pool silently ran 1 task at a time.
- Fixed: the course-notification task existed but was never used.
- Fixed: `CELERYD_PREFETCH_MULTIPLIER` is the old setting name and was ignored; renamed to `CELERY_WORKER_PREFETCH_MULTIPLIER`.
- **Open:** Redis runs with persistence off, so campaigns scheduled for later (ETA tasks) are **lost if the container restarts** before they send. Either enable Redis AOF on a volume, or store `scheduled_at` in the database and have beat pick up due campaigns.
- **Open:** beat is embedded in the worker (`-B`). If you ever run two backend containers you get two beats and duplicate sends. Split out beat when you scale.
- **Open (minor):** `flower` is in requirements but unused, and task results are stored in Redis but never read (`ignore_result=True` would do).

---

## 8. Unnecessary features and over-engineering (recommendations, not changed)

1. **Two learning players.** `/learn/:slug` (`LearningPlayer`, 788 lines) and the dashboard's Weeks → Lesson view do the same job. Only the admin "Preview" button links to `/learn`. Consolidate on the dashboard view and reuse it for preview.
2. **`/my-courses` (`UserCourses`)** duplicates the dashboard's My Courses and isn't linked anywhere. Remove it.
3. **Root `src/` folder** is a stale copy of an older frontend (`frontend/src` is the live app). Delete it.
4. **`Enrollment.progress` JSON field** is legacy. Progress comes from `LessonCompletion`. The buggy `mark_lesson_complete` was removed (*fixed*); drop the field in a later migration.
5. **READER vs STUDENT roles.** Access is decided by enrollment, not role, and the frontend already computes `hasEnrollments`. The STUDENT role adds nothing; consider removing it.
6. **Admin is defined two ways.** The frontend treats `user_type == ADMIN` **or** `is_staff` as admin; the backend checks only `is_staff`. `updateRole` keeps them in sync, but users edited in Django admin or by shell can drift. Derive one from the other.
7. **Overlapping fields.** `Course.resources`, `format` and `level` are JSON lists alongside the real `Resource` model, which confuses editors.
8. **Banner docstrings** (100+ lines per file) describe endpoints that no longer match the code, which makes review harder and misleads.
9. **"Weekly" pacing** unlocks the next week as soon as the previous week is finished, so diligent students experience it as self-paced. Confirm that's intended.

---

## 9. Open decisions and larger work

| # | Item | Why it matters |
|---|---|---|
| D1 | **Instructors can publish, set prices and mark courses "Popular"** with no admin review | Brand and pricing control. A "Pending review" status could be added |
| D2 | Admins can't assign an instructor when creating a course (the admin becomes the instructor) | Courses built for instructors show the wrong owner and earnings |
| D3 | JWT refresh token is stored in `localStorage` | Any XSS turns into account takeover. Move it to an httpOnly cookie |
| D4 | No platform enrollment confirmation or receipt email | Support load. Easy to add as a Celery task in `grant_enrollment` |
| D5 | No refund flow; revoke deletes the enrollment (the payment record is kept) | Make revoke a soft status change with a reason, linked to the refund |
| D6 | Admin enrollment and user pickers download up to 500/1,000 rows into the browser | Fine now; needs server-side search and pagination as numbers grow |
| D7 | `has_certificate` is advertised, but no certificate is generated | Promise not delivered |
| D8 | Assignment submissions exist in the database, but the student submission and grading flow was not covered by this audit | Review separately |
| D9 | 43 stale failing tests in `users` / `messages_app` | Tests that don't run don't protect anything |
| D10 | The Paystack dashboard webhook URL must point to `https://<your-domain>/api/v1/payments/webhook` | Without it, C5's safety net does nothing |

---

## 10. Deploying these changes

1. Rebuild **both** images (backend: `start.sh`, settings, code; frontend: code).
2. Migrations run automatically on start: `courses/0018` adds the status index. The edit to `services/0004` only skips MySQL-only SQL on SQLite; it changes nothing on production.
3. `docker-compose*.yml` now set `REDIS_CACHE_URL=redis://localhost:6379/2`.
4. Set the Paystack webhook URL (D10). `PAYSTACK_WEBHOOK_SECRET` is no longer required.
5. **Tell admins and instructors about these behaviour changes:**
   - New courses are saved as **Draft**; publish them from the Courses list.
   - "Save Changes" no longer changes a course's status.
   - A course with enrolled students can't be deleted; archive it.
   - Only admins can revoke a student's enrollment.
   - If two people edit the same course, the second save is rejected with "reload" rather than overwriting.
   - Course announcements now send in the background ("queued for N students").

### Files changed
Backend: `courses/{access.py (new), models.py, serializers.py, views.py, tests.py, migrations/0018}`, `payments/{fulfilment.py (new), views.py, tests.py (new)}`, `messages_app/{views.py, tasks.py}`, `config/settings.py`, `start.sh`, `services/migrations/0004`, `docker-compose.yml`, `docker-compose.prod.yml`.
Frontend: `App.jsx`, `pages/{CourseDetails, Courses}.jsx`, `components/{Footer, Modal/PaymentModal, Student/WeekLessonView, Student/CourseWeeksView}.jsx`, `components/Admin/{DashboardComponent, DashNewsletter}.jsx`, `components/Admin/Courses/{CourseDetailView, CreateCourse, DashCourses, DashEnrollments, DashInstructors, EditCourse, MyEarnings}.jsx`.
