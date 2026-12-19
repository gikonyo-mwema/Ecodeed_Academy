/**
 * DeletePostModal — confirm permanently deleting a post (names the post,
 * and offers Archive as the reversible alternative).
 *
 * @component
 */

import PropTypes from 'prop-types';
import { Modal, Button } from 'flowbite-react';
import { HiOutlineExclamationCircle } from 'react-icons/hi';

export default function DeletePostModal({ post, deleting, onClose, onConfirm, onArchiveInstead }) {
  return (
    <Modal show={Boolean(post)} onClose={onClose} popup size="md">
      <Modal.Header />
      <Modal.Body>
        <div className="text-center">
          <HiOutlineExclamationCircle className="h-14 w-14 text-gray-400 dark:text-gray-200 mb-4 mx-auto" />
          <h3 className="mb-2 text-lg text-gray-700 dark:text-gray-200">
            Delete &ldquo;{post?.title || 'this post'}&rdquo;?
          </h3>
          <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">
            This permanently removes the post and its comments.
            {post?.status !== 'archived' && ' To hide it from readers but keep it, archive it instead.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button color="failure" onClick={onConfirm} isProcessing={deleting} disabled={deleting}>
              Delete permanently
            </Button>
            {post && post.status !== 'archived' && (
              <Button color="light" onClick={() => onArchiveInstead(post)} disabled={deleting}>
                Archive instead
              </Button>
            )}
            <Button color="gray" onClick={onClose} disabled={deleting}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal.Body>
    </Modal>
  );
}

DeletePostModal.propTypes = {
  post: PropTypes.shape({ id: PropTypes.number, title: PropTypes.string, status: PropTypes.string }),
  deleting: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
  onArchiveInstead: PropTypes.func.isRequired,
};
