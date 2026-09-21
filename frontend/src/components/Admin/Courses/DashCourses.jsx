/**
 * Dashboard Courses Management Component
 *
 * Clean, minimalist course table with essential information.
 * Clicking a row drills into CourseDetailView (assignments, sessions,
 * resources, enrollments — all scoped to that course).
 *
 * @component
 * @version 3.0.0 - Minimalist Design
 * @author Gikonyo Mwema
 */

import React, { useState, useEffect } from 'react';
import { Button, Table, Modal, Badge } from 'flowbite-react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Unauthorized } from './Unauthorized';
import { apiFetch } from '../../../utils/api';
import CourseDetailView from './CourseDetailView';

export const DashCourses = () => {
  const { currentUser } = useSelector((state) => state.user);

  const [courses, setCourses] = useState([]);
  const [showMore, setShowMore] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [courseIdToDelete, setCourseIdToDelete] = useState('');
  const [loading, setLoading] = useState(false);
  const [updatingCourseId, setUpdatingCourseId] = useState(null);
  const [statusUpdateError, setStatusUpdateError] = useState('');

  /* ── Drill-down state ── */
  const [selectedCourse, setSelectedCourse] = useState(null);

  const STATUS_OPTIONS = [
    { value: 'DRAFT', label: 'Draft' },
    { value: 'LIVE', label: 'Live' },
    { value: 'ARCHIVED', label: 'Archived' },
    { value: 'UPCOMING_COHORT', label: 'Upcoming Cohort' },
  ];

  const isAdmin = currentUser?.isAdmin;
  const isInstructor = currentUser?.isInstructor;

  const fetchCourses = async (startIndex = 0) => {
    try {
      setLoading(true);
      const url = startIndex > 0
        ? `/api/v1/courses/my-taught-courses?startIndex=${startIndex}`
        : '/api/v1/courses/my-taught-courses/';

      const data = await apiFetch(url);
      const courseList = Array.isArray(data) ? data : (data.results || data.courses || []);

      const normalizedCourses = courseList.map(c => ({
        ...c,
        isPopular: c.is_popular !== undefined ? c.is_popular : c.isPopular,
        shortDescription: c.short_description || c.shortDescription,
        features: Array.isArray(c.features) ? c.features : [],
        // Prefer the API's display name; use the platform label for unassigned courses.
        instructor_name: c.instructor_name 
          || c.instructorName
          || c.instructor?.name
          || [c.instructor?.first_name, c.instructor?.last_name].filter(Boolean).join(' ')
          || c.created_by_name 
          || c.created_by?.name
          || c.creator?.name
          || 'Ecodeed',
        enrollment_count: c.enrollment_count ?? 0,
      }));

      if (startIndex > 0) {
        setCourses(prev => [...prev, ...normalizedCourses]);
      } else {
        setCourses(normalizedCourses);
      }
      setShowMore(normalizedCourses.length >= 9);
    } catch (error) {
      console.error('Error fetching courses:', error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin || isInstructor) fetchCourses();
  }, [currentUser]);

  const handleShowMore = () => fetchCourses(courses.length);

  const handleDeleteCourse = async () => {
    try {
      await apiFetch(`/api/v1/courses/${courseIdToDelete}/`, { method: 'DELETE' });
      setCourses(prev => prev.filter(course => course.id !== courseIdToDelete));
      setShowModal(false);
    } catch (error) {
      console.error('Error deleting course:', error.message);
    }
  };

  const handleStatusChange = async (courseId, newStatus) => {
    try {
      setUpdatingCourseId(courseId);
      setStatusUpdateError('');

      // Update the course status via API
      await apiFetch(`/api/v1/courses/${courseId}/`, {
        method: 'PATCH',
        body: { status: newStatus },
      });

      // Update local state
      setCourses(prev =>
        prev.map(course =>
          course.id === courseId ? { ...course, status: newStatus } : course
        )
      );
    } catch (error) {
      console.error('Error updating course status:', error.message);
      setStatusUpdateError(error.message);
    } finally {
      setUpdatingCourseId(null);
    }
  };

  if (!isAdmin && !isInstructor) return <Unauthorized />;

  /* ── Drill-down: show CourseDetailView ── */
  if (selectedCourse) {
    return (
      <CourseDetailView
        course={selectedCourse}
        onBack={() => setSelectedCourse(null)}
      />
    );
  }

  /* ── Courses list table ── */
  return (
    <div className="w-full p-4 md:p-6">
      {/* Error notification */}
      {statusUpdateError && (
        <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
          <p className="text-sm text-red-600 dark:text-red-400">
            Error updating status: {statusUpdateError}
          </p>
        </div>
      )}

      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
          {isAdmin ? 'Courses' : 'My Courses'}
        </h2>
        <Link to="/create-course">
          <Button color="gray" className="text-sm font-medium">
            + New Course
          </Button>
        </Link>
      </div>

      {/* Loading state */}
      {loading && courses.length === 0 ? (
        <div className="flex justify-center items-center h-64">
          <div className="text-gray-500">Loading...</div>
        </div>
      ) : courses.length > 0 ? (
        <>
          {/* Table */}
          <div className="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
            <Table hoverable className="w-full min-w-[760px] table-fixed">
              <colgroup>
                <col className={isAdmin ? 'w-[40%]' : 'w-[52%]'} />
                {isAdmin && <col className="w-[14%]" />}
                <col className="w-[8%]" />
                <col className="w-[8%]" />
                <col className="w-[12%]" />
                <col className="w-[18%]" />
              </colgroup>
              <Table.Head className="bg-gray-50 dark:bg-gray-900">
                <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Course</span>
                </Table.HeadCell>
                {isAdmin && (
                  <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                    <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Instructor</span>
                  </Table.HeadCell>
                )}
                <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Price</span>
                </Table.HeadCell>
                <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Enrolled</span>
                </Table.HeadCell>
                <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Status</span>
                </Table.HeadCell>
                <Table.HeadCell className="bg-gray-50 dark:bg-gray-900 p-2">
                  <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">Actions</span>
                </Table.HeadCell>
              </Table.Head>
              <Table.Body className="divide-y divide-gray-200 dark:divide-gray-700">
                {courses.map((course) => (
                  <Table.Row key={course.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                    {/* Course Title */}
                    <Table.Cell className="p-2 align-top">
                      <button
                        onClick={() => setSelectedCourse(course)}
                        className="text-left hover:text-brand-green transition-colors"
                      >
                        <p className="font-medium text-gray-900 dark:text-white hover:underline">
                          {course.title}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {course.category}
                        </p>
                      </button>
                    </Table.Cell>

                    {/* Instructor (admin only) */}
                    {isAdmin && (
                      <Table.Cell className="p-2 align-top">
                        <p className="text-xs text-gray-600 dark:text-gray-300 break-words">
                          {course.instructor_name || 'Not assigned'}
                        </p>
                      </Table.Cell>
                    )}

                    {/* Price */}
                    <Table.Cell className="p-1.5 align-top">
                      <p className="text-[11px] text-gray-600 dark:text-gray-300">
                        {course.is_free ? (
                          <span className="text-gray-500">Free</span>
                        ) : (
                          <span>KES {Number(course.price).toLocaleString()}</span>
                        )}
                      </p>
                    </Table.Cell>

                    {/* Enrolled Count */}
                    <Table.Cell className="p-1.5 align-top">
                      <p className="text-[11px] font-medium text-gray-900 dark:text-white">
                        {course.enrollment_count}
                      </p>
                    </Table.Cell>

                    {/* Status */}
                    <Table.Cell className="p-1.5 align-top">
                      <div className="flex gap-1">
                        <select
                          value={course.status}
                          onChange={(e) => handleStatusChange(course.id, e.target.value)}
                          disabled={updatingCourseId === course.id}
                          className="w-full text-[11px] px-1 py-0.5 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {STATUS_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        {updatingCourseId === course.id && (
                          <span className="text-xs text-gray-400">...</span>
                        )}
                      </div>
                    </Table.Cell>

                    {/* Actions */}
                    <Table.Cell className="p-1.5 align-top">
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <button
                          onClick={() => setSelectedCourse(course)}
                          className="text-xs text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white transition-colors"
                        >
                          View
                        </button>
                        <span className="text-gray-300 dark:text-gray-600">·</span>
                        <Link to={`/edit-course/${course.id}`}>
                          <button className="text-xs text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white transition-colors">
                            Edit
                          </button>
                        </Link>
                        <span className="text-gray-300 dark:text-gray-600">·</span>
                        <button
                          onClick={() => {
                            setShowModal(true);
                            setCourseIdToDelete(course.id);
                          }}
                          className="text-xs text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>

          {/* Show More Button */}
          {showMore && (
            <button
              onClick={handleShowMore}
              className="w-full py-4 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
              disabled={loading}
            >
              {loading ? 'Loading...' : 'Load more'}
            </button>
          )}
        </>
      ) : (
        /* Empty State */
        <div className="text-center py-16">
          <p className="text-gray-500 dark:text-gray-400 mb-6">No courses yet</p>
          <Link to="/create-course">
            <Button color="gray">Create First Course</Button>
          </Link>
        </div>
      )}

      {/* Delete Modal */}
      <Modal show={showModal} onClose={() => setShowModal(false)} size="md">
        <Modal.Body className="p-6">
          <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-4">
            Delete Course?
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
            This action cannot be undone.
          </p>
          <div className="flex gap-3 justify-end">
            <Button
              color="gray"
              onClick={() => setShowModal(false)}
              size="sm"
            >
              Cancel
            </Button>
            <Button
              color="failure"
              onClick={handleDeleteCourse}
              size="sm"
            >
              Delete
            </Button>
          </div>
        </Modal.Body>
      </Modal>
    </div>
  );
};