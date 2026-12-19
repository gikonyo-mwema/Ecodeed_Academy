/**
 * Dashboard Comments Moderation (admin only)
 *
 * Status tabs (All / Pending / Approved / Spam / Rejected) with server-side
 * counts, per-row Approve / Spam / Reject / Delete, and bulk moderation of
 * selected rows. Each comment links to its post.
 *
 * Endpoints:
 *   GET    /api/v1/comments/getComments?status=&startIndex=&limit=
 *   PATCH  /api/v1/comments/comments/{id}/moderate/   { status }
 *   POST   /api/v1/comments/comments/moderate-bulk/   { ids, status }
 *   DELETE /api/v1/comments/deleteComment/{id}
 *
 * @component
 * @author Gikonyo Mwema
 */

import { Table, Modal, Button, Badge, Checkbox } from 'flowbite-react';
import { Link } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { HiOutlineExclamationCircle } from 'react-icons/hi';
import { apiFetch } from '../../../utils/api';

const PAGE_SIZE = 20;

const TABS = [
  { key: 'all',      label: 'All' },
  { key: 'pending',  label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'spam',     label: 'Spam' },
  { key: 'rejected', label: 'Rejected' },
];

const STATUS_BADGE = {
  pending: 'warning',
  approved: 'success',
  spam: 'failure',
  rejected: 'gray',
};

const ACTIONS = [
  { status: 'approved', label: 'Approve' },
  { status: 'spam',     label: 'Spam' },
  { status: 'rejected', label: 'Reject' },
];

export default function DashComments() {
  const { currentUser } = useSelector((state) => state.user);
  const [tab, setTab] = useState('all');
  const [comments, setComments] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({});
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [deleteId, setDeleteId] = useState(null);

  /**
   * Load one page of comments for the current tab.
   * @param {number} startIndex - 0 for a fresh list, comments.length to load more
   */
  const fetchComments = useCallback(async (startIndex = 0) => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ startIndex, limit: PAGE_SIZE });
      if (tab !== 'all') params.set('status', tab);
      const data = await apiFetch(`/api/v1/comments/getComments?${params.toString()}`);
      setComments(prev => (startIndex === 0 ? data.comments : [...prev, ...data.comments]));
      setTotal(data.totalComments);
      setCounts(data.statusCounts || {});
      if (startIndex === 0) setSelected(new Set());
    } catch (err) {
      setError(err.message || 'Failed to load comments');
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    if (currentUser?.isAdmin) fetchComments(0);
  }, [currentUser?.isAdmin, fetchComments]);

  const moderate = async (ids, status) => {
    try {
      setBusy(true);
      setError(null);
      if (ids.length === 1) {
        await apiFetch(`/api/v1/comments/comments/${ids[0]}/moderate/`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
      } else {
        await apiFetch('/api/v1/comments/comments/moderate-bulk/', {
          method: 'POST',
          body: JSON.stringify({ ids, status }),
        });
      }
      await fetchComments(0); // moderated rows may leave this tab; counts change
    } catch (err) {
      setError(err.message || 'Could not update the comment.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    const id = deleteId;
    setDeleteId(null);
    try {
      setError(null);
      await apiFetch(`/api/v1/comments/deleteComment/${id}`, { method: 'DELETE' });
      await fetchComments(0);
    } catch (err) {
      setError(err.message || 'Could not delete the comment.');
    }
  };

  const toggle = (id) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allSelected = comments.length > 0 && comments.every(c => selected.has(c.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(comments.map(c => c.id)));

  if (!currentUser?.isAdmin) {
    return <p className="p-4 text-center text-red-500">You must be an admin to moderate comments.</p>;
  }

  return (
    <div className="p-3 mx-auto max-w-7xl space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Comments</h1>

      {/* ── Status tabs ── */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
        {TABS.map(({ key, label }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              className={`px-4 py-2 rounded-lg shadow text-sm transition-colors ${
                active
                  ? 'bg-teal-600 text-white'
                  : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {label} <span className="font-semibold">{counts[key] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200 text-sm">{error}</div>
      )}

      {/* ── Bulk actions ── */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-gray-100 dark:bg-gray-700">
          <span className="text-sm text-gray-700 dark:text-gray-200">{selected.size} selected</span>
          {ACTIONS.map(({ status, label }) => (
            <Button key={status} size="xs" color="light" disabled={busy} onClick={() => moderate([...selected], status)}>
              {label}
            </Button>
          ))}
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
        <Table hoverable>
          <Table.Head>
            <Table.HeadCell className="w-8">
              <Checkbox checked={allSelected} onChange={toggleAll} aria-label="Select all comments on this page" />
            </Table.HeadCell>
            <Table.HeadCell>Date</Table.HeadCell>
            <Table.HeadCell>Comment</Table.HeadCell>
            <Table.HeadCell>Author</Table.HeadCell>
            <Table.HeadCell>Post</Table.HeadCell>
            <Table.HeadCell>Status</Table.HeadCell>
            <Table.HeadCell>Actions</Table.HeadCell>
          </Table.Head>
          <Table.Body className="divide-y">
            {comments.map((comment) => (
              <Table.Row key={comment.id} className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <Table.Cell>
                  <Checkbox
                    checked={selected.has(comment.id)}
                    onChange={() => toggle(comment.id)}
                    aria-label="Select comment"
                  />
                </Table.Cell>
                <Table.Cell className="whitespace-nowrap">{new Date(comment.createdAt).toLocaleDateString()}</Table.Cell>
                <Table.Cell className="max-w-sm">
                  <p className="line-clamp-3 text-gray-800 dark:text-gray-200">{comment.content}</p>
                  {comment.numberOfLikes > 0 && (
                    <p className="text-xs text-gray-500 mt-1">{comment.numberOfLikes} likes</p>
                  )}
                </Table.Cell>
                <Table.Cell className="whitespace-nowrap">{comment.user?.displayName || 'Ecodeed member'}</Table.Cell>
                <Table.Cell className="max-w-[200px]">
                  {comment.postSlug ? (
                    <Link to={`/post/${comment.postSlug}`} className="text-teal-600 hover:underline line-clamp-2" target="_blank" rel="noopener noreferrer">
                      {comment.postTitle}
                    </Link>
                  ) : '—'}
                </Table.Cell>
                <Table.Cell>
                  <Badge color={STATUS_BADGE[comment.status] || 'gray'} className="w-fit capitalize">{comment.status}</Badge>
                </Table.Cell>
                <Table.Cell>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {ACTIONS.filter(a => a.status !== comment.status).map(({ status, label }) => (
                      <button
                        key={status}
                        type="button"
                        disabled={busy}
                        onClick={() => moderate([comment.id], status)}
                        className="font-medium text-teal-600 hover:underline disabled:opacity-50"
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDeleteId(comment.id)}
                      className="font-medium text-red-500 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>

        {loading && <p className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">Loading comments...</p>}
        {!loading && !error && comments.length === 0 && (
          <p className="px-6 py-6 text-sm text-gray-500 dark:text-gray-400">
            {tab === 'pending' ? 'Nothing waiting for moderation.' : 'No comments here.'}
          </p>
        )}
      </div>

      {!loading && comments.length < total && (
        <div className="text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Showing {comments.length} of {total}</p>
          <Button color="light" className="mx-auto" onClick={() => fetchComments(comments.length)}>Show more</Button>
        </div>
      )}

      <Modal show={deleteId !== null} onClose={() => setDeleteId(null)} popup size="md">
        <Modal.Header />
        <Modal.Body>
          <div className="text-center">
            <HiOutlineExclamationCircle className="h-14 w-14 text-gray-400 dark:text-gray-200 mb-4 mx-auto" />
            <h3 className="mb-5 text-lg text-gray-500 dark:text-gray-400">
              Delete this comment permanently? Marking it as spam or rejecting it hides it but keeps a record.
            </h3>
            <div className="flex justify-center gap-4">
              <Button color="failure" onClick={handleDelete}>Delete</Button>
              <Button color="gray" onClick={() => setDeleteId(null)}>Cancel</Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>
    </div>
  );
}
