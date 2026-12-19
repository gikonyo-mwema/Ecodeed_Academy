/**
 * usePostActions — delete, archive and restore for the admin posts list.
 *
 *   DELETE /api/v1/posts/{id}/            (after the confirmation modal)
 *   PATCH  /api/v1/posts/{id}/ {status}   archive → 'archived', restore → 'draft'
 *
 * Archiving hides a post from readers but keeps it (and its comments), so
 * it's the reversible choice; delete is permanent.
 *
 * @hook
 * @param {{ onDeleted?: (id) => void, onUpdated?: (post) => void, onChanged?: () => void }} callbacks
 */

import { useState } from 'react';
import { apiFetch } from '../../../../utils/api';

export default function usePostActions({ onDeleted, onUpdated, onChanged } = {}) {
  const [postToDelete, setPostToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const confirmDelete = async () => {
    if (!postToDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      await apiFetch(`/api/v1/posts/${postToDelete.id}/`, { method: 'DELETE' });
      onDeleted?.(postToDelete.id);
      onChanged?.();
      setPostToDelete(null);
    } catch (error) {
      setActionError(error.message || 'The post could not be deleted.');
      setPostToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const setStatus = async (post, status) => {
    setBusyId(post.id);
    setActionError(null);
    try {
      const updated = await apiFetch(`/api/v1/posts/${post.id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      onUpdated?.(updated);
      onChanged?.();
    } catch (error) {
      setActionError(error.message || 'The post could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  return {
    postToDelete,
    requestDelete: setPostToDelete,
    cancelDelete: () => setPostToDelete(null),
    confirmDelete,
    deleting,
    archive: (post) => setStatus(post, 'archived'),
    restore: (post) => setStatus(post, 'draft'),
    busyId,
    actionError,
    clearActionError: () => setActionError(null),
  };
}
