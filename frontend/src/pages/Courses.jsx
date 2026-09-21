/**
 * Courses Listing Page — Multi-category course discovery and enrollment
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Displays all available courses organized by category (Specialized, Compliance,
 * Masterclass, Webinar, Coaching). Users can browse courses, view course cards with
 * metadata, and click to view detailed course information.
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * 1. **Multi-Section Display**
 *    - Courses grouped by category (section-based display)
 *    - Each section has custom title, subtitle, gradient background
 *    - Category-specific icons and color themes
 * 
 * 2. **Course Cards**
 *    - Course image with overlay
 *    - Title and short description
 *    - Enrollment count badge
 *    - Duration metadata (calculated from lesson durations)
 *    - Difficulty level (Beginner, Intermediate, Advanced)
 *    - Popular/Featured badge for promoted courses
 *    - Certificate indicator
 * 
 * 3. **Responsive Design**
 *    - Mobile: 1-2 columns
 *    - Tablet: 2-3 columns
 *    - Desktop: 3 columns per row
 * 
 * 4. **Error Handling**
 *    - Loading skeleton for initial fetch
 *    - Error state with message
 *    - Empty state when no courses available
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * API INTEGRATION
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * **Endpoints:**
 *   GET /api/v1/courses/by-category/ — Fetches all courses grouped by category
 * 
 * **Response Format:**
 *   Array or { results: [...] } containing course objects with:
 *   - id, title, slug, short_description, full_description
 *   - image, price, is_free, isFree
 *   - is_popular, has_certificate, hasCertificate
 *   - students, rating, reviews (enrollment metrics)
 *   - modules/curriculum (for duration calculation)
 *   - category (for section assignment)
 *   - updated_at (for \"Last Updated\" display)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * STATE MANAGEMENT
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * Local state (component level):
 * - courses: Array of normalized course objects
 * - loading: boolean (true during initial fetch)
 * - error: string | null (API error message)
 * 
 * ═══════════════════════════════════════════════════════════════════════════════════
 * HELPER FUNCTIONS
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 
 * formatEnrollCount(count: number | undefined): string | null
 *   Converts enrollment count to human-readable format
 *   Examples: 0 → null, 150 → \"150 enrolled\", 1250 → \"1.2k+ enrolled\"
 * 
 * calcDuration(course: object): string | null
 *   Sums lesson durations from course modules/curriculum
 *   Returns formatted duration (\"45 min\", \"2h 30m\", \"3 hours\")
 *   Returns null if no modules or duration data available
 * 
 * normalize(course: object): object
 *   Converts snake_case API fields to camelCase
 *   Fills missing fields with defaults
 *   Calculates metadata (duration, enrollCount)
 * 
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 * // In App.jsx router:
 * <Route path=\"/courses\" element={<Courses />} />
 * 
 * // Users navigate from Header or Home page
 * navigate('/courses');
 */

import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { 
  HiOutlineTrendingUp,
  HiOutlineDocumentText,
  HiOutlineShieldCheck,
  HiOutlineGlobe,
  HiOutlineVideoCamera,
  HiOutlineUsers
} from 'react-icons/hi';
import { Button, Badge } from 'flowbite-react';
import { Link } from 'react-router-dom';
import LoadingSpinner from '../components/LoadingSpinner';
import { apiFetch } from '../utils/api';

// Enhanced category icons with more variety
const categoryIcons = {
  specialized: { icon: HiOutlineTrendingUp, color: 'from-blue-500 to-cyan-400', bg: 'bg-blue-50' },
  masterclass: { icon: HiOutlineGlobe, color: 'from-purple-500 to-pink-400', bg: 'bg-purple-50' },
  webinar: { icon: HiOutlineVideoCamera, color: 'from-red-500 to-orange-400', bg: 'bg-red-50' },
  coaching: { icon: HiOutlineUsers, color: 'from-green-500 to-emerald-400', bg: 'bg-green-50' },
  compliance: { icon: HiOutlineShieldCheck, color: 'from-indigo-500 to-blue-400', bg: 'bg-indigo-50' },
  licensing: { icon: HiOutlineDocumentText, color: 'from-yellow-500 to-amber-400', bg: 'bg-yellow-50' }
};

export default function Courses() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const data = await apiFetch('/api/v1/courses/by-category');
        
        const courseList = Array.isArray(data) ? data : (data.results || []);

        const formatEnrollCount = (count) => {
          if (!count || count === 0) return null;
          if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k+ enrolled`;
          return `${count} enrolled`;
        };

        const normalize = (c) => ({
          ...c,
          id: c.id || c._id,
          shortDescription: c.short_description || c.shortDescription || '',
          fullDescription: c.full_description || c.fullDescription || '',
          isFree: c.is_free !== undefined ? c.is_free : c.isFree,
          isLive: c.status === 'LIVE' || c.is_live !== undefined ? c.is_live : c.isLive,
          isPopular: c.is_popular !== undefined ? c.is_popular : c.isPopular,
          features: Array.isArray(c.features) ? c.features : [],
          category: c.category || 'specialized',
          instructor_name: c.instructor_name || c.instructorName || (c.instructor?.first_name ? `${c.instructor.first_name} ${c.instructor.last_name || ''}` : null),
          instructor: c.instructor || null,
          students: formatEnrollCount(c.enrollment_count || c.enrollmentCount),
        });

        setCourses(courseList.map(normalize));
      } catch (err) {
        setError(err.message);
        setCourses([]);
      } finally {
        setLoading(false);
      }
    };

    fetchCourses();
  }, []);

  if (loading) return <LoadingSpinner fullScreen />;
  if (error) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="text-center p-8 bg-white rounded-2xl shadow-xl">
        <div className="text-red-500 text-6xl mb-4">⚠️</div>
        <h2 className="text-2xl font-bold text-gray-800 mb-2">Oops! Something went wrong</h2>
        <p className="text-gray-600">{error}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-white dark:bg-brand-blue">
      {/* Minimal Hero - Clean Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-brand-blue">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white">
            Explore Our Courses
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            {courses.length} courses available
          </p>
        </div>
      </div>

      {/* All Courses - Optimized Grid */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-20">
        {courses.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
            {courses.map((course, index) => (
              <CourseCard 
                key={course.id || index} 
                course={course} 
                category={course.category}
                index={index}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-20">
            <p className="text-xl text-gray-500 dark:text-gray-400">No courses available yet. Check back soon!</p>
          </div>
        )}
      </div>
    </div>
  );
}

function CourseCard({ course, category, index }) {
  const config = categoryIcons[category] || categoryIcons.specialized;
  const IconComponent = config.icon;
  
  return (
    <div 
      className="group relative bg-white dark:bg-gray-800 rounded-xl shadow-md hover:shadow-xl overflow-hidden transition-all duration-300 transform hover:-translate-y-1 h-full flex flex-col"
      style={{ animationDelay: `${index * 50}ms` }}
    >
      {/* Card Header Gradient Line */}
      <div className={`h-1 bg-gradient-to-r from-brand-green to-brand-yellow`}></div>
      
      {/* Course Thumbnail - Larger */}
      <div className={`relative h-40 ${config.bg} dark:bg-gray-700 flex items-center justify-center overflow-hidden bg-cover bg-center flex-shrink-0`}
        style={course.image ? { backgroundImage: `url(${course.image})` } : {}}
      >
        {/* Fallback icon */}
        {!course.image && (
          <>
            <div className={`absolute inset-0 bg-gradient-to-br ${config.color} opacity-20 group-hover:opacity-30 transition-opacity duration-300`}></div>
            <IconComponent className={`w-16 h-16 text-gray-700 dark:text-gray-400`} />
          </>
        )}
        
        {/* Image overlay */}
        {course.image && (
          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/30 transition-colors duration-300"></div>
        )}
        
        {/* Badges - Top Left */}
        <div className="absolute top-3 left-3 flex flex-wrap gap-2">
          {course.isFree && (
            <Badge color="success" className="px-3 py-1 text-xs font-semibold shadow-lg">
              🎓 Free
            </Badge>
          )}
          {course.isPopular && (
            <Badge color="warning" className="px-3 py-1 text-xs font-semibold shadow-lg">
              ⭐ Popular
            </Badge>
          )}
        </div>
      </div>

      {/* Card Content */}
      <div className="p-4 flex flex-col flex-1">
        {/* Title - Full visibility */}
        <h3 className="text-base font-bold text-gray-800 dark:text-white mb-2 group-hover:text-brand-green dark:group-hover:text-brand-yellow transition-colors leading-tight">
          {course.title}
        </h3>

        {/* Quick Stats Row */}
        <div className="flex items-center gap-2 mb-2 text-xs text-gray-600 dark:text-gray-400">
          {/* Instructor */}
          {course.instructor_name || course.instructor?.first_name ? (
            <span className="truncate font-medium">
              By {course.instructor_name || `${course.instructor?.first_name} ${course.instructor?.last_name || ''}`}
            </span>
          ) : (
            <span className="truncate font-medium text-gray-500">By Ecodeed</span>
          )}
        </div>

        {/* Students Enrolled */}
        {course.students && (
          <p className="text-xs text-gray-500 dark:text-gray-500 mb-3">
            <HiOutlineUsers className="inline-block mr-1 w-3 h-3" />
            {course.students}
          </p>
        )}

        {/* Price & Button */}
        <div className="mt-auto pt-3 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between gap-3">
          <div className="font-bold text-sm text-gray-900 dark:text-white">
            {course.isFree ? (
              <span className="text-green-600 dark:text-green-400">Free</span>
            ) : (
              <span>Ksh {Number(course.price || 0).toLocaleString()}</span>
            )}
          </div>
          <Link to={`/courses/${course.slug}`} className="w-auto">
            <Button
              color="none"
              size="sm"
              className="!bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 !text-white !border-0 !font-bold !shadow-md hover:!shadow-lg !transition-all !duration-200 px-3"
            >
              View More →
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

CourseCard.propTypes = {
  course: PropTypes.object.isRequired,
  category: PropTypes.string,
  index: PropTypes.number.isRequired,
};
