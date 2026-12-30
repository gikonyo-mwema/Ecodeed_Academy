/**
 * Comments — one blog comment (plus its replies) and the shared comment form.
 *
 * Comment content is PLAIN TEXT: it is rendered as text (React escapes it),
 * with line breaks preserved. Never render it as HTML.
 *
 * Exports:
 *   default Comment     — a comment with like / reply / edit / delete actions.
 *                         Top-level comments render their replies (one level).
 *   CommentForm         — textarea + counter + submit, used for new comments,
 *                         replies and edits.
 *   COMMENT_MAX_LENGTH  — must match the backend limit (comments/views.py).
 *
 * Edit/Delete show for the comment's author and for admins; the backend
 * enforces the same rule.
 *
 * @component
 */
import { useState } from 'react';
import PropTypes from 'prop-types';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { FaThumbsUp } from 'react-icons/fa';
import { useSelector } from 'react-redux';
import { Button, Textarea } from 'flowbite-react';
import { apiFetch } from '../utils/api';

dayjs.extend(relativeTime);

export const COMMENT_MAX_LENGTH = 2000;

const DEFAULT_AVATAR =
  'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png';

// ---------------------------------------------------------------------------
// Shared form: new comment, reply, or edit
// ---------------------------------------------------------------------------
export function CommentForm({
  initialValue = '',
  placeholder = 'Add a comment…',
  submitLabel = 'Post Comment',
  rows = 4,
  autoFocus = false,
  onSubmit,
  onCancel,
}) {
  const [text, setText] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const remaining = COMMENT_MAX_LENGTH - text.length;
  const isEmpty = !text.trim();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isEmpty || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(text.trim());
      setText('');
    } catch (err) {
      setError(err.message || 'Your comment could not be saved. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <Textarea
        placeholder={placeholder}
        rows={rows}
        maxLength={COMMENT_MAX_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus={autoFocus}
        aria-label={placeholder}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className={`text-xs ${remaining < 100 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}
          aria-live="polite"
        >
          {remaining.toLocaleString()} characters left
        </p>
        <div className="flex gap-2">
          {onCancel && (
            <Button type="button" size="sm" color="gray" onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            className="!bg-brand-green hover:!bg-brand-green/90 !text-white !border-0 !font-semibold"
            disabled={isEmpty || submitting}
            isProcessing={submitting}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>
      )}
    </form>
  );
}

CommentForm.propTypes = {
  initialValue: PropTypes.string,
  placeholder: PropTypes.string,
  submitLabel: PropTypes.string,
  rows: PropTypes.number,
  autoFocus: PropTypes.bool,
  onSubmit: PropTypes.func.isRequired,
  onCancel: PropTypes.func,
};

// ---------------------------------------------------------------------------
// A single comment
// ---------------------------------------------------------------------------
export default function Comment({ comment, onLike, onEdit, onDelete, onReply }) {
  // Public payloads carry only a display name — never the email
  const user = comment.user || {};
  const authorName = user.displayName
    || `${user.firstName || ''} ${user.lastName || ''}`.trim()
    || 'Ecodeed member';
  const { currentUser } = useSelector((state) => state.user);
  const [isEditing, setIsEditing] = useState(false);
  const [isReplying, setIsReplying] = useState(false);

  const isReply = Boolean(comment.parentId);
  const canManage = currentUser && (currentUser._id === comment.userId || currentUser.isAdmin);
  const liked = Boolean(currentUser && comment.likedByMe);
  const likes = comment.numberOfLikes || 0;

  const saveEdit = async (text) => {
    const updated = await apiFetch(`/api/v1/comments/editComment/${comment._id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text }),
    });
    setIsEditing(false);
    onEdit(updated);
  };

  const sendReply = async (text) => {
    await onReply(comment, text);
    setIsReplying(false);
  };

  return (
    <div className={`flex gap-3 text-sm ${isReply ? 'pt-4' : 'p-4 border-b border-gray-200 dark:border-gray-700'}`}>
      <img
        className={`${isReply ? 'w-8 h-8' : 'w-10 h-10'} rounded-full bg-gray-200 object-cover flex-shrink-0`}
        src={user.profilePicture || DEFAULT_AVATAR} referrerPolicy="no-referrer"
        alt=""
        onError={(e) => { e.target.src = DEFAULT_AVATAR; }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 mb-1">
          <span className="font-semibold text-gray-900 dark:text-gray-100 text-xs">{authorName}</span>
          <time dateTime={comment.createdAt} className="text-gray-500 dark:text-gray-400 text-xs">
            {dayjs(comment.createdAt).fromNow()}
          </time>
          {comment.is_edited && (
            <span className="text-gray-400 dark:text-gray-500 text-xs">(edited)</span>
          )}
        </div>

        {isEditing ? (
          <CommentForm
            initialValue={comment.content}
            submitLabel="Save"
            rows={3}
            autoFocus
            onSubmit={saveEdit}
            onCancel={() => setIsEditing(false)}
          />
        ) : (
          <>
            <p className="text-gray-700 dark:text-gray-300 whitespace-pre-line break-words">
              {comment.content}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-gray-500 dark:text-gray-400">
              <button
                type="button"
                onClick={() => onLike(comment)}
                className={`flex items-center gap-1 hover:text-blue-500 ${liked ? 'text-blue-500' : ''}`}
                aria-pressed={liked}
                aria-label={liked ? 'Unlike comment' : 'Like comment'}
              >
                <FaThumbsUp className="text-sm" />
                {likes > 0 && <span>{likes} {likes === 1 ? 'like' : 'likes'}</span>}
              </button>
              {!isReply && onReply && (
                <button
                  type="button"
                  onClick={() => setIsReplying((v) => !v)}
                  className="hover:text-blue-500"
                  aria-expanded={isReplying}
                >
                  Reply
                </button>
              )}
              {canManage && (
                <>
                  <button type="button" onClick={() => setIsEditing(true)} className="hover:text-blue-500">
                    Edit
                  </button>
                  <button type="button" onClick={() => onDelete(comment)} className="hover:text-red-500">
                    Delete
                  </button>
                </>
              )}
            </div>
          </>
        )}

        {isReplying && (
          <div className="mt-3">
            <CommentForm
              placeholder={`Reply to ${authorName}…`}
              submitLabel="Reply"
              rows={2}
              autoFocus
              onSubmit={sendReply}
              onCancel={() => setIsReplying(false)}
            />
          </div>
        )}

        {!isReply && comment.replies?.length > 0 && (
          <div className="mt-2 pl-4 border-l-2 border-gray-200 dark:border-gray-700">
            {comment.replies.map((reply) => (
              <Comment
                key={reply._id}
                comment={reply}
                onLike={onLike}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

Comment.propTypes = {
  comment: PropTypes.shape({
    _id: PropTypes.number.isRequired,
    content: PropTypes.string,
    createdAt: PropTypes.string,
    is_edited: PropTypes.bool,
    likedByMe: PropTypes.bool,
    numberOfLikes: PropTypes.number,
    parentId: PropTypes.number,
    userId: PropTypes.number,
    user: PropTypes.object,
    replies: PropTypes.array,
  }).isRequired,
  onLike: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onReply: PropTypes.func,
};
