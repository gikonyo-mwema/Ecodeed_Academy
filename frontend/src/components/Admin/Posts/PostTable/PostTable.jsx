/**
 * PostTable — admin posts table with "Show more".
 *
 * @component
 */

import PropTypes from 'prop-types';
import { Table, Button, Spinner } from 'flowbite-react';
import PostTableHeader from './PostTableHeader';
import PostTableRow from './PostTableRow';

export default function PostTable({
  posts, loading, showMore, onShowMore, onEdit, onDelete, onArchive, onRestore, busyId, emptyMessage,
}) {
  if (loading && posts.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <Spinner size="xl" />
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <p className="text-lg text-gray-500 dark:text-gray-400">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <Table hoverable className="shadow-md">
          <PostTableHeader />
          <Table.Body className="divide-y">
            {posts.map((post) => (
              <PostTableRow
                key={post.id}
                post={post}
                busy={busyId === post.id}
                onEdit={onEdit}
                onDelete={onDelete}
                onArchive={onArchive}
                onRestore={onRestore}
              />
            ))}
          </Table.Body>
        </Table>
      </div>

      {showMore && (
        <div className="flex justify-center mt-4">
          <Button
            outline
            className="bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white border-0 focus:ring-4 focus:ring-brand-green/25"
            onClick={onShowMore}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Show More'}
          </Button>
        </div>
      )}
    </>
  );
}

PostTable.propTypes = {
  posts: PropTypes.array.isRequired,
  loading: PropTypes.bool,
  showMore: PropTypes.bool,
  onShowMore: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onArchive: PropTypes.func.isRequired,
  onRestore: PropTypes.func.isRequired,
  busyId: PropTypes.number,
  emptyMessage: PropTypes.string,
};
