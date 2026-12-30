import { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { CourseForm } from './CourseForm';
import { useCourseForm } from './useCourseForm';
import { Unauthorized } from './Unauthorized';
import { apiFetch } from '../../../utils/api';
import { MIN_COURSE_PRICE } from '../../../utils/coursePricing';
import {
  HiOutlineX,
  HiOutlineArrowLeft,
  HiOutlineExclamationCircle,
  HiCheckCircle,
} from 'react-icons/hi';

export const CreateCourse = () => {
  const AUTOSAVE_KEY = 'course-draft-create-v1';
  const { currentUser } = useSelector((state) => state.user);
  const navigate = useNavigate();
  const [activeStep, setActiveStep] = useState(0); // 0 = show all sections
  const [saveStatus, setSaveStatus] = useState('idle'); // idle | saving | success | error
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const lastSavedSerializedRef = useRef('');
  const {
    formData,
    setFormData,
    error,
    loading,
    handleChange,
    handleFeatureChange,
    handleCurriculumChange,
    handleCurriculumItemChange,
    addCurriculumSection,
    addCurriculumItem,
    addMultipleCurriculumItems,
    duplicateCurriculumSection,
    duplicateCurriculumLesson,
    moveCurriculumSection,
    moveCurriculumLesson,
    removeCurriculumItem,
    handleLessonDetailChange,
    handleFaqChange,
    addFaq,
    removeFaq,
    addFeatureField,
    removeFeatureField,
    handleTargetAudienceChange,
    addTargetAudience,
    removeTargetAudience,
    addLiveSession,
    updateLiveSession,
    removeLiveSession,
    addResource,
    updateResource,
    removeResource,
    setError,
  } = useCourseForm({
    title: '',
    price: '',
    shortDescription: '',
    description: '',
    isPopular: false,
    isFree: false,
    isLive: false,
    hasCertificate: false,
    pacingType: 'self_paced',
    category: 'specialized',
    features: [''],
    targetAudience: [''],
    faqs: [{ question: '', answer: '' }],
    curriculum: [{ title: '', items: [''], live_sessions: [], resources: [] }],
    iconName: 'HiOutlineAcademicCap' // Add default icon name
  });

  const validationErrors = useMemo(() => {
    const errors = {};

    if (!formData.title?.trim()) errors.title = 'Course title is required.';
    if (!formData.category?.trim()) errors.category = 'Category is required.';
    if (!formData.shortDescription?.trim()) errors.shortDescription = 'Short description is required.';
    if (!formData.description?.trim()) errors.description = 'Full description is required.';
    if (!formData.isFree && !(Number(formData.price) >= MIN_COURSE_PRICE)) {
      errors.price = `Price must be at least KES ${MIN_COURSE_PRICE}, or mark this course as free.`;
    }

    const curriculum = Array.isArray(formData.curriculum) ? formData.curriculum : [];
    if (curriculum.length === 0) {
      errors.curriculum = 'Add at least one week.';
    } else {
      let missingWeekTitle = false;
      let missingLessonTitle = false;
      curriculum.forEach((section) => {
        if (!section?.title?.trim()) missingWeekTitle = true;
        const items = Array.isArray(section?.items) ? section.items : [];
        if (!items.length) {
          missingLessonTitle = true;
          return;
        }
        const hasLessonTitle = items.some((item) => {
          if (typeof item === 'string') return item.trim().length > 0;
          return item?.title?.trim()?.length > 0;
        });
        if (!hasLessonTitle) missingLessonTitle = true;
      });
      if (missingWeekTitle) errors.weekTitle = 'Each week needs a title.';
      if (missingLessonTitle) errors.lessonTitle = 'Each week needs at least one lesson title.';
    }

    return errors;
  }, [formData]);

  const sectionErrorCounts = useMemo(() => ({
    1: ['title', 'category', 'shortDescription', 'description', 'price'].filter((k) => validationErrors[k]).length,
    2: ['curriculum', 'weekTitle', 'lessonTitle'].filter((k) => validationErrors[k]).length,
    3: 0,
  }), [validationErrors]);

  const hasCriticalErrors = sectionErrorCounts[1] > 0 || sectionErrorCounts[2] > 0;

  const getLastSavedLabel = () => {
    if (!lastSavedAt) return 'Not saved yet';
    const sec = Math.max(0, Math.floor((Date.now() - lastSavedAt) / 1000));
    
    if (sec < 60) {
      return `Last saved ${sec}s ago`;
    }
    
    const min = Math.floor(sec / 60);
    if (min < 60) {
      return `Last saved ${min}m ago`;
    }
    
    const hours = Math.floor(min / 60);
    if (hours < 24) {
      return `Last saved ${hours}h ago`;
    }
    
    const days = Math.floor(hours / 24);
    return `Last saved ${days}d ago`;
  };

  const saveDraftToStorage = () => {
    try {
      const payload = {
        savedAt: Date.now(),
        formData,
      };
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
      const serialized = JSON.stringify(formData);
      lastSavedSerializedRef.current = serialized;
      setLastSavedAt(payload.savedAt);
      setDraftRestored(false);
    } catch {
      // noop
    }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.formData && typeof parsed.formData === 'object') {
        setFormData((prev) => ({ ...prev, ...parsed.formData }));
        setLastSavedAt(parsed.savedAt || Date.now());
        lastSavedSerializedRef.current = JSON.stringify(parsed.formData);
        setDraftRestored(true);
      }
    } catch {
      // noop
    }
  }, [setFormData]);

  // Auto-dismiss draft restored message after 4 seconds
  useEffect(() => {
    if (draftRestored) {
      const timer = setTimeout(() => {
        setDraftRestored(false);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [draftRestored]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (saveStatus === 'saving' || saveStatus === 'success') return;
      const serialized = JSON.stringify(formData);
      if (serialized && serialized !== lastSavedSerializedRef.current) {
        saveDraftToStorage();
      }
    }, 25000);

    return () => clearInterval(interval);
  }, [formData, saveStatus]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (hasCriticalErrors) {
      setError('Please resolve required field errors before saving.');
      return;
    }
    setSaveStatus('saving');

    try {
      setError(null);
      
      // Validate admin or instructor status
      if (!currentUser?.isAdmin && !currentUser?.isInstructor) {
        throw new Error('Only admins and instructors can create courses');
      }

      // Map back to snake_case for Django
      const submitData = {
        ...formData,
        short_description: formData.shortDescription,
        full_description: formData.description,
        is_popular: formData.isPopular,
        is_free: formData.isFree,
        has_certificate: formData.hasCertificate,
        pacing_type: formData.pacingType || 'self_paced',
        target_audience: formData.targetAudience || [],
        price: Number(formData.price) || 0,
        // New courses start as drafts; publish from the Courses list once
        // content and pricing are checked (previously every save went live).
        status: 'DRAFT',
        icon_name: formData.iconName,
      };

      await apiFetch('/api/v1/courses/', {
        method: 'POST',
        body: JSON.stringify(submitData),
      });

      localStorage.removeItem(AUTOSAVE_KEY);

      setSaveStatus('success');

      // Show success briefly before redirect
      setTimeout(() => {
        navigate('/dashboard?tab=courses');
      }, 1500);
    } catch (error) {
      setError(error.message);
      setSaveStatus('error');

      // Clear transient status chip
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  };

  if (!currentUser?.isAdmin && !currentUser?.isInstructor) {
    return <Unauthorized />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-brand-blue dark:to-gray-900 py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Back button */}
        <div className="mb-8 flex items-center">
          <button
            onClick={() => navigate('/dashboard?tab=courses')}
            className="p-2 hover:bg-white dark:hover:bg-gray-800 rounded-full transition-colors group"
            aria-label="Go back"
          >
            <HiOutlineArrowLeft className="w-5 h-5 text-gray-600 dark:text-gray-200 group-hover:text-gray-900 dark:group-hover:text-white" />
          </button>
        </div>

        {/* Centered Header */}
        <div className="mb-8 text-center">
          <div className="flex items-center justify-center space-x-2 mb-3">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Create New Course</h1>
            <span className="bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200 text-xs font-medium px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-700/40">
              Draft
            </span>
          </div>
          <p className="text-base text-gray-600 dark:text-gray-300">
            Fill in the details below to create your new course
          </p>
        </div>

        {/* Error banner */}
        {error && saveStatus !== 'saving' && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/50 rounded-xl flex items-start">
            <HiOutlineExclamationCircle className="w-5 h-5 text-red-600 mr-3 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-medium text-red-800 dark:text-red-200">Error creating course</h3>
              <p className="text-sm text-red-700 dark:text-red-300 mt-1">{error}</p>
            </div>
            <button
              onClick={() => setError(null)}
              className="text-red-600 dark:text-red-300 hover:text-red-800 dark:hover:text-red-200 transition-colors"
              aria-label="Dismiss error"
            >
              <HiOutlineX className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Main form */}
        <div className="bg-gray-50 dark:bg-brand-blue/80 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">


          {draftRestored && (
            <div className="mx-6 mt-4 px-4 py-2 rounded-lg text-xs bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800/40">
              Unsaved draft restored from local storage.
            </div>
          )}

          <CourseForm
            id="course-form"
            showHeader={false}
            showSubmitButtons={false}
            activeStep={activeStep}
            validationErrors={validationErrors}
            sectionErrorCounts={sectionErrorCounts}
            formData={formData}
            error={error}
            loading={loading || saveStatus === 'saving'}
            handleChange={handleChange}
            handleFeatureChange={handleFeatureChange}
            handleCurriculumChange={handleCurriculumChange}
            handleCurriculumItemChange={handleCurriculumItemChange}
            addCurriculumSection={addCurriculumSection}
            addCurriculumItem={addCurriculumItem}
            addMultipleCurriculumItems={addMultipleCurriculumItems}
            duplicateCurriculumSection={duplicateCurriculumSection}
            duplicateCurriculumLesson={duplicateCurriculumLesson}
            moveCurriculumSection={moveCurriculumSection}
            moveCurriculumLesson={moveCurriculumLesson}
            removeCurriculumItem={removeCurriculumItem}
            handleLessonDetailChange={handleLessonDetailChange}
            addLiveSession={addLiveSession}
            updateLiveSession={updateLiveSession}
            removeLiveSession={removeLiveSession}
            addResource={addResource}
            updateResource={updateResource}
            removeResource={removeResource}
            handleFaqChange={handleFaqChange}
            addFaq={addFaq}
            removeFaq={removeFaq}
            addFeatureField={addFeatureField}
            removeFeatureField={removeFeatureField}
            handleTargetAudienceChange={handleTargetAudienceChange}
            addTargetAudience={addTargetAudience}
            removeTargetAudience={removeTargetAudience}
            handleSubmit={handleSubmit}
            setActiveStep={setActiveStep} // Pass setActiveStep to allow checklist navigation
            title="Create New Course"
          />
        </div>

        <div className="mt-4 text-center">
          <p className="text-xs text-gray-400 dark:text-gray-300">
            Scroll down to complete all sections and create your course.
          </p>
        </div>

        {/* Footer with buttons and save status */}
        <div className="mt-6 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 px-4 py-4">
          {/* Save status and button in single row */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            {/* Save status indicator */}
            {saveStatus === 'saving' && (
              <div className="flex items-center text-blue-600 dark:text-blue-200 text-xs">
                <span className="mr-2 h-3 w-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="font-medium">Creating...</span>
              </div>
            )}

            {saveStatus === 'success' && (
              <div className="flex items-center text-green-600 dark:text-green-200 text-xs">
                <HiCheckCircle className="w-4 h-4 mr-1.5" />
                <span className="font-medium">Saved as draft — publish it from the Courses list.</span>
              </div>
            )}

            {saveStatus === 'error' && (
              <div className="flex items-center text-red-600 dark:text-red-200 text-xs">
                <HiOutlineExclamationCircle className="w-4 h-4 mr-1.5" />
                <span className="font-medium">Error</span>
              </div>
            )}

            {!saveStatus || saveStatus === 'idle' && (
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {getLastSavedLabel()}
              </div>
            )}

            {/* Create Course Button */}
            <button
              type="submit"
              form="course-form"
              disabled={saveStatus === 'saving' || hasCriticalErrors}
              className="inline-flex items-center px-6 py-2 bg-gradient-to-r from-brand-green to-brand-yellow text-white font-medium text-sm rounded-lg hover:from-brand-green/90 hover:to-brand-yellow/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-green disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              {saveStatus === 'saving' ? (
                <>
                  <span className="mr-2 h-3 w-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Creating...
                </>
              ) : (
                'Create Course'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};