/**
 * usePostFetch — admin posts list with filters and "Show more".
 *
 * GET /api/v1/posts/?showAll=1&sort=updated_at&order=desc&startIndex=…&limit=…
 *     [&status=draft|published|scheduled|archived][&searchTerm=…]
 *
 * - Most recently edited first, so new drafts appear at the top.
 * - Changing `status` or `search` starts again from page 1.
 * - `statusCounts` (from the API) feeds the status tabs.
 *
 * @hook
 * @param {object} currentUser - signed-in user (fetches only for admins)
 * @param {{status?: string, search?: string}} filters
 * @returns {{ userPosts, loading, showMore, error, statusCounts, handleShowMore,
 *             fetchPosts, removePost, updatePost, clearError }}
 */

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../../../utils/api';

const PAGE_SIZE = 10;

export default function usePostFetch(currentUser, { status = '', search = '' } = {}) {
  const [userPosts, setUserPosts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [page, setPage] = useState(1);
  const [statusCounts, setStatusCounts] = useState(null);
  const [error, setError] = useState(null);

  // New filters → back to the first page
  useEffect(() => { setPage(1); }, [status, search]);

  const fetchPosts = useCallback(async () => {
    if (!currentUser?.isAdmin) return;

    setLoading(true);
    try {
      const params = new URLSearchParams({
        startIndex: String((page - 1) * PAGE_SIZE),
        limit: String(PAGE_SIZE),
        sort: 'updated_at',
        order: 'desc',
        showAll: '1',
      });
      if (status) params.set('status', status);
      if (search.trim()) params.set('searchTerm', search.trim());

      const data = await apiFetch(`/api/v1/posts/?${params.toString()}`);
      setError(null);

      const newPosts = data.posts || [];
      setUserPosts((prev) => {
        if (page === 1) return newPosts;
        const existingIds = new Set(prev.map((p) => p.id));
        return [...prev, ...newPosts.filter((p) => !existingIds.has(p.id))];
      });
      setShowMore(Boolean(data.pagination?.hasNextPage));
      if (data.statusCounts) setStatusCounts(data.statusCounts);
    } catch (err) {
      setError(err.message || 'Posts could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [currentUser, page, status, search]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  // Drop a deleted post from every loaded page (re-fetching only the
  // current page would leave it visible after "Show more").
  const removePost = useCallback((postId) => {
    setUserPosts((prev) => prev.filter((p) => p.id !== postId));
  }, []);

  // Replace one row after an update; drop it if it no longer matches the tab
  const updatePost = useCallback((updated) => {
    setUserPosts((prev) => (status && updated.status !== status
      ? prev.filter((p) => p.id !== updated.id)
      : prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))));
  }, [status]);

  const clearError = useCallback(() => setError(null), []);
  const handleShowMore = useCallback(() => setPage((p) => p + 1), []);

  return {
    userPosts,
    loading,
    showMore,
    error,
    statusCounts,
    handleShowMore,
    fetchPosts,
    removePost,
    updatePost,
    clearError,
  };
}
