/**
 * Dashboard Overview Component
 * 
 * Role-aware statistics and KPI dashboard that displays different metrics based on user role.
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * RENDERING LOGIC
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * This component checks the currentUser's role and renders the appropriate view:
 * 
 * ADMIN USERS → AdminOverview():
 * - Platform-wide statistics and KPIs
 * - Total users, courses, enrollments, posts, and revenue
 * - Data fetched from multiple endpoints
 * - Provides 5 key metric cards
 * 
 * INSTRUCTOR USERS → InstructorOverview():
 * - Personal teaching statistics
 * - My courses, students, enrollments, revenue
 * - Quick course list with enrollment counts
 * - Recent enrollments timeline
 * - Personalized view of their teaching activity
 * 
 * OTHER USERS → Error message
 * - Permission denied message
 * - Prevents unauthorized access to dashboard
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * COMPONENT STRUCTURE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * StatCard (Sub-component):
 * - Reusable KPI display card with icon, label, value
 * - Supports loading state with spinner
 * - Customizable icon and color scheme
 * - Responsive grid layout
 * 
 * AdminOverview (Sub-component):
 * - Fetches data from 7 different API endpoints in parallel
 * - Displays 5 main KPI cards
 * - Handles data normalization from various response formats
 * - Error handling and loading states
 * 
 * InstructorOverview (Sub-component):
 * - Fetches instructor's courses and enrollments
 * - Calculates derived metrics (unique students, total revenue)
 * - Displays course cards with quick stats
 * - Shows recent enrollments timeline
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * DATA FLOW & API CALLS
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * ADMIN ENDPOINTS:
 * - GET /api/v1/auth/users/getUsers         → Total user count
 * - GET /api/v1/posts/                       → Total posts
 * - GET /api/v1/comments/getComments        → Total comments (not displayed)
 * - GET /api/v1/services/                    → Services data (not displayed)
 * - GET /api/v1/courses/                     → Total courses
 * - GET /api/v1/payments/history/            → Revenue calculations
 * - GET /api/v1/enrollments/                 → Total enrollments
 * 
 * INSTRUCTOR ENDPOINTS:
 * - GET /api/v1/courses/my-taught-courses/  → Courses taught by instructor
 * - GET /api/v1/enrollments/                 → All enrollments (filtered by course ID)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 * // Renders appropriate dashboard overview based on user role
 * <DashboardComponent />
 */

import { useEffect, useState, useCallback } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { apiFetch } from "../../utils/api";
import { Spinner } from "flowbite-react";
import {
  HiAcademicCap, HiOutlineUserGroup, HiCurrencyDollar,
  HiDocumentText, HiShoppingBag,
  HiRefresh,
} from "react-icons/hi";

/**
 * StatCard - one KPI tile.
 * Colors are fixed class names: Tailwind can't see class names built at runtime.
 */
const StatCard = ({ icon: Icon, label, value, loading, hint }) => (
  <div className="flex items-center gap-4 p-5 bg-white dark:bg-gray-800 rounded-xl shadow">
    <div className="p-3 rounded-lg bg-brand-green/10">
      <Icon className="w-7 h-7 text-brand-green" />
    </div>
    <div>
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
      {loading ? (
        <Spinner size="sm" />
      ) : (
        <p className="text-2xl font-bold text-gray-900 dark:text-white">{value ?? "—"}</p>
      )}
      {hint && !loading && <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  </div>
);

/**
 * AttentionItem - a count of things waiting for an admin, linking to the tab
 * where they're handled. Zero counts are shown muted.
 */
const AttentionItem = ({ count, label, tab }) => (
  <Link
    to={`/dashboard?tab=${tab}`}
    className={`flex items-center justify-between gap-3 p-4 rounded-lg border transition-colors ${
      count > 0
        ? "border-amber-300 bg-amber-50 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/20 dark:hover:bg-amber-900/40"
        : "border-gray-200 bg-white hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700"
    }`}
  >
    <span className="text-sm text-gray-700 dark:text-gray-200">{label}</span>
    <span className={`text-lg font-bold ${count > 0 ? "text-amber-700 dark:text-amber-300" : "text-gray-400"}`}>
      {count}
    </span>
  </Link>
);

/**
 * AdminOverview - platform KPIs plus a "Needs attention" row.
 * Two requests: /auth/admin/summary/ (users, posts, queues) and
 * /courses/stats/ (courses, enrollments, revenue).
 */
function AdminOverview() {
  const [summary, setSummary] = useState(null);
  const [courseStats, setCourseStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [summaryResult, coursesResult] = await Promise.allSettled([
      apiFetch("/api/v1/auth/admin/summary/"),
      apiFetch("/api/v1/courses/stats/"),
    ]);
    if (summaryResult.status === "fulfilled") setSummary(summaryResult.value);
    if (coursesResult.status === "fulfilled") setCourseStats(coursesResult.value);
    const failed = [summaryResult, coursesResult].filter(r => r.status === "rejected");
    if (failed.length) {
      setError(`Some numbers couldn't be loaded: ${failed.map(r => r.reason?.message).join("; ")}`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const posts = summary?.posts || {};
  const attention = summary?.needsAttention || {};
  const unpublished = (posts.draft || 0) + (posts.scheduled || 0);

  return (
    <div className="p-3 md:mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Dashboard Overview</h1>
        <button
          onClick={refresh}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 bg-brand-green hover:bg-green-700 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          title="Refresh dashboard data"
        >
          <HiRefresh className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200 text-sm">{error}</div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard icon={HiOutlineUserGroup} label="Total Users" value={summary?.users?.total} loading={loading}
          hint={summary?.users?.new_this_month ? `+${summary.users.new_this_month} this month` : null} />
        <StatCard icon={HiAcademicCap} label="Total Courses" value={courseStats?.total_courses} loading={loading} />
        <StatCard icon={HiShoppingBag} label="Total Enrollments" value={courseStats?.total_enrollments} loading={loading} />
        <StatCard icon={HiDocumentText} label="Published Posts" value={posts.published} loading={loading}
          hint={unpublished ? `${unpublished} draft or scheduled` : null} />
        <StatCard icon={HiCurrencyDollar} label="Total Revenue" loading={loading}
          value={courseStats ? `KES ${(Number(courseStats.total_revenue) || 0).toLocaleString()}` : null} />
      </div>

      <section aria-labelledby="needs-attention-heading" className="space-y-3">
        <h2 id="needs-attention-heading" className="text-lg font-semibold text-gray-800 dark:text-white">Needs attention</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <AttentionItem count={attention.pendingComments ?? 0} label="Comments awaiting moderation" tab="comments" />
          <AttentionItem count={attention.newLeads ?? 0} label="New leads not yet contacted" tab="leads" />
          <AttentionItem count={attention.campaignsAwaitingApproval ?? 0} label="Campaigns awaiting approval" tab="newsletter" />
        </div>
      </section>
    </div>
  );
}

/**
 * INSTRUCTOR OVERVIEW SUB-COMPONENT
 * 
 * Displays personalized teaching metrics for course instructors.
 * Shows courses taught, student enrollment, and recent activity.
 * 
 * Data Fetched:
 * 1. GET /api/v1/courses/my-taught-courses/ → Instructor's courses
 * 2. GET /api/v1/courses/stats/ → Server-side KPIs for the instructor's courses
 * 
 * Metrics (from stats):
 * - totalStudents: Unique count of enrolled students across all courses
 * - totalEnrollments: Total enrollment records
 * - totalRevenue: Sum of successful payments for the instructor's courses
 * 
 * @returns {JSX.Element} Instructor-specific overview
 */
function InstructorOverview() {
  const [stats, setStats] = useState(null);     // KPI and course data
  const [loading, setLoading] = useState(true); // Initial load state

  /**
   * FETCH INSTRUCTOR STATISTICS
   * Runs on component mount to fetch all necessary data
   */
  useEffect(() => {
    (async () => {
      try {
        // Course list (for the module counts below) + server-side KPIs.
        // Revenue is the sum of successful payments, not list price x
        // enrollments, and counts cover every enrollment, not page 1.
        const [coursesRes, courseStats] = await Promise.all([
          apiFetch("/api/v1/courses/my-taught-courses/"),
          apiFetch("/api/v1/courses/stats/"),
        ]);
        const courses = Array.isArray(coursesRes) ? coursesRes : (coursesRes.results || []);

        setStats({
          courses,                                              // List of taught courses
          totalCourses: courseStats.total_courses,              // KPI
          totalStudents: courseStats.unique_students,           // KPI
          totalEnrollments: courseStats.total_enrollments,      // KPI
          totalRevenue: Number(courseStats.total_revenue) || 0, // KPI
          recentEnrollments: courseStats.recent_enrollments,    // Recent activity
        });
      } catch (err) {
        console.error("Instructor overview fetch error:", err);
        // On error, stats remains null and we show error message
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Loading state
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Spinner size="xl" />
      </div>
    );
  }

  // Error state
  if (!stats) {
    return <p className="text-center text-gray-500 py-8">Failed to load overview data.</p>;
  }

  return (
    <div className="p-3 md:mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Instructor Overview</h1>

      {/* KPI STAT CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={HiAcademicCap}      label="My Courses"       value={stats.totalCourses} />
        <StatCard icon={HiOutlineUserGroup}  label="My Students"      value={stats.totalStudents} />
        <StatCard icon={HiShoppingBag}       label="Total Enrollments" value={stats.totalEnrollments} />
        <StatCard icon={HiCurrencyDollar}    label="Total Revenue"    value={`KES ${stats.totalRevenue.toLocaleString()}`} />
      </div>

      {/* MY COURSES SECTION */}
      {/* Quick view of all courses taught by this instructor */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white mb-4">My Courses</h2>
        {stats.courses.length === 0 ? (
          <p className="text-gray-500">You haven't created any courses yet.</p>
        ) : (
          <div className="space-y-3">
            {stats.courses.map(course => (
              <div key={course.id} className="flex items-center justify-between p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <div className="flex items-center gap-3">
                  {/* Course thumbnail */}
                  {course.image && (
                    <img src={course.image} alt="" className="w-12 h-8 rounded object-cover" />
                  )}
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{course.title}</p>
                    <p className="text-xs text-gray-500">
                      {course.is_free ? "Free" : `KES ${Number(course.price).toLocaleString()}`}
                      {" · "}
                      {course.modules?.length || 0} modules
                    </p>
                  </div>
                </div>
                {/* Popularity badge */}
                <span className={`text-xs px-2 py-1 rounded-full ${course.is_popular ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>
                  {course.is_popular ? "Popular" : "Standard"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* RECENT ENROLLMENTS SECTION */}
      {/* Shows latest student enrollments in instructor's courses */}
      {stats.recentEnrollments.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white mb-4">Recent Enrollments</h2>
          <div className="space-y-2">
            {stats.recentEnrollments.map(e => (
              <div key={e.id} className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700 last:border-0">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{e.student_email || "Student"}</p>
                  <p className="text-xs text-gray-500">{e.course_title}</p>
                </div>
                {/* Enrollment date */}
                <span className="text-xs text-gray-500">
                  {new Date(e.enrolled_at).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * MAIN EXPORT - ROLE-BASED DISPATCHER
 * 
 * Checks user role and renders appropriate overview component.
 * This is the entry point for the dashboard overview.
 * 
 * Permission Rules:
 * - Admins (isAdmin=true) → AdminOverview with platform-wide metrics
 * - Instructors (isInstructor=true) → InstructorOverview with personal metrics
 * - Others → Permission denied error message
 * 
 * @returns {JSX.Element} Role-appropriate dashboard overview
 */
export default function DashboardComponent() {
  const { currentUser } = useSelector((state) => state.user);

  // Render appropriate view based on user role
  if (currentUser?.isAdmin) return <AdminOverview />;
  if (currentUser?.isInstructor) return <InstructorOverview />;

  // No permission
  return (
    <div className="text-center p-4">
      <p className="text-red-500 font-medium">
        You do not have permission to view this page.
      </p>
    </div>
  );
}