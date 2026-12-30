/**
 * Dashboard Users Management (admin only)
 *
 * Server-driven list: search by name/email, filter by role, load 25 at a
 * time, and export every matching user as CSV. Role counts come from the
 * server, so they cover all users, not just the loaded page.
 *
 * Row actions: change role, deactivate/reactivate, delete. The backend
 * refuses changes to your own account and to site owners (superusers);
 * those rows show a label instead of actions.
 *
 * @component
 * @author Gikonyo Mwema
 */

import { Table, Modal, Button, Badge, Dropdown, TextInput } from 'flowbite-react';
import { useSelector } from 'react-redux';
import { HiOutlineExclamationCircle, HiDotsVertical, HiSearch } from 'react-icons/hi';
import { FaUserShield, FaChalkboardTeacher, FaUser, FaUserGraduate, FaDownload } from 'react-icons/fa';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../utils/api';

const PAGE_SIZE = 25;

const ROLES = [
  { key: 'all',         title: 'All users',   icon: null },
  { key: 'admins',      title: 'Admins',      icon: FaUserShield,        iconColor: 'text-red-500' },
  { key: 'instructors', title: 'Instructors', icon: FaChalkboardTeacher, iconColor: 'text-yellow-500' },
  { key: 'students',    title: 'Students',    icon: FaUserGraduate,      iconColor: 'text-green-500' },
  { key: 'readers',     title: 'Readers',     icon: FaUser,              iconColor: 'text-blue-400' },
];

/** Same precedence as the backend: admin > instructor > student > reader. */
const roleOf = (user) => {
  if (user.isAdmin) return { label: 'Admin', color: 'failure' };
  if (user.isInstructor) return { label: 'Instructor', color: 'warning' };
  if (user.hasEnrollments) return { label: 'Student', color: 'success' };
  return { label: 'Reader', color: 'gray' };
};

const formatDate = (dateString) => new Date(dateString).toLocaleDateString('en-US', {
  year: 'numeric', month: 'short', day: 'numeric',
});

export default function DashUsers() {
  const { currentUser } = useSelector((state) => state.user);

  const [users, setUsers] = useState([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [roleCounts, setRoleCounts] = useState({ admins: 0, instructors: 0, students: 0, readers: 0 });
  const [lastMonthUsers, setLastMonthUsers] = useState(0);
  const [role, setRole] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [userIdToDelete, setUserIdToDelete] = useState(null);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleChangeInfo, setRoleChangeInfo] = useState({ userId: null, newRole: null, userName: '' });

  const filterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (role !== 'all') params.set('role', role);
    return params;
  }, [search, role]);

  /**
   * Fetch one page of users for the current search/role.
   * @param {number} startIndex - 0 for a fresh list, users.length to load more
   */
  const fetchUsers = useCallback(async (startIndex = 0) => {
    try {
      setLoading(true);
      setError(null);
      const params = filterParams();
      params.set('startIndex', startIndex);
      params.set('limit', PAGE_SIZE);
      const data = await apiFetch(`/api/v1/auth/users/getUsers?${params.toString()}`);
      setUsers(prev => (startIndex === 0 ? data.users : [...prev, ...data.users]));
      setTotalUsers(data.totalUsers);
      setRoleCounts(data.roleCounts);
      setLastMonthUsers(data.lastMonthUsers);
    } catch (err) {
      console.error('Fetch error:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filterParams]);

  // Debounce typing so each keystroke doesn't hit the server.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (currentUser?.isAdmin) fetchUsers(0);
  }, [currentUser?.isAdmin, fetchUsers]);

  const replaceUser = (updated) => setUsers(prev => prev.map(u => (u.id === updated.id ? updated : u)));

  const handleDeleteUser = async () => {
    try {
      await apiFetch(`/api/v1/auth/users/delete/${userIdToDelete}`, { method: 'DELETE' });
      fetchUsers(0); // refresh counts and the list
    } catch (err) {
      console.error('Delete error:', err);
      setError(err.message);
    } finally {
      setShowModal(false);
      setUserIdToDelete(null);
    }
  };

  const handleRoleChange = async () => {
    try {
      const { userId, newRole } = roleChangeInfo;
      await apiFetch(`/api/v1/auth/users/updateRole/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ user_type: newRole }),
      });
      setShowRoleModal(false);
      setRoleChangeInfo({ userId: null, newRole: null, userName: '' });
      fetchUsers(0); // the user may move to a different role filter
    } catch (err) {
      console.error('Role change error:', err);
      setError(err.message);
    }
  };

  /**
   * Deactivate (blocks every sign-in, keeps all data) or reactivate a user.
   * @param {object} user - User object
   * @param {boolean} activate - true to reactivate, false to deactivate
   */
  const handleSetActive = async (user, activate) => {
    try {
      setError(null);
      const response = await apiFetch(`/api/v1/auth/users/setActive/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: activate }),
      });
      replaceUser(response.user);
    } catch (err) {
      console.error('Set active error:', err);
      setError(err.message);
    }
  };

  const openRoleModal = (user, newRole) => {
    setRoleChangeInfo({ userId: user.id, newRole, userName: user.email });
    setShowRoleModal(true);
  };

  // Server-side export so it covers every matching user, not just the loaded page.
  const exportCsv = async () => {
    try {
      const csv = await apiFetch(`/api/v1/auth/users/exportUsers?${filterParams().toString()}`, { responseType: 'text' });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${role === 'all' ? 'users' : role}-export.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Unable to export users.');
    }
  };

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
        <Button onClick={() => window.location.href = '/sign-in'}>
          Go to Sign In
        </Button>
      </div>
    );
  }

  const allCount = Object.values(roleCounts).reduce((sum, n) => sum + n, 0);

  return (
    <div className="p-4 mx-auto max-w-7xl">
      {/* ── Role filter (counts cover all users) ── */}
      <div className="flex flex-wrap items-center gap-2 mb-4" role="tablist" aria-label="Filter by role">
        {ROLES.map(({ key, title, icon: Icon, iconColor }) => {
          const count = key === 'all' ? allCount : roleCounts[key];
          const active = role === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setRole(key)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg shadow text-sm transition-colors ${
                active
                  ? 'bg-teal-600 text-white'
                  : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {Icon && <Icon className={`w-4 h-4 ${active ? 'text-white' : iconColor}`} />}
              <span className="font-semibold">{count}</span>
              <span>{title}</span>
            </button>
          );
        })}
        {lastMonthUsers > 0 && (
          <span className="ml-auto text-sm text-gray-500 dark:text-gray-400">+{lastMonthUsers} joined this month</span>
        )}
      </div>

      {/* ── Search and export ── */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex-1">
          <TextInput
            id="user-search"
            icon={HiSearch}
            placeholder="Search name or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <Button color="light" onClick={exportCsv} disabled={!totalUsers}>
          <FaDownload className="w-3.5 h-3.5 mr-2" />
          Export {totalUsers} as CSV
        </Button>
      </div>

      {error && (
        <div className="mb-4 p-4 bg-red-100 dark:bg-red-900 rounded-lg text-red-700 dark:text-red-100">
          {error}
        </div>
      )}

      {/* ── Users table ── */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
        <Table hoverable className="w-full">
          <Table.Head>
            <Table.HeadCell>Date Joined</Table.HeadCell>
            <Table.HeadCell>User</Table.HeadCell>
            <Table.HeadCell>Email</Table.HeadCell>
            <Table.HeadCell>Role</Table.HeadCell>
            <Table.HeadCell>Actions</Table.HeadCell>
          </Table.Head>
          <Table.Body className="divide-y">
            {users.map((user) => {
              const isSelf = user.id === currentUser.id;
              // The backend refuses changes to your own account and to site owners.
              const lockedLabel = isSelf ? 'You' : user.isSuperuser ? 'Site owner' : null;
              const isDeactivated = user.isActive === false;
              const userRole = roleOf(user);
              return (
                <Table.Row key={user.id} className={`bg-white dark:border-gray-700 dark:bg-gray-800 ${isDeactivated ? 'opacity-60' : ''}`}>
                  <Table.Cell className="whitespace-nowrap">{formatDate(user.createdAt)}</Table.Cell>
                  <Table.Cell>
                    <div className="flex items-center gap-3">
                      {user.profilePicture ? (
                        <img
                          src={user.profilePicture} referrerPolicy="no-referrer"
                          alt=""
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
                        <p className="font-medium text-gray-900 dark:text-white truncate max-w-[160px]">
                          {user.firstName || user.first_name} {user.lastName || user.last_name}
                        </p>
                        {isDeactivated && <Badge color="gray" size="xs" className="w-fit">Deactivated</Badge>}
                      </div>
                    </div>
                  </Table.Cell>
                  <Table.Cell className="text-gray-600 dark:text-gray-300 max-w-[220px]">
                    <p className="truncate" title={user.email}>{user.email}</p>
                  </Table.Cell>
                  <Table.Cell>
                    <Badge color={userRole.color} className="w-fit">{userRole.label}</Badge>
                  </Table.Cell>
                  <Table.Cell>
                    {lockedLabel ? (
                      <span className="text-xs text-gray-400 dark:text-gray-500">{lockedLabel}</span>
                    ) : (
                      <Dropdown
                        label=""
                        dismissOnClick={true}
                        renderTrigger={() => (
                          <button
                            type="button"
                            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full"
                            aria-label={`Open account actions for ${user.email}`}
                          >
                            <HiDotsVertical className="w-5 h-5 text-gray-500" />
                          </button>
                        )}
                      >
                        <Dropdown.Header>
                          <span className="block text-sm font-semibold">Change Role</span>
                        </Dropdown.Header>
                        {userRole.label !== 'Reader' && userRole.label !== 'Student' && (
                          <Dropdown.Item icon={FaUser} onClick={() => openRoleModal(user, 'READER')}>
                            Set as User
                          </Dropdown.Item>
                        )}
                        {userRole.label !== 'Instructor' && (
                          <Dropdown.Item icon={FaChalkboardTeacher} onClick={() => openRoleModal(user, 'MENTOR')}>
                            Set as Instructor
                          </Dropdown.Item>
                        )}
                        {userRole.label !== 'Admin' && (
                          <Dropdown.Item icon={FaUserShield} onClick={() => openRoleModal(user, 'ADMIN')}>
                            Set as Admin
                          </Dropdown.Item>
                        )}
                        <Dropdown.Divider />
                        <Dropdown.Item onClick={() => handleSetActive(user, isDeactivated)}>
                          {isDeactivated ? 'Reactivate Account' : 'Deactivate Account'}
                        </Dropdown.Item>
                        <Dropdown.Item
                          className="text-red-600"
                          onClick={() => { setShowModal(true); setUserIdToDelete(user.id); }}
                        >
                          Delete User
                        </Dropdown.Item>
                      </Dropdown>
                    )}
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table>

        {loading && (
          <p className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">Loading users...</p>
        )}
        {!loading && users.length === 0 && (
          <p className="px-6 py-6 text-sm text-gray-500 dark:text-gray-400">
            {search ? `No users match "${search}".` : 'No users in this group.'}
          </p>
        )}
      </div>

      {!loading && users.length < totalUsers && (
        <div className="p-4 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
            Showing {users.length} of {totalUsers}
          </p>
          <Button onClick={() => fetchUsers(users.length)} color="light" className="mx-auto">
            Load More Users
          </Button>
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
              This permanently removes the account and their course enrollments. Their posts and comments stay
              up under "Ecodeed member". To block someone without losing anything, deactivate the account instead.
            </p>
            <div className="flex justify-center gap-4">
              <Button color="failure" onClick={handleDeleteUser}>
                Yes, I&apos;m sure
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
            <p className="mb-5 text-gray-500 dark:text-gray-400">
              Change <span className="font-semibold">{roleChangeInfo.userName}</span>&apos;s role to{' '}
              <Badge color={
                roleChangeInfo.newRole === 'ADMIN' ? 'failure' :
                roleChangeInfo.newRole === 'MENTOR' ? 'warning' : 'gray'
              } className="inline">
                {roleChangeInfo.newRole === 'MENTOR' ? 'Instructor' : roleChangeInfo.newRole === 'READER' ? 'User' : 'Admin'}
              </Badge>?
            </p>
            {roleChangeInfo.newRole === 'ADMIN' && (
              <p className="mb-5 text-sm text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-900/20 p-3 rounded-lg">
                This will grant full administrative access to the platform.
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
