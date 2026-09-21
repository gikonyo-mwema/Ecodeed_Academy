/**
 * Dashboard Users Management Component
 * 
 * A comprehensive user management interface for administrators that provides
 * user account oversight, role management, and user activity monitoring.
 * 
 * Features:
 * - View all platform users with detailed information
 * - User role management (admin/regular user)
 * - User account deletion with confirmation
 * - Real-time user statistics and analytics
 * - Search and filter capabilities
 * - Pagination for large user databases
 * - User activity tracking and last login data
 * - Bulk operations for user management
 * 
 * User Information Displayed:
 * - Profile picture and basic information
 * - Registration date and last login
 * - User role and permissions level
 * - Account status (active/inactive)
 * - Email verification status
 * - User activity metrics
 * 
 * Security Features:
 * - Admin-only access with role verification
 * - Secure user deletion with confirmation
 * - Session validation and token management
 * - Protection against unauthorized access
 * 
 * State Management:
 * - Local state for users list and pagination
 * - Redux integration for current user authentication
 * - Loading and error states for better UX
 * - Modal state for delete confirmations
 * 
 * @component
 * @version 1.0.0
 * @author Gikonyo Mwema
 */

import { Table, Modal, Button, Badge, Dropdown } from 'flowbite-react';
import { useSelector } from 'react-redux';
import { HiOutlineExclamationCircle, HiDotsVertical, HiChevronDown, HiChevronRight } from 'react-icons/hi';
import { FaUserShield, FaChalkboardTeacher, FaUser, FaUserGraduate, FaDownload } from 'react-icons/fa';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../../utils/api';

/**
 * DashUsers Component
 * Main user management interface for administrators
 * 
 * @returns {JSX.Element} Complete users management dashboard
 */
export default function DashUsers() {
  // Redux state for current user authentication
  const { currentUser } = useSelector((state) => state.user);
  
  /**
   * Users list state
   * Stores the array of user objects fetched from the API
   */
  const [users, setUsers] = useState([]);
  
  /**
   * Pagination control state
   * Determines if more users can be loaded
   */
  const [showMore, setShowMore] = useState(true);
  
  /**
   * Delete modal visibility state
   * Controls the confirmation modal for user deletion
   */
  const [showModal, setShowModal] = useState(false);
  
  /**
   * User deletion target
   * Stores the ID of the user selected for deletion
   */
  const [userIdToDelete, setUserIdToDelete] = useState('');
  
  /**
   * Loading state for API operations
   * Shows loading indicators during data fetching
   */
  const [loading, setLoading] = useState(true);
  
  /**
   * Error state for operation failures
   * Stores error messages for user feedback
   */
  const [error, setError] = useState(null);
  
  /**
   * Role modal visibility state
   * Controls the role change confirmation modal
   */
  const [showRoleModal, setShowRoleModal] = useState(false);
  
  /**
   * Role change target info
   * Stores the user ID and new role for role changes
   */
  const [roleChangeInfo, setRoleChangeInfo] = useState({ userId: null, newRole: null, userName: '' });
  
  /**
   * User statistics state
   * Stores aggregated user data and analytics
   */
  const [stats, setStats] = useState({ 
    totalUsers: 0,
    lastMonthUsers: 0,
    adminCount: 0,
    instructorCount: 0,
    studentCount: 0
  });

  // Track which sections are expanded
  const [openSections, setOpenSections] = useState({ admins: true, instructors: true, students: true, readers: true });

  /**
   * Fetches users from the API with pagination support
   * Handles authentication and error states
   * 
   * @async
   * @param {number} startIndex - Starting index for pagination
   */
  const fetchUsers = async (startIndex = 0) => {
    try {
      setLoading(true);
      setError(null);
      
      const data = await apiFetch(`/api/v1/auth/users/getUsers?startIndex=${startIndex}&limit=100`);

      // Handle initial load vs pagination
      if (startIndex === 0) {
        setUsers(data.users || []);
        if (data.users) {
          setStats({
            totalUsers: data.totalUsers,
            lastMonthUsers: data.lastMonthUsers,
            adminCount: data.users.filter(user => user.isAdmin).length,
            instructorCount: data.users.filter(user => user.isInstructor).length,
            studentCount: data.users.filter(user => user.hasEnrollments).length
          });
        }
      } else {
        // Append to existing users for pagination
        setUsers(prev => [...prev, ...(data.users || [])]);
      }

      // Update pagination control
      setShowMore(data.users && data.users.length >= 100);
    } catch (error) {
      console.error('Fetch error:', error);
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Effect to fetch users when component mounts
   * Only runs if current user has admin privileges
   */
  useEffect(() => {
    if (currentUser?.isAdmin) {
      fetchUsers();
    }
  }, [currentUser]);

  /**
   * Handles loading more users for pagination
   * Fetches the next batch of users
   * 
   * @async
   */
  const handleShowMore = async () => {
    await fetchUsers(users.length);
  };

  /**
   * Handles user deletion with API call
   * Updates local state and statistics after successful deletion
   * 
   * @async
   */
  const handleDeleteUser = async () => {
    try {
      await apiFetch(`/api/v1/auth/users/delete/${userIdToDelete}`, {
        method: 'DELETE',
      });

      // Update local state after successful deletion
      setUsers(prev => prev.filter(user => user.id !== userIdToDelete));
      setStats(prev => ({
        ...prev,
        totalUsers: prev.totalUsers - 1,
        adminCount: prev.adminCount - (users.find(u => u.id === userIdToDelete)?.isAdmin ? 1 : 0)
      }));
    } catch (error) {
      console.error('Delete error:', error);
      setError(error.message);
    } finally {
      setShowModal(false);
      setUserIdToDelete(null);
    }
  };

  /**
   * Handles user role change with API call
   * Updates user role and refreshes local state
   * 
   * @async
   */
  const handleRoleChange = async () => {
    try {
      const { userId, newRole } = roleChangeInfo;
      const response = await apiFetch(`/api/v1/auth/users/updateRole/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ user_type: newRole }),
      });

      // Update local state with new user data
      setUsers(prev => prev.map(user => 
        user.id === userId ? response.user : user
      ));
      
      // Recalculate stats
      setStats(prev => ({
        ...prev,
        adminCount: users.filter(u => u.isAdmin || (u.id === userId && newRole === 'ADMIN')).length,
        instructorCount: users.filter(u => u.isInstructor || (u.id === userId && newRole === 'MENTOR')).length,
      }));
      
      setShowRoleModal(false);
      setRoleChangeInfo({ userId: null, newRole: null, userName: '' });
    } catch (error) {
      console.error('Role change error:', error);
      setError(error.message);
    }
  };

  /**
   * Opens role change confirmation modal
   * @param {object} user - User object
   * @param {string} newRole - New role to assign
   */
  const openRoleModal = (user, newRole) => {
    setRoleChangeInfo({
      userId: user.id,
      newRole,
      userName: user.username || user.email
    });
    setShowRoleModal(true);
  };

  /**
   * Formats date strings for display
   * Converts ISO date strings to readable format
   * 
   * @param {string} dateString - ISO date string
   * @returns {string} Formatted date string
   */
  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  const exportUsersToCsv = (sectionUsers, title) => {
    const escapeCsvValue = (value) => {
      const normalizedValue = value == null ? '' : String(value);
      return `"${normalizedValue.replace(/"/g, '""')}"`;
    };

    const rows = [
      ['Date Joined', 'Name', 'Username', 'Email', 'Role'],
      ...sectionUsers.map(user => [
        formatDate(user.createdAt),
        `${user.firstName || user.first_name || ''} ${user.lastName || user.last_name || ''}`.trim(),
        user.username,
        user.email,
        title.slice(0, -1),
      ]),
    ];
    const csv = rows.map(row => row.map(escapeCsvValue).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `${title.toLowerCase()}-export.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(downloadUrl);
  };

  if (!currentUser) {
    return (
      <div className="p-4 text-center">
        Loading user data...
      </div>
    );
  }

  if (!currentUser?.isAdmin) {
    return (
      <div className="p-4 text-center text-red-500">
        You must be an admin to access this page
      </div>
    );
  }

  if (error?.includes('Session expired')) {
    return (
      <div className="p-4 text-center">
        <p className="text-red-500 mb-4">{error}</p>
        <Button onClick={() => window.location.href = '/login'}>
          Go to Login Page
        </Button>
      </div>
    );
  }

  if (loading && users.length === 0) {
    return (
      <div className="p-4 text-center">
        <div className="animate-pulse flex space-x-4">
          <div className="flex-1 space-y-6 py-1">
            <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded"></div>
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="grid grid-cols-6 gap-4">
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded col-span-1"></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Categorize loaded users (mutually exclusive hierarchy: admin > instructor > student > reader)
  const admins = users.filter(u => u.isAdmin);
  const instructors = users.filter(u => u.isInstructor && !u.isAdmin);
  const students = users.filter(u => u.hasEnrollments && !u.isInstructor && !u.isAdmin);
  const readers = users.filter(u => !u.isAdmin && !u.isInstructor && !u.hasEnrollments);

  const SECTIONS = [
    { key: 'admins',      title: 'Admins',      icon: FaUserShield,        iconColor: 'text-red-500',    sectionUsers: admins      },
    { key: 'instructors', title: 'Instructors', icon: FaChalkboardTeacher, iconColor: 'text-yellow-500', sectionUsers: instructors },
    { key: 'students',    title: 'Students',    icon: FaUserGraduate,      iconColor: 'text-green-500',  sectionUsers: students    },
    { key: 'readers',     title: 'Readers',     icon: FaUser,              iconColor: 'text-blue-400',   sectionUsers: readers     },
  ];

  return (
    <div className="p-4 mx-auto max-w-7xl">

      {/* ── Summary Stats ── */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        {SECTIONS.map(({ key, title, icon: Icon, iconColor, sectionUsers }) => (
          <div key={key} className="flex items-center gap-2 bg-white dark:bg-gray-800 px-4 py-2 rounded-lg shadow text-sm">
            <Icon className={`${iconColor} w-4 h-4`} />
            <span className="font-semibold text-gray-900 dark:text-white">{sectionUsers.length}</span>
            <span className="text-gray-500 dark:text-gray-400">{title}</span>
          </div>
        ))}
        <div className="flex items-center gap-2 bg-white dark:bg-gray-800 px-4 py-2 rounded-lg shadow text-sm ml-auto">
          <span className="font-semibold text-gray-900 dark:text-white">{stats.totalUsers}</span>
          <span className="text-gray-500 dark:text-gray-400">total</span>
          {stats.lastMonthUsers > 0 && (
            <span className="text-gray-400 dark:text-gray-500 ml-1">· +{stats.lastMonthUsers} this month</span>
          )}
        </div>
      </div>

      {error && !error.includes('Session expired') && (
        <div className="mb-4 p-4 bg-red-100 dark:bg-red-900 rounded-lg text-red-700 dark:text-red-100">
          {error}
        </div>
      )}

      {/* ── Sectioned User Tables ── */}
      {SECTIONS.map(({ key, title, icon: Icon, iconColor, sectionUsers }) => (
        <div key={key} className="mb-4 bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
          <button
            type="button"
            className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
            onClick={() => setOpenSections(prev => ({ ...prev, [key]: !prev[key] }))}
            aria-expanded={openSections[key]}
            aria-controls={`user-section-${key}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {openSections[key] ? (
                <HiChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" />
              ) : (
                <HiChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />
              )}
              <Icon className={`${iconColor} flex-shrink-0`} />
              <span className="font-semibold text-gray-900 dark:text-white">{title}</span>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0 ml-3">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  exportUsersToCsv(sectionUsers, title);
                }}
                className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                aria-label={`Export ${title} as CSV`}
                title={`Export ${title} as CSV`}
              >
                <FaDownload className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                {sectionUsers.length} {sectionUsers.length === 1 ? 'user' : 'users'}
              </span>
            </div>
          </button>
          {openSections[key] && (sectionUsers.length > 0 ? (
            <div className="overflow-x-auto">
              <Table hoverable className="w-full">
                <Table.Head>
                  <Table.HeadCell>Date Joined</Table.HeadCell>
                  <Table.HeadCell>User</Table.HeadCell>
                  <Table.HeadCell>Email</Table.HeadCell>
                  <Table.HeadCell>Actions</Table.HeadCell>
                </Table.Head>
                <Table.Body className="divide-y">
                  {sectionUsers.map((user) => {
                    const userId = user.id;
                    const isSelf = userId === currentUser.id;
                    return (
                      <Table.Row key={userId} className="bg-white dark:border-gray-700 dark:bg-gray-800">
                        <Table.Cell className="whitespace-nowrap">
                          {formatDate(user.createdAt)}
                        </Table.Cell>
                        <Table.Cell>
                          <div className="flex items-center gap-3">
                            {user.profilePicture ? (
                              <img
                                src={user.profilePicture}
                                alt={user.username}
                                className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                                onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                              />
                            ) : null}
                            <div
                              className="w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center text-white text-sm font-bold"
                              style={{
                                display: user.profilePicture ? 'none' : 'flex',
                                backgroundColor: `hsl(${((user.email || '').charCodeAt(0) * 37) % 360}, 60%, 45%)`,
                              }}
                            >
                              {(user.email || 'U')[0].toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-gray-900 dark:text-white truncate max-w-[140px]">
                                {user.firstName || user.first_name} {user.lastName || user.last_name}
                              </p>
                              <p className="text-sm text-gray-500 dark:text-gray-400 truncate max-w-[140px]">@{user.username}</p>
                            </div>
                          </div>
                        </Table.Cell>
                        <Table.Cell className="text-gray-600 dark:text-gray-300 max-w-[180px]">
                          <p className="truncate" title={user.email}>{user.email}</p>
                        </Table.Cell>
                        <Table.Cell>
                          <Dropdown
                            label=""
                            dismissOnClick={true}
                            renderTrigger={() => (
                              <button
                                type="button"
                                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full"
                                aria-label={isSelf ? 'Role actions unavailable for your account' : `Open role actions for ${user.email}`}
                                disabled={isSelf}
                              >
                                <HiDotsVertical className={`w-5 h-5 ${isSelf ? 'text-gray-300' : 'text-gray-500'}`} />
                              </button>
                            )}
                          >
                            <Dropdown.Header>
                              <span className="block text-sm font-semibold">Change Role</span>
                            </Dropdown.Header>
                            <Dropdown.Item icon={FaUser} onClick={() => openRoleModal(user, 'READER')} disabled={isSelf}>
                              Set as User
                            </Dropdown.Item>
                            <Dropdown.Item icon={FaChalkboardTeacher} onClick={() => openRoleModal(user, 'MENTOR')} disabled={isSelf}>
                              Set as Instructor
                            </Dropdown.Item>
                            <Dropdown.Item icon={FaUserShield} onClick={() => openRoleModal(user, 'ADMIN')} disabled={isSelf}>
                              Set as Admin
                            </Dropdown.Item>
                            <Dropdown.Divider />
                            <Dropdown.Item
                              className="text-red-600"
                              onClick={() => { setShowModal(true); setUserIdToDelete(userId); }}
                              disabled={isSelf}
                            >
                              Delete User
                            </Dropdown.Item>
                          </Dropdown>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table>
            </div>
          ) : (
            <p className="px-6 py-4 text-sm text-gray-400 dark:text-gray-500">No {title.toLowerCase()} found.</p>
          ))}
        </div>
      ))}

      {showMore && (
        <div className="p-4 text-center bg-white dark:bg-gray-800 rounded-lg shadow mb-6">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">More users available — load them to populate sections.</p>
          <Button
            onClick={handleShowMore}
            color="light"
            className="text-teal-600 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Load More Users'}
          </Button>
        </div>
      )}

      {users.length === 0 && !loading && (
        <div className="p-4 text-center text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 rounded-lg shadow">
          No users found
        </div>
      )}

      {/* ── Delete Confirmation Modal ── */}
      <Modal show={showModal} onClose={() => setShowModal(false)} popup size="md">
        <Modal.Header>Delete User</Modal.Header>
        <Modal.Body>
          <div className="text-center">
            <HiOutlineExclamationCircle className="h-14 w-14 text-gray-400 dark:text-gray-200 mb-4 mx-auto" />
            <h3 className="mb-5 text-lg text-gray-500 dark:text-gray-400">
              Are you sure you want to delete this user?
            </h3>
            <p className="mb-5 text-sm text-gray-400 dark:text-gray-300">
              This action cannot be undone and will permanently delete the user account.
            </p>
            <div className="flex justify-center gap-4">
              <Button color="failure" onClick={handleDeleteUser}>
                Yes, I'm sure
              </Button>
              <Button color="gray" onClick={() => setShowModal(false)}>
                No, cancel
              </Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>

      {/* ── Role Change Confirmation Modal ── */}
      <Modal show={showRoleModal} onClose={() => setShowRoleModal(false)} popup size="md">
        <Modal.Header>Change User Role</Modal.Header>
        <Modal.Body>
          <div className="text-center">
            <FaUserShield className="h-14 w-14 text-blue-500 mb-4 mx-auto" />
            <h3 className="mb-3 text-lg font-semibold text-gray-900 dark:text-white">
              Change User Role
            </h3>
            <p className="mb-5 text-gray-500 dark:text-gray-400">
              Are you sure you want to change <span className="font-semibold">{roleChangeInfo.userName}</span>'s role to{' '}
              <Badge color={
                roleChangeInfo.newRole === 'ADMIN' ? 'failure' : 
                roleChangeInfo.newRole === 'MENTOR' ? 'warning' : 'gray'
              } className="inline">
                {roleChangeInfo.newRole === 'MENTOR' ? 'Instructor' : roleChangeInfo.newRole}
              </Badge>?
            </p>
            {roleChangeInfo.newRole === 'ADMIN' && (
              <p className="mb-5 text-sm text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-900/20 p-3 rounded-lg">
                ⚠️ This will grant full administrative access to the platform.
              </p>
            )}
            <div className="flex justify-center gap-4">
              <Button color="blue" onClick={handleRoleChange}>
                Yes, change role
              </Button>
              <Button color="gray" onClick={() => setShowRoleModal(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>
    </div>
  );
}