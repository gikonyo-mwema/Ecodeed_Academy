/**
 * CourseDetails Page — Comprehensive course information and enrollment
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Displays detailed course information including full description, curriculum,
 * features, FAQs, target audience, and resources. Handles course enrollment with
 * payment modal for paid courses and direct enrollment for free courses.
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * 1. **Course Information Sections**
 *    - Hero section with course image and title
 *    - Course metadata (rating, reviews, students, language, duration)
 *    - Tabs for Different content areas (Overview, Curriculum, FAQs, Reviews)
 *    - Full course description with expandable text
 * 
 * 2. **Curriculum Display**
 *    - Weekly/Module structure view
 *    - Lessons within each module with duration
 *    - Expandable sections for mobile
 *    - Lesson count and total course duration
 * 
 * 3. **Enrollment System**
 *    - Checks current enrollment status for logged-in users
 *    - \"Enroll\" button triggers payment modal for paid courses
 *    - Paid courses use Paystack payment integration (PaymentModal)
 *    - Free courses bypass payment and enroll directly
 *    - Progress bar showing personal course progress (if enrolled)
 * 
 * 4. **Additional Content**
 *    - Target audience: Who should take this course
 *    - Course features: Key learning outcomes
 *    - FAQs: Accordion-based frequently asked questions
 *    - Resources: Downloadable course materials
 *    - Certificate: Badge if course offers certification
 * 
 * 5. **Responsive Tabs**
 *    - Overview: Description, features, audience, resources
 *    - Curriculum: Full course structure with modules and lessons
 *    - FAQs: Accordion with common questions
 *    - Reviews: Student testimonials and ratings
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * API INTEGRATION
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * **Endpoints:**
 *   GET /api/v1/courses/{slug}/ — Fetch course details by slug
 *   GET /api/v1/enrollments/check/?userId={id}&courseSlug={slug} — Check enrollment
 *   POST /api/v1/enrollments/ — Enroll in free course
 *   POST /api/v1/payments/ — Process payment for paid courses (via PaymentModal)
 * 
 * **Course Data Structure:**
 *   - id, slug, title, category
 *   - short_description, full_description (with HTML)
 *   - price (0 = free, >0 = paid)
 *   - is_free, isFree (boolean flags)
 *   - image (featured image URL)
 *   - rating, reviews (student feedback)
 *   - students (enrollment count)
 *   - language, duration (course metadata)
 *   - has_certificate, hasCertificate (boolean)
 *   - is_popular (featured status)
 *   - modules/curriculum (lessons structure)
 *   - features, target_audience (learning outcomes)
 *   - faqs, resources (additional content)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * STATE MANAGEMENT
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Local state:
 * - course: normalized course object
 * - isEnrolled: boolean (enrollment status)
 * - loading: boolean (initial fetch)
 * - error: string | null (error message)
 * - showPaymentModal: boolean (payment modal visibility)
 * - processing: boolean (enrollment in progress)
 * - showFullDescription: boolean (description expanded)
 * 
 * Redux state:
 * - currentUser: from user reducer (for enrollment checks)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PAYMENT FLOW
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * FREE COURSES:
 *   User clicks \"Enroll\" → Direct enrollment → Redirect to /dashboard
 * 
 * PAID COURSES:
 *   User clicks \"Enroll\" → PaymentModal shows → Paystack payment processing
 *   On success: Create enrollment → Redirect to /dashboard
 *   On cancel: Modal closes, user remains on course page
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 * // In App.jsx router:
 * <Route path=\"/courses/:slug\" element={<CourseDetails />} />
 * 
 * // Navigation from course card:
 * navigate(`/courses/${course.slug}`);
 */

import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import DOMPurify from 'dompurify';
import { refreshUser } from '../redux/user/userSlice';
import {
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineShieldCheck,
  HiOutlineAcademicCap,
  HiOutlineVideoCamera,
  HiOutlineUsers,
  HiOutlineGlobe,
  HiOutlineBookOpen,
  HiOutlineDownload,
  HiOutlinePlay,
  HiOutlineChevronRight,
  HiOutlineBell,
  HiOutlineCalendar,
} from 'react-icons/hi';
import { Button, Badge, Accordion, Alert, Spinner, Card } from 'flowbite-react';
import PaymentModal from '../components/Modal/PaymentModal';
import NotifyMeModal from '../components/Modal/NotifyMeModal';
import StickyEnrollBar from '../components/StickyEnrollBar';
import LoadingSpinner from '../components/LoadingSpinner';
import { apiFetch } from '../utils/api';
import { formatCategoryLabel } from '../utils/categories';

// "1 lesson" / "3 lessons"
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const formatPrice = (price) => `KES ${Number(price || 0).toLocaleString()}`;

// Full description is written in the rich-text editor, so it is HTML.
const DESCRIPTION_PREVIEW_CHARS = 600;
const htmlTextLength = (value) => (value || '').replace(/<[^>]*>/g, '').trim().length;

const formatTotalDuration = (seconds) => {
  const mins = Math.round((Number(seconds) || 0) / 60);
  if (mins <= 0) return null;
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const formatLessonDuration = (seconds) => {
  const totalSeconds = Number(seconds) || 0;
  if (totalSeconds <= 0) return null;
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins} min`;
};

export default function CourseDetails() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { currentUser } = useSelector((state) => state.user);
  const currentUserId = currentUser?.id || currentUser?._id;
  const [course, setCourse] = useState(null);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showNotifyModal, setShowNotifyModal] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [processing, setProcessing] = useState(false);
  // Enrollment failures are shown inline; `error` is reserved for load failures
  // (it replaces the whole page with "Course Unavailable").
  const [enrollError, setEnrollError] = useState(null);
  const [showFullDescription, setShowFullDescription] = useState(false);

  useEffect(() => {
    const fetchCourseData = async () => {
      try {
        // Fetch course data
        const courseRes = await fetch(`/api/v1/courses/${slug}/`);

        let courseData;

        if (courseRes.ok) {
          const apiData = await courseRes.json();

          // Normalize API data (snake_case to camelCase) and handle empty values
          // Industry standard: price of 0 or null means FREE course - bypass payment
          const price = parseFloat(apiData.price) || 0;
          courseData = {
            ...apiData,
            fullDescription: apiData.full_description || apiData.fullDescription || '',
            shortDescription: apiData.short_description || apiData.shortDescription,
            targetAudience: apiData.target_audience || apiData.targetAudience || [],
            isFree: price === 0 || apiData.is_free === true || apiData.isFree === true,
            hasCertificate: Boolean(apiData.has_certificate ?? apiData.hasCertificate),
            lastUpdated: apiData.updated_at ? new Date(apiData.updated_at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : null,
            enrollmentCount: apiData.enrollment_count ?? 0,
            price: price,
          };

          // Apply sensible defaults for any missing fields
          courseData.features = (courseData.features || []).filter(Boolean);
          courseData.faqs = (courseData.faqs || []).filter((f) => f?.question);
          courseData.targetAudience = courseData.targetAudience.filter(Boolean);
          courseData.curriculum = courseData.curriculum?.length ? courseData.curriculum : [];
        } else if (courseRes.status === 404) {
          throw new Error('Course not found');
        } else {
          throw new Error('Failed to load course. Please try again later.');
        }

        setCourse(courseData);

        // Check enrollment status if user is logged in
        if (currentUserId) {
          try {
            const enrollmentData = await apiFetch(`/api/v1/enrollments/check/?courseSlug=${encodeURIComponent(slug)}`);
            setIsEnrolled(enrollmentData?.isEnrolled || false);
          } catch {
            // Enrollment check failed, default to not enrolled
            setIsEnrolled(false);
          }
        } else {
          setIsEnrolled(false);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchCourseData();
    // Depend on the user id, not the user object: refreshUser() after enrolling
    // replaces the object and would otherwise refetch the whole course.
  }, [slug, currentUserId]);

  useEffect(() => {
    if (course?.title) document.title = `${course.title} | Ecodeed Academy`;
  }, [course?.title]);

  // Handle scroll detection for sticky bar visibility
  useEffect(() => {
    const handleScroll = () => {
      // Show sticky bar after scrolling 300px (hero section height)
      setShowStickyBar(window.scrollY > 300);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleEnroll = () => {
    setEnrollError(null);
    if (!currentUser) {
      navigate(`/sign-in?redirect=${encodeURIComponent(`/courses/${slug}`)}`);
      return;
    }
    if (course.isFree) {
      enrollUser();
    } else {
      // Show Paystack payment modal
      setShowPaymentModal(true);
    }
  };

  const goToCourse = () => navigate(`/dashboard?tab=course-${course.id || course._id}-weeks`);

  const enrollUser = async () => {
    try {
      setProcessing(true);

      await apiFetch('/api/v1/enrollments/', {
        method: 'POST',
        body: JSON.stringify({
          course: course.id || course._id,  // Backend expects 'course' field with course ID
        })
      });

      setIsEnrolled(true);

      // Refresh user data to update hasEnrollments flag (for header dropdown)
      dispatch(refreshUser());

      // Straight into the first week of the course
      goToCourse();
    } catch (err) {
      setEnrollError(err.message || 'Failed to enroll. Please try again.');
    } finally {
      setProcessing(false);
    }
  };

  if (loading) return <LoadingSpinner fullScreen />;
  if (error) return (
    <div className="min-h-screen bg-gray-50 dark:bg-brand-blue flex items-center justify-center p-4">
      <Card className="max-w-2xl w-full">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 text-red-600 mb-4">
            <HiOutlineShieldCheck className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Course Unavailable</h2>
          <p className="text-gray-600 dark:text-gray-300 mb-6">{error}</p>
          <Link to="/courses">
            <Button color="none" className="bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white border-0 focus:ring-4 focus:ring-brand-green/25">
              Browse Other Courses
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
  if (!course) return <div className="text-center py-12">Course not found</div>;

  // Prefer explicit curriculum payload; gracefully fall back to modules/lessons
  const curriculumSections = (
    Array.isArray(course.curriculum) && course.curriculum.length > 0
      ? course.curriculum
      : Array.isArray(course.modules)
        ? course.modules.map((module) => ({
            ...module,
            items: Array.isArray(module.items) ? module.items : (module.lessons || []),
          }))
        : []
  ).map((section) => ({
    ...section,
    items: Array.isArray(section.items) ? section.items : [],
    live_sessions: Array.isArray(section.live_sessions) ? section.live_sessions : [],
    resources: Array.isArray(section.resources) ? section.resources : [],
  }));
  const allLessons = curriculumSections.flatMap((section) => section.items);
  const totalLessons = allLessons.length;
  const lessonType = (item) =>
    typeof item === 'object' && item !== null ? (item.type || (item.video_url ? 'video' : 'reading')) : 'reading';
  const videoLessons = allLessons.filter((item) => lessonType(item) === 'video').length;
  const readingLessons = totalLessons - videoLessons;
  const liveSessionCount = curriculumSections.reduce((n, s) => n + s.live_sessions.length, 0);
  const resourceCount = curriculumSections.reduce((n, s) => n + s.resources.length, 0);
  const totalDuration = formatTotalDuration(
    allLessons.reduce((sum, item) => sum + (Number(item?.duration) || 0), 0)
  );
  const pacingLabel = course.pacing_type === 'weekly' ? 'Weekly' : 'Self-paced';

  // Availability drives the call to action
  const isUpcoming = course.status === 'UPCOMING_COHORT';
  const isClosed = course.status === 'ARCHIVED' || course.status === 'DRAFT';

  const descriptionHtml = DOMPurify.sanitize(course.fullDescription);
  const descriptionIsLong = htmlTextLength(course.fullDescription) > DESCRIPTION_PREVIEW_CHARS;

  // Dynamic icon based on course category
  const getCourseIcon = () => {
    switch(course.category) {
      case 'compliance':
        return HiOutlineShieldCheck;
      case 'webinar':
        return HiOutlineVideoCamera;
      case 'masterclass':
        return HiOutlineGlobe;
      default:
        return HiOutlineAcademicCap;
    }
  };

  const IconComponent = getCourseIcon();
  const instructorPhoto = course.instructor?.profile_picture || course.instructor?.profilePicture;
  const instructorName =
    course.instructor_name ||
    [course.instructor?.first_name, course.instructor?.last_name].filter(Boolean).join(' ') ||
    'Ecodeed';

  const includes = [
    videoLessons > 0 && { icon: HiOutlinePlay, text: `${plural(videoLessons, 'video lesson')}${totalDuration ? ` (${totalDuration})` : ''}` },
    readingLessons > 0 && { icon: HiOutlineBookOpen, text: plural(readingLessons, 'reading lesson') },
    liveSessionCount > 0 && { icon: HiOutlineCalendar, text: plural(liveSessionCount, 'live session') },
    resourceCount > 0 && { icon: HiOutlineDownload, text: plural(resourceCount, 'downloadable resource') },
    course.hasCertificate && { icon: HiOutlineAcademicCap, text: 'Certificate of completion' },
    { icon: HiOutlineClock, text: 'Lifetime access' },
  ].filter(Boolean);

  /**
   * Price + call to action. One component for the desktop hero card and the
   * mobile card so the two can't drift apart.
   */
  const renderEnrollPanel = () => (
    <div className="overflow-hidden rounded-sm border border-white/15 bg-white text-[#102c2a] shadow-2xl dark:bg-[#0d2422] dark:text-white dark:border-brand-yellow/20">
      {course.image && (
        <img src={course.image} alt="" className="h-40 w-full object-cover" loading="lazy" />
      )}
      <div className="p-6 sm:p-7">
        <div className="mb-6">
          {course.isFree ? (
            <>
              <span className="text-3xl font-black">Free course</span>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">No payment needed</p>
            </>
          ) : (
            <>
              <span className="text-4xl font-black tabular-nums">{formatPrice(course.price)}</span>
              <span className="ml-2 text-sm text-gray-500 dark:text-gray-300">one-time payment</span>
            </>
          )}
        </div>

        {isEnrolled ? (
          <>
            <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-brand-green dark:text-brand-yellow">
              <HiOutlineCheckCircle className="h-5 w-5" /> You&apos;re enrolled
            </p>
            <Button
              color="none"
              size="lg"
              className="w-full !bg-brand-yellow hover:!bg-brand-yellow/90 !text-gray-900 !border-0 !font-bold"
              onClick={goToCourse}
            >
              Continue learning
            </Button>
          </>
        ) : isUpcoming ? (
          <>
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">
              The next cohort is not open yet. Leave your email and we&apos;ll tell you when registration opens.
            </p>
            <Button
              color="none"
              size="lg"
              className="w-full !bg-brand-yellow hover:!bg-brand-yellow/90 !text-gray-900 !border-0 !font-bold"
              onClick={() => setShowNotifyModal(true)}
            >
              <HiOutlineBell className="mr-2 h-5 w-5" /> Notify me
            </Button>
          </>
        ) : isClosed ? (
          <p className="rounded-sm bg-gray-100 p-4 text-sm text-gray-700 dark:bg-white/10 dark:text-gray-200">
            This course is closed to new students. Students already enrolled keep their access.
          </p>
        ) : (
          <Button
            color="none"
            size="lg"
            className="w-full !bg-brand-yellow hover:!bg-brand-yellow/90 !text-gray-900 !border-0 !font-bold !shadow-md hover:!shadow-lg !transition-all !duration-200"
            onClick={handleEnroll}
            disabled={processing}
          >
            {processing ? (
              <Spinner size="sm" aria-label="Enrolling" />
            ) : course.isFree ? (
              'Start learning now'
            ) : (
              'Enroll now'
            )}
          </Button>
        )}

        {!currentUser && !isEnrolled && !isUpcoming && !isClosed && (
          <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">
            You&apos;ll sign in or create a free account first.
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f7f8f4] text-[#102c2a] dark:bg-brand-blue dark:text-white">
      {enrollError && (
        <div className="fixed top-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2" role="alert">
          <Alert color="failure" onDismiss={() => setEnrollError(null)}>
            {enrollError}
          </Alert>
        </div>
      )}
      {/* Hero Section */}
      <div className="relative overflow-hidden bg-[#102c2a] text-white">
        <div className="absolute -right-24 -top-32 h-96 w-96 rounded-full border border-brand-yellow/20" aria-hidden="true"></div>
        <div className="absolute right-10 top-20 h-56 w-56 rounded-full border border-white/10" aria-hidden="true"></div>
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-10 items-start">
            <div className="max-w-3xl min-w-0">
              <Link to="/courses" className="mb-6 inline-flex items-center text-sm text-white/60 hover:text-white">
                <HiOutlineChevronRight className="mr-1 h-4 w-4 rotate-180" aria-hidden="true" /> All courses
              </Link>
              <div className="flex items-center gap-3 mb-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-yellow text-[#102c2a]">
                  <IconComponent className="w-5 h-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-brand-yellow">
                  {formatCategoryLabel(course.category) || 'Course'}
                </span>
                {isUpcoming && <Badge color="info">Upcoming cohort</Badge>}
                {course.status === 'ARCHIVED' && <Badge color="gray">Closed</Badge>}
              </div>
              <h1 className="max-w-3xl text-4xl font-black leading-[1.05] tracking-tight md:text-5xl lg:text-6xl [text-wrap:balance]">{course.title}</h1>
              {course.shortDescription && (
                <p className="mt-6 max-w-2xl text-lg leading-8 text-white/75 md:text-xl">{course.shortDescription}</p>
              )}
              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/70">
                <span className="inline-flex items-center gap-2"><HiOutlineBookOpen className="text-brand-yellow" aria-hidden="true" /> {plural(curriculumSections.length, 'module')}</span>
                <span className="inline-flex items-center gap-2"><HiOutlinePlay className="text-brand-yellow" aria-hidden="true" /> {plural(totalLessons, 'lesson')}</span>
                {totalDuration && (
                  <span className="inline-flex items-center gap-2"><HiOutlineClock className="text-brand-yellow" aria-hidden="true" /> {totalDuration} of video</span>
                )}
                <span className="inline-flex items-center gap-2"><HiOutlineCalendar className="text-brand-yellow" aria-hidden="true" /> {pacingLabel}</span>
                <span className="inline-flex items-center gap-2"><HiOutlineUsers className="text-brand-yellow" aria-hidden="true" /> {course.enrollmentCount > 0 ? `${plural(course.enrollmentCount, 'student')} enrolled` : 'New course'}</span>
              </div>

              {/* Price + CTA on phones and tablets, right under the course summary */}
              <div className="mt-8 lg:hidden">{renderEnrollPanel()}</div>
            </div>

            {/* Price + CTA on desktop */}
            <div className="hidden lg:block">{renderEnrollPanel()}</div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14 pb-28">
        <div className="grid lg:grid-cols-3 gap-8">
          {/* Left Column - Course Content */}
          <div className="lg:col-span-2 min-w-0">
            {/* About This Course Section */}
            <div className="mb-10 border-b border-[#cbd8ce] dark:border-white/10 pb-10">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand-green dark:text-brand-yellow">Overview</p>
              <h2 className="text-3xl font-black tracking-tight text-[#102c2a] dark:text-white mb-4">About this course</h2>
              {descriptionHtml ? (
                <>
                  <div className="relative">
                    <div
                      id="course-description"
                      className={`prose max-w-none dark:prose-invert dark:!text-white dark:[&_*]:!text-white prose-p:leading-relaxed ${
                        descriptionIsLong && !showFullDescription ? 'max-h-72 overflow-hidden' : ''
                      }`}
                      dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                    />
                    {descriptionIsLong && !showFullDescription && (
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#f7f8f4] dark:from-brand-blue" aria-hidden="true" />
                    )}
                  </div>
                  {descriptionIsLong && (
                    <button
                      type="button"
                      aria-expanded={showFullDescription}
                      aria-controls="course-description"
                      onClick={() => setShowFullDescription(!showFullDescription)}
                      className="text-brand-green dark:text-brand-yellow font-semibold hover:underline mt-3"
                    >
                      {showFullDescription ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </>
              ) : (
                <p className="text-gray-600 dark:text-gray-200">A full description for this course is coming soon.</p>
              )}

              {course.features.length > 0 && (
                <>
                  <h3 className="text-xl font-bold text-[#102c2a] dark:text-white mt-10 mb-4">By the end of this course, you can:</h3>
                  <div className="grid md:grid-cols-2 gap-x-6 gap-y-3">
                    {course.features.map((feature, index) => (
                      <div key={index} className="flex items-start border-b border-[#e1e8e1] dark:border-white/10 py-3">
                        <HiOutlineCheckCircle className="h-5 w-5 text-brand-green mr-3 mt-0.5 flex-shrink-0" aria-hidden="true" />
                        <span className="text-gray-700 dark:text-gray-100">{feature}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* Learning path built from this course's own modules (was a hard-coded EIA lifecycle shown on every course) */}
              {curriculumSections.length > 1 && (
                <div className="mt-10 rounded-sm bg-[#102c2a] p-6 text-white md:p-8">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-yellow">Your learning path</p>
                  <ol className="mt-6 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                    {curriculumSections.map((section, index) => (
                      <li key={section.id || index} className="border-l border-brand-yellow/60 pl-3">
                        <span className="block text-xs text-white/45">{String(index + 1).padStart(2, '0')}</span>
                        <span className="mt-1 block font-semibold text-white/90">{section.title}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {course.targetAudience.length > 0 && (
                <>
                  <h3 className="text-xl font-bold text-[#102c2a] dark:text-white mt-10 mb-4">Who this course is for</h3>
                  <ul className="flex flex-wrap gap-2">
                    {course.targetAudience.map((audience, index) => (
                      <li
                        key={index}
                        className="rounded-full px-3 py-1 text-sm bg-brand-green/10 text-brand-green border border-brand-green/20 dark:bg-white/10 dark:text-brand-yellow dark:border-brand-yellow/30"
                      >
                        {audience}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            {/* Course Curriculum Section */}
            <div className="bg-white dark:bg-brand-blue rounded-xl shadow-sm border border-gray-200 dark:border-brand-yellow/20 mb-8 p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Course curriculum</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                    {plural(curriculumSections.length, 'module')} · {plural(totalLessons, 'lesson')}
                    {totalDuration ? ` · ${totalDuration} of video` : ''}
                  </p>
                </div>
              </div>

              {curriculumSections.length === 0 ? (
                <Alert color="info" className="rounded-lg dark:!bg-white/5 dark:!text-blue-100 dark:!border-blue-400/30">
                  The curriculum for this course is being finalised. Check back soon.
                </Alert>
              ) : (
                <Accordion alwaysOpen={true} className="border-none space-y-3">
                  {curriculumSections.map((section, index) => (
                    <Accordion.Panel
                      key={section.id || index}
                      className="border border-gray-200 dark:border-white/10 rounded-xl overflow-hidden bg-white dark:bg-white/5"
                    >
                      <Accordion.Title className="!bg-gray-50 hover:!bg-gray-100 dark:!bg-brand-blue/70 dark:hover:!bg-brand-blue/90 focus:!ring-0">
                        <div className="flex items-center justify-between gap-3 w-full">
                          <span className="font-medium text-gray-800 dark:text-white text-left">
                            Module {index + 1}: {section.title}
                          </span>
                          <span className="shrink-0 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold bg-white text-gray-700 border border-gray-200 dark:bg-white/10 dark:text-gray-100 dark:border-white/20">
                            {plural(section.items.length, 'lesson')}
                          </span>
                        </div>
                      </Accordion.Title>
                      <Accordion.Content className="!bg-white dark:!bg-brand-blue/40">
                        <ul className="space-y-2">
                          {section.items.map((item, itemIndex) => {
                            const isObjectItem = typeof item === 'object' && item !== null;
                            const itemTitle = isObjectItem ? item.title : item;
                            const itemType = lessonType(item);
                            const durationText = isObjectItem ? formatLessonDuration(item.duration) : null;

                            return (
                              <li
                                key={item.id || itemIndex}
                                className="flex items-start justify-between gap-3 p-3 rounded-lg border border-gray-100 bg-gray-50/80 dark:border-white/10 dark:bg-white/5"
                              >
                                <div className="flex items-start min-w-0">
                                  {itemType === 'video' ? (
                                    <HiOutlinePlay className="h-4 w-4 mt-1 text-brand-yellow mr-3 flex-shrink-0" aria-label="Video" />
                                  ) : (
                                    <HiOutlineBookOpen className="h-4 w-4 mt-1 text-blue-500 mr-3 flex-shrink-0" aria-label="Reading" />
                                  )}
                                  <span className="min-w-0 text-gray-700 dark:text-gray-100 break-words">
                                    {itemTitle || `Lesson ${itemIndex + 1}`}
                                    {/* Under the title so it never squeezes the title into a narrow column on phones */}
                                    {isObjectItem && item.is_free_preview && (
                                      <span className="mt-1 block w-fit rounded-full bg-brand-green/10 px-2 py-0.5 text-xs font-semibold text-brand-green dark:bg-brand-yellow/20 dark:text-brand-yellow">
                                        Free preview
                                      </span>
                                    )}
                                  </span>
                                </div>
                                {durationText && (
                                  <span className="text-xs sm:text-sm font-medium text-gray-500 dark:text-gray-300 whitespace-nowrap tabular-nums">
                                    {durationText}
                                  </span>
                                )}
                              </li>
                            );
                          })}
                          {section.live_sessions.map((ls) => (
                            <li key={`ls-${ls.id}`} className="flex items-start gap-3 p-3 rounded-lg border border-dashed border-gray-200 dark:border-white/15">
                              <HiOutlineCalendar className="h-4 w-4 mt-1 text-brand-green flex-shrink-0" aria-label="Live session" />
                              <span className="text-gray-700 dark:text-gray-100 break-words">
                                Live session: {ls.title}
                                {ls.date_time && (
                                  <span className="block text-xs text-gray-500 dark:text-gray-400">
                                    {new Date(ls.date_time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                                  </span>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </Accordion.Content>
                    </Accordion.Panel>
                  ))}
                </Accordion>
              )}
            </div>

            {/* FAQs Section */}
            {course.faqs.length > 0 && (
              <div className="bg-white dark:bg-brand-blue rounded-xl shadow-sm border border-gray-200 dark:border-brand-yellow/20 mb-8 p-4 sm:p-6">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white mb-6">Frequently asked questions</h2>
                <div className="space-y-4">
                  {course.faqs.map((faq, index) => (
                    <div key={index} className="border border-gray-200 dark:border-white/10 rounded-lg overflow-hidden bg-white dark:bg-white/5">
                      <details className="group">
                        <summary className="flex items-center justify-between gap-3 p-4 cursor-pointer bg-gray-50 hover:bg-gray-100 dark:bg-brand-blue/70 dark:hover:bg-brand-blue/90">
                          <h3 className="font-medium text-gray-800 dark:text-gray-100">{faq.question}</h3>
                          <HiOutlineChevronRight className="w-5 h-5 shrink-0 text-gray-500 dark:text-gray-300 group-open:rotate-90 transition-transform" aria-hidden="true" />
                        </summary>
                        <div className="p-4 bg-white dark:bg-brand-blue/40">
                          <p className="text-gray-600 dark:text-gray-200 whitespace-pre-line">{faq.answer}</p>
                        </div>
                      </details>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Sticky Sidebar */}
          <div className="lg:col-span-1 min-w-0">
            <div className="lg:sticky lg:top-6 space-y-6">
              {/* What's Included — built from the real curriculum */}
              <div className="bg-white dark:bg-brand-blue rounded-xl shadow-lg border border-gray-200 dark:border-brand-yellow/20 p-6">
                <h3 className="text-lg font-bold text-gray-800 dark:text-white mb-4">This course includes</h3>
                <ul className="space-y-3">
                  {includes.map(({ icon: Icon, text }) => (
                    <li key={text} className="flex items-center text-gray-600 dark:text-gray-200">
                      <Icon className="w-5 h-5 text-brand-green dark:text-brand-yellow mr-3 flex-shrink-0" aria-hidden="true" />
                      {text}
                    </li>
                  ))}
                </ul>
                {course.lastUpdated && (
                  <p className="mt-5 border-t border-gray-100 pt-4 text-xs text-gray-500 dark:border-white/10 dark:text-gray-400">
                    Last updated {course.lastUpdated}
                  </p>
                )}
              </div>

              {/* Instructor Card */}
              <div className="bg-white dark:bg-brand-blue rounded-xl shadow-lg border border-gray-200 dark:border-brand-yellow/20 p-6">
                <h3 className="text-lg font-bold text-gray-800 dark:text-white mb-4">Your instructor</h3>
                <div className="flex items-start gap-4">
                  {instructorPhoto ? (
                    <img
                      src={instructorPhoto} referrerPolicy="no-referrer"
                      alt={instructorName}
                      className="w-16 h-16 rounded-full object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 flex-shrink-0 rounded-full bg-[#102c2a] flex items-center justify-center text-brand-yellow text-2xl font-bold" aria-hidden="true">
                      {instructorName
                        .split(' ')
                        .map(n => n[0])
                        .join('')
                        .substring(0, 2)
                        .toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h4 className="font-bold text-gray-800 dark:text-gray-100">{instructorName}</h4>
                    {course.instructor?.bio && (
                      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300 line-clamp-4">
                        {course.instructor.bio}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Modal */}
      <PaymentModal
        show={showPaymentModal}
        onClose={(paid) => {
          setShowPaymentModal(false);
          if (paid) goToCourse();
        }}
        course={course}
        user={currentUser}
        onSuccess={() => {
          setIsEnrolled(true);
          // ensure header and other components know user now has enrollments
          dispatch(refreshUser());
        }}
      />

      {/* Notify Me Modal */}
      <NotifyMeModal
        isOpen={showNotifyModal}
        onClose={() => setShowNotifyModal(false)}
        course={course}
      />

      {/* Sticky Floating Enroll Button Bar (not for closed courses) */}
      {!isClosed && (
        <StickyEnrollBar
          course={course}
          isVisible={showStickyBar}
          onEnroll={handleEnroll}
          onNotify={() => setShowNotifyModal(true)}
          isUpcoming={isUpcoming}
          isEnrolled={isEnrolled}
          processing={processing}
        />
      )}
    </div>
  );
}
