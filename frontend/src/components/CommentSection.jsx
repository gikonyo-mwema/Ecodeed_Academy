/**
 * CommentSection — the comments area under a blog post.
 *
 * Loads approved comments 20 at a time (each with its approved replies,
 * one level deep) from GET /api/v1/comments/getPostComments/{postId}?page=N,
 * and lets signed-in readers comment, reply, like, and edit/delete their
 * own comments.
 *
 * Endpoints:
 *   POST   /api/v1/comments/create             {content, postId, parentId?}
 *   PUT    /api/v1/comments/likeComment/{id}
 *   PUT    /api/v1/comments/editComment/{id}   (in Comments.jsx)
 *   DELETE /api/v1/comments/deleteComment/{id}
 *
 * Signed-out readers get a Sign In link that returns them to this post.
 *
 * @component
 * @example
 *   <CommentSection postId={post._id} />
 */
import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, Modal } from 'flowbite-react';
import { useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { HiOutlineExclamationCircle } from 'react-icons/hi';
import Comment, { CommentForm } from './Comments';
import { apiFetch } from '../utils/api';

const PAGE_SIZE = 20;

/** Apply `fn` to the comment with `id`, wherever it sits in the tree. */
function updateInTree(list, id, fn) {
  return list.map((c) => {
    if (c._id === id) return fn(c);
    if (c.replies?.some((r) => r._id === id)) {
      return { ...c, replies: c.replies.map((r) => (r._id === id ? fn(r) : r)) };
    }
    return c;
  });
}

/** Remove the comment with `id` (a top-level comment takes its replies with it). */
function removeFromTree(list, id) {
  return list
    .filter((c) => c._id !== id)
    .map((c) => (c.replies?.some((r) => r._id === id)
      ? { ...c, replies: c.replies.filter((r) => r._id !== id) }
      : c));
}

export default function CommentSection({ postId }) {
  const { currentUser } = useSelector((state) => state.user);
  const location = useLocation();
  const navigate = useNavigate();
  const [comments, setComments] = useState([]);
  const [threadCount, setThreadCount] = useState(0); // top-level comments on the server
  const [nextPage, setNextPage] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Sign-in that comes back to this post afterwards
  const signInPath = `/sign-in?redirect=${encodeURIComponent(location.pathname + location.search)}`;
  const requireSignIn = useCallback(() => {
    if (currentUser) return false;
    navigate(signInPath);
    return true;
  }, [currentUser, navigate, signInPath]);

  const loadPage = useCallback(async (page) => {
    const data = await apiFetch(
      `/api/v1/comments/getPostComments/${postId}?page=${page}&page_size=${PAGE_SIZE}`,
    );
    return {
      results: data.results || [],
      count: data.count || 0,
      next: data.next ? page + 1 : null,
    };
  }, [postId]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setComments([]);
    loadPage(1)
      .then(({ results, count, next }) => {
        if (cancelled) return;
        setComments(results);
        setThreadCount(count);
        setNextPage(next);
      })
      .catch(() => { if (!cancelled) setLoadError('Comments could not be loaded. Refresh the page to try again.'); });
    return () => { cancelled = true; };
  }, [loadPage]);

  const loadMore = async () => {
    if (!nextPage || loadingMore) return;
    setLoadingMore(true);
    setActionError(null);
    try {
      const { results, count, next } = await loadPage(nextPage);
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c._id));
        return [...prev, ...results.filter((c) => !seen.has(c._id))];
      });
      setThreadCount(count);
      setNextPage(next);
    } catch {
      setActionError('More comments could not be loaded. Please try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  const loadedReplies = comments.reduce((n, c) => n + (c.replies?.length || 0), 0);
  const totalCount = threadCount + loadedReplies;

  // ---- actions ------------------------------------------------------------
  const createComment = async (content, parentId = null) => {
    const data = await apiFetch('/api/v1/comments/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, postId, ...(parentId ? { parentId } : {}) }),
    });
    if (data.parentId) {
      setComments((prev) => updateInTree(prev, data.parentId, (parent) => ({
        ...parent,
        replies: [...(parent.replies || []), data],
      })));
    } else {
      setComments((prev) => [data, ...prev]);
      setThreadCount((n) => n + 1);
    }
  };

  const handleReply = (parent, content) => createComment(content, parent._id);

  const handleLike = async (comment) => {
    if (requireSignIn()) return;
    setActionError(null);
    try {
      const data = await apiFetch(`/api/v1/comments/likeComment/${comment._id}`, { method: 'PUT' });
      // Keep the existing replies list; the like response describes one comment
      setComments((prev) => updateInTree(prev, comment._id, (c) => ({
        ...c, likedByMe: data.likedByMe, numberOfLikes: data.numberOfLikes,
      })));
    } catch (error) {
      setActionError(error.message || 'Your like could not be saved. Please try again.');
    }
  };

  const handleEdit = (updated) => {
    setComments((prev) => updateInTree(prev, updated._id, (c) => ({
      ...c, content: updated.content, is_edited: updated.is_edited, updatedAt: updated.updatedAt,
    })));
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      await apiFetch(`/api/v1/comments/deleteComment/${toDelete._id}`, { method: 'DELETE' });
      setComments((prev) => removeFromTree(prev, toDelete._id));
      if (!toDelete.parentId) setThreadCount((n) => Math.max(0, n - 1));
      setToDelete(null);
    } catch (error) {
      setActionError(error.message || 'The comment could not be deleted. Please try again.');
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const deletingThread = toDelete && !toDelete.parentId && toDelete.replies?.length > 0;

  return (
    <section className="w-full p-4 lg:p-6" aria-labelledby="comments-heading">
      <h2 id="comments-heading" className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2 mb-4">
        Comments
        {totalCount > 0 && (
          <span className="text-sm font-bold text-brand-green dark:text-brand-yellow bg-brand-green/10 dark:bg-brand-green/20 rounded-full px-2.5 py-0.5">
            {totalCount}
          </span>
        )}
      </h2>

      {currentUser ? (
        <div className="border-2 border-brand-green/30 dark:border-brand-green/50 rounded-lg p-4 bg-white dark:bg-brand-blue/30">
          <div className="flex items-center gap-2 mb-3 text-gray-500 dark:text-gray-400 text-xs">
            <span>Commenting as</span>
            {currentUser.profilePicture && (
              <img className="h-5 w-5 object-cover rounded-full" src={currentUser.profilePicture} referrerPolicy="no-referrer" alt="" />
            )}
            <Link to="/dashboard?tab=profile" className="text-cyan-600 dark:text-cyan-400 hover:underline">
              {`${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'your profile'}
            </Link>
          </div>
          <CommentForm onSubmit={(content) => createComment(content)} />
        </div>
      ) : (
        <p className="text-sm text-gray-600 dark:text-gray-300 my-4">
          <Link className="text-blue-600 dark:text-blue-400 font-medium hover:underline" to={signInPath}>
            Sign in
          </Link>{' '}
          to join the conversation.
        </p>
      )}

      {actionError && (
        <Alert color="failure" className="mt-4" onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {loadError ? (
        <p className="text-sm my-8 text-red-600 dark:text-red-400 text-center" role="alert">{loadError}</p>
      ) : comments.length === 0 ? (
        <p className="text-sm my-8 text-gray-500 dark:text-gray-400 text-center py-8">
          No comments yet. Be the first to share your thoughts.
        </p>
      ) : (
        <div className="mt-6">
          {comments.map((comment) => (
            <Comment
              key={comment._id}
              comment={comment}
              onLike={handleLike}
              onEdit={handleEdit}
              onDelete={setToDelete}
              onReply={currentUser ? handleReply : undefined}
            />
          ))}
          {nextPage && (
            <div className="flex justify-center mt-4">
              <Button color="light" size="sm" onClick={loadMore} isProcessing={loadingMore} disabled={loadingMore}>
                Show more comments
              </Button>
            </div>
          )}
        </div>
      )}

      <Modal show={Boolean(toDelete)} onClose={() => setToDelete(null)} popup size="md">
        <Modal.Header />
        <Modal.Body>
          <div className="text-center">
            <HiOutlineExclamationCircle className="h-14 w-14 text-gray-400 dark:text-gray-200 mb-4 mx-auto" />
            <h3 className="mb-2 text-lg text-gray-600 dark:text-gray-300">Delete this comment?</h3>
            {deletingThread && (
              <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
                Its {toDelete.replies.length} {toDelete.replies.length === 1 ? 'reply' : 'replies'} will be deleted too.
              </p>
            )}
            <div className="flex justify-center gap-4 mt-4">
              <Button color="failure" onClick={confirmDelete} isProcessing={deleting} disabled={deleting}>
                Delete
              </Button>
              <Button color="gray" onClick={() => setToDelete(null)} disabled={deleting}>
                Cancel
              </Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>
    </section>
  );
}

CommentSection.propTypes = {
  postId: PropTypes.number.isRequired,
};
