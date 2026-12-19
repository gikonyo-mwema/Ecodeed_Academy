/**
 * Main Application Component
 * 
 * This is the root component that sets up routing and layout for the entire application.
 * It handles all route definitions including public routes, authenticated routes, and admin-only routes.
 * 
 * Route Structure:
 * - Public: Home, About, Services, Courses, Auth pages
 * - Authenticated: Dashboard, User Courses
 * - Admin-only: Create/Edit Posts, Admin Dashboard, Course Management
 * 
 * Features:
 * - React Router v6 with future flags enabled
 * - Theme provider integration
 * - Scroll to top functionality
 * - Protected routes with role-based access
 * 
 * @component
 * @version 1.0.0
 * @author Gikonyo Mwema
 */

import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import LoadingSpinner from './components/LoadingSpinner';

// Page Components
import Home from './pages/Home';
import About from './pages/About';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import PostPage from './pages/PostPage';
import Search from './pages/Search';
import Services from './pages/Services';
import ServiceDetail from './pages/ServiceDetail';
import Courses from './pages/Courses';
import CourseDetails from './pages/CourseDetails';
import Contact from './pages/Contact';
import Unsubscribe from './pages/Unsubscribe';
import NewsletterConfirm from './pages/NewsletterConfirm';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';
import Unauthorized from './pages/Unauthorized';
import NotFound from './pages/NotFound';

// Layout Components
import Header from './components/Header';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';

// Route Protection Components
import PrivateRoute from './components/PrivateRoute';
import OnlyAdminPrivateRoute from './components/OnlyAdminPrivateRoute';

// Signed-in / admin screens are loaded on demand so public visitors
// (course catalogue, blog) don't download the dashboards and editors.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const PostEditorPage = lazy(() => import('./pages/PostEditorPage'));
const LearningPlayer = lazy(() => import('./pages/LearningPlayer'));
const UserCourses = lazy(() => import('./components/UserCourses'));
const CreateCourse = lazy(() => import('./components/Admin/Courses/CreateCourse').then(m => ({ default: m.CreateCourse })));
const EditCourse = lazy(() => import('./components/Admin/Courses/EditCourse').then(m => ({ default: m.EditCourse })));
const CreateService = lazy(() => import('./components/Admin/Services/CreateService').then(m => ({ default: m.CreateService })));
const EditService = lazy(() => import('./components/Admin/Services/EditService').then(m => ({ default: m.EditService })));
const DashServices = lazy(() => import('./components/Admin/Services/DashServices'));

/**
 * App Component
 * Main application component that sets up routing and global layout
 * 
 * @returns {JSX.Element} The complete application with routing
 */
export default function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>

        {/* Automatically scrolls to top on route changes */}
        <ScrollToTop />
        
        {/* Global header navigation */}
        <Header />

        <main id="main-content" tabIndex={-1}>
        <Suspense fallback={<LoadingSpinner fullScreen />}>
        <Routes>
          {/* ===== PUBLIC ROUTES ===== */}
          {/* These routes are accessible to all users */}
          <Route path='/' element={<Home />} />
          <Route path='/about' element={<About />} />
          <Route path='/services' element={<Services />} />
          <Route path='/services/:slug' element={<ServiceDetail />} /> {/* Dynamic service detail pages */}
          <Route path='/courses' element={<Courses />} />
          <Route path='/courses/:slug' element={<CourseDetails />} /> {/* Dynamic course detail pages */}
          <Route path='/sign-in' element={<SignIn />} />
          <Route path='/sign-up' element={<SignUp />} />
          <Route path='/forgot-password' element={<ForgotPassword />} />
          <Route path='/reset-password' element={<ResetPassword />} />
          <Route path='/search' element={<Search />} />
          <Route path='/post/:postSlug' element={<PostPage />} /> {/* Dynamic blog post pages */}
          <Route path="/contact" element={<Contact />} />
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          <Route path="/newsletter/confirm" element={<NewsletterConfirm />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/unauthorized" element={<Unauthorized />} />

          {/* ===== AUTHENTICATED USER ROUTES ===== */}
          {/* These routes require user authentication */}
          <Route element={<PrivateRoute />}>
            <Route path='/dashboard' element={<Dashboard />} />
            <Route path='/my-courses' element={<UserCourses />} />
            <Route path='/learn/:slug' element={<LearningPlayer />} />
          </Route>

          {/* ===== ADMIN-ONLY ROUTES ===== */}
          {/* These routes require admin privileges */}
          <Route element={<OnlyAdminPrivateRoute />}>
            <Route path='/create-post' element={<PostEditorPage />} />
            <Route path='/update-post/:postId' element={<PostEditorPage />} />
            <Route path='/dashboard/services' element={<DashServices />} />
            <Route path='/create-service' element={<CreateService />} />
            <Route path='/edit-service/:serviceId' element={<EditService />} />
            <Route path='/create-course' element={<CreateCourse />} />
            <Route path='/edit-course/:courseId' element={<EditCourse />} />
          </Route>

          {/* ===== 404 CATCH-ALL ===== */}
          <Route path='*' element={<NotFound />} />
        </Routes>
        </Suspense>
        </main>
        
        {/* Global footer */}
        <Footer />
    </Router>
  );
}
