/**
 * Admin / instructor dashboard shell: DashSidebar plus the component for the
 * current ?tab=. Tabs are gated by role here as well as in the sidebar, so a
 * typed URL can't open another role's screen; unknown or forbidden tabs fall
 * back to the Overview. (The API enforces the same rules server-side.)
 *
 * @component
 * @author Gikonyo Mwema
 */

import { useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';

import DashSidebar from './DashSidebar';
import DashProfile from './Users/DashProfile';
import DashboardComponent from './DashboardComponent';
import { DashCourses } from './Courses/DashCourses';
import DashPosts from './Posts/DashPosts';
import DashUsers from './Users/DashUsers';
import DashComments from './Comments/DashComments';
import DashNewsletter from './DashNewsletter';
import DashAnnouncement from './DashAnnouncement';
import DashServices from './Services/DashServices';
import DashAboutUs from './DashAboutUs';
import DashLeads from './Leads/DashLeads';
import DashInstructors from './Courses/DashInstructors';
import DashEnrollments from './Courses/DashEnrollments';
import MyStudents from './Courses/MyStudents';
import MyEarnings from './Courses/MyEarnings';

// tab id → component and who may open it
const TABS = {
  dash:          { Component: DashboardComponent, admin: true, instructor: true },
  profile:       { Component: DashProfile,        admin: true, instructor: true },
  courses:       { Component: DashCourses,        admin: true, instructor: true },
  enrollments:   { Component: DashEnrollments,    admin: true },
  'my-students': { Component: MyStudents,                      instructor: true },
  'my-earnings': { Component: MyEarnings,                      instructor: true },
  instructors:   { Component: DashInstructors,    admin: true },
  posts:         { Component: DashPosts,          admin: true },
  users:         { Component: DashUsers,          admin: true },
  comments:      { Component: DashComments,       admin: true },
  newsletter:    { Component: DashNewsletter,     admin: true },
  announcement:  { Component: DashAnnouncement,   admin: true },
  services:      { Component: DashServices,       admin: true },
  aboutus:       { Component: DashAboutUs,        admin: true },
  leads:         { Component: DashLeads,          admin: true },
};

export default function AdminDashboard() {
  const location = useLocation();
  const { currentUser } = useSelector((state) => state.user);

  const requested = new URLSearchParams(location.search).get('tab') || 'dash';
  const entry = TABS[requested];
  const allowed = entry && ((entry.admin && currentUser?.isAdmin) || (entry.instructor && currentUser?.isInstructor));
  const { Component } = allowed ? entry : TABS.dash;

  return (
    <div className='min-h-screen flex flex-col md:flex-row bg-gray-50 dark:bg-gray-900'>
      {/* The sidebar sets its own width (w-56, or w-20 when collapsed). */}
      <div className='md:flex-shrink-0'>
        <DashSidebar />
      </div>
      <div className="flex-1 min-w-0 p-4 md:p-8">
        <Component />
      </div>
    </div>
  );
}
