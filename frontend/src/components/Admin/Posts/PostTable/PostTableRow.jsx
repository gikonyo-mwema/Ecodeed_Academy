/**
 * PostTableRow — one post in the admin table.
 *
 * Actions: View (opens the live page; for unpublished posts, the staff
 * preview), Edit, Archive / Restore, Delete.
 *
 * @component
 */

import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { Table } from 'flowbite-react';
import { FiEdit2, FiEye } from 'react-icons/fi';

const LOGO_FALLBACK = 'https://res.cloudinary.com/dcrubaesi/image/upload/v1737333837/ECODEED_COLORED_LOGO_wj2yy8.png';

const STATUS_STYLES = {
  published: 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300',
  draft: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  scheduled: 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300',
  archived: 'bg-red-100 text-red-600 dark:bg-red-900 dark:text-red-300',
};

function StatusBadge({ post }) {
  const status = post.status || 'draft';
  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={`inline-flex w-fit items-center px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
          STATUS_STYLES[status] || STATUS_STYLES.draft
        }`}
      >
        {status}
      </span>
      {status === 'scheduled' && post.scheduled_for && (
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {new Date(post.scheduled_for).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
      )}
    </div>
  );
}

StatusBadge.propTypes = { post: PropTypes.object.isRequired };

function Thumbnail({ src, title }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="w-20 h-12 bg-gray-50 dark:bg-gray-700 rounded-md overflow-hidden flex items-center justify-center">
        <img src={LOGO_FALLBACK} alt="" className="w-12 h-auto object-contain opacity-60" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="w-20 h-12 bg-gray-100 dark:bg-gray-700 rounded-md overflow-hidden relative">
      <img
        src={src}
        alt={title || 'Post thumbnail'}
        className="absolute inset-0 w-full h-full object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

Thumbnail.propTypes = { src: PropTypes.string, title: PropTypes.string };

export default function PostTableRow({ post, busy, onEdit, onDelete, onArchive, onRestore }) {
  const archived = post.status === 'archived';
  return (
    <Table.Row className="bg-white dark:border-gray-700 dark:bg-gray-800">
      <Table.Cell className="whitespace-nowrap">
        <time dateTime={post.updatedAt}>{new Date(post.updatedAt).toLocaleDateString()}</time>
      </Table.Cell>
      <Table.Cell>
        <Thumbnail src={post.thumbnail || post.image} title={post.title} />
      </Table.Cell>
      <Table.Cell className="font-medium text-gray-900 dark:text-white min-w-[12rem]">
        <Link to={`/post/${post.slug}`} className="hover:underline">
          {post.title}
        </Link>
      </Table.Cell>
      <Table.Cell>{post.category_detail?.name || '—'}</Table.Cell>
      <Table.Cell>
        <StatusBadge post={post} />
      </Table.Cell>
      <Table.Cell>
        <span className="flex items-center gap-1 text-gray-600 dark:text-gray-300 tabular-nums">
          <FiEye className="w-3.5 h-3.5" aria-hidden="true" />
          {(post.views ?? 0).toLocaleString()}
        </span>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium">
          <Link to={`/post/${post.slug}`} className="text-gray-600 dark:text-gray-300 hover:underline">
            {post.status === 'published' ? 'View' : 'Preview'}
          </Link>
          <button type="button" onClick={() => onEdit(post)} className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1">
            <FiEdit2 aria-hidden="true" /> Edit
          </button>
          {archived ? (
            <button type="button" onClick={() => onRestore(post)} disabled={busy} className="text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50">
              {busy ? 'Restoring…' : 'Restore to drafts'}
            </button>
          ) : (
            <button type="button" onClick={() => onArchive(post)} disabled={busy} className="text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-50">
              {busy ? 'Archiving…' : 'Archive'}
            </button>
          )}
          <button type="button" onClick={() => onDelete(post)} className="text-red-600 dark:text-red-400 hover:underline">
            Delete
          </button>
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

PostTableRow.propTypes = {
  post: PropTypes.object.isRequired,
  busy: PropTypes.bool,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onArchive: PropTypes.func.isRequired,
  onRestore: PropTypes.func.isRequired,
};
