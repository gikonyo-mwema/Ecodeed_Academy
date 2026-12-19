/**
 * DashPosts — the admin "Manage Posts" tab.
 *
 * - Status tabs (All / Published / Drafts / Scheduled / Archived) with counts
 * - Search by title, excerpt, content or tag
 * - Most recently edited first
 * - Row actions: View (live page, or staff preview for unpublished posts),
 *   Edit, Archive / Restore, Delete (confirmation names the post)
 *
 * Create and Edit open the full editor (PostEditorPage).
 *
 * @component
 */

import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { Button, TextInput } from 'flowbite-react';
import { FiSearch } from 'react-icons/fi';
import PostTable from './PostTable/PostTable';
import DeletePostModal from './PostModals/DeletePostModal';
import AlertMessage from './PostModals/AlertMessage';
import usePostFetch from './hooks/usePostFetch';
import usePostActions from './hooks/usePostActions';

const STATUS_TABS = [
  { value: '', label: 'All', countKey: 'all' },
  { value: 'published', label: 'Published', countKey: 'published' },
  { value: 'draft', label: 'Drafts', countKey: 'draft' },
  { value: 'scheduled', label: 'Scheduled', countKey: 'scheduled' },
  { value: 'archived', label: 'Archived', countKey: 'archived' },
];

export default function DashPosts() {
  const { currentUser } = useSelector((state) => state.user);
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Debounce typing so each keystroke doesn't hit the API
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const {
    userPosts,
    loading,
    showMore,
    error: fetchError,
    statusCounts,
    handleShowMore,
    fetchPosts,
    removePost,
    updatePost,
    clearError: clearFetchError,
  } = usePostFetch(currentUser, { status, search });

  const actions = usePostActions({
    onDeleted: removePost,
    onUpdated: updatePost,
    // Refresh tab counts after any change
    onChanged: fetchPosts,
  });

  const error = fetchError || actions.actionError;

  return (
    <div className="p-3 max-w-6xl mx-auto min-h-screen">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <h1 className="text-2xl font-semibold">Manage Posts</h1>
        <Button
          className="bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white border-0 focus:ring-4 focus:ring-brand-green/25"
          onClick={() => navigate('/create-post')}
        >
          Create New Post
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter posts by status">
          {STATUS_TABS.map((tab) => {
            const active = status === tab.value;
            const count = statusCounts?.[tab.countKey];
            return (
              <button
                key={tab.countKey}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatus(tab.value)}
                className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                  active
                    ? 'bg-brand-green text-white border-brand-green'
                    : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-brand-green'
                }`}
              >
                {tab.label}
                {count !== undefined && <span className="ml-1.5 tabular-nums opacity-80">{count}</span>}
              </button>
            );
          })}
        </div>
        <TextInput
          id="post-search"
          type="search"
          icon={FiSearch}
          placeholder="Search posts…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          aria-label="Search posts"
          className="w-full sm:w-64"
        />
      </div>

      {error && (
        <AlertMessage
          message={error}
          onDismiss={() => { clearFetchError(); actions.clearActionError(); }}
        />
      )}

      <PostTable
        posts={userPosts}
        loading={loading}
        showMore={showMore}
        onShowMore={handleShowMore}
        onEdit={(post) => navigate(`/update-post/${post.id}`)}
        onDelete={actions.requestDelete}
        onArchive={actions.archive}
        onRestore={actions.restore}
        busyId={actions.busyId}
        emptyMessage={search || status ? 'No posts match these filters.' : 'You have no posts yet.'}
      />

      <DeletePostModal
        post={actions.postToDelete}
        deleting={actions.deleting}
        onClose={actions.cancelDelete}
        onConfirm={actions.confirmDelete}
        onArchiveInstead={(post) => { actions.cancelDelete(); actions.archive(post); }}
      />
    </div>
  );
}
