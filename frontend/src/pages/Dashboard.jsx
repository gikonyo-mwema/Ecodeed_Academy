/**
 * /dashboard router: picks the dashboard for the signed-in user.
 * - Not signed in → prompt to sign in.
 * - Student tabs (my-courses, learning, course-<id>-<section>) for a user with
 *   enrollments → StudentDashboard, so admins/instructors can also learn.
 * - Admin or instructor → AdminDashboard (tabs gated by role inside).
 * - Everyone else → StudentDashboard.
 *
 * @component
 * @author Gikonyo Mwema
 */

import React from 'react';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import AdminDashboard from '../components/Admin/AdminDashboard';
import StudentDashboard from '../components/Student/StudentDashboard';

export default function Dashboard() {
  const { currentUser } = useSelector((state) => state.user);
  const location = useLocation();
  const tab = new URLSearchParams(location.search).get('tab') || '';

  /**
   * ROUTE DECISION LOGIC
   * Checks authentication and role to determine which dashboard to show
   */

  // No authentication — show sign-in prompt
  if (!currentUser) {
    return (
      <div className='min-h-screen flex items-center justify-center text-xl text-gray-500'>
        Please sign in to access your dashboard.
      </div>
    );
  }

  // Respect explicit student tabs (important for instructor users who are also students)
  const isStudentTab = tab === 'my-courses' || tab.startsWith('course-') || tab === 'learning';
  if (currentUser.hasEnrollments && isStudentTab) {
    return <StudentDashboard />;
  }

  /**
   * ADMIN & INSTRUCTOR DASHBOARD
   * Both roles share the same dashboard component
   * Role-based sidebar and content gating in AdminDashboard determines visibility
   * 
   * Condition: User is either admin OR instructor (or both)
   */
  if (currentUser.isAdmin || currentUser.isInstructor) {
    return <AdminDashboard />;
  }

  /**
   * STUDENT DASHBOARD
   * Shown to regular authenticated users without admin/instructor roles
   * Provides learning-focused interface for course progress and content
   * 
   * Note: Students can still be admins/instructors — the above condition catches them first
   */
  return <StudentDashboard />;
}
