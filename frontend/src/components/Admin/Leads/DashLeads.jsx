import React, { useEffect, useState } from 'react';
import { HiDownload, HiMail, HiPhone, HiRefresh, HiSearch } from 'react-icons/hi';
import { apiFetch } from '../../../utils/api';

const STATUS_LABELS = {
  pending: 'Pending',
  contacted: 'Contacted',
  interested: 'Interested',
  converted: 'Converted',
  not_interested: 'Not interested',
};

const STATUS_STYLES = {
  pending: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200',
  contacted: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  interested: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
  converted: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  not_interested: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
};

const getResults = (data) => (Array.isArray(data) ? data : data?.results || []);

export default function DashLeads() {
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [page, setPage] = useState(1);
  const [pageInfo, setPageInfo] = useState({ count: 0, next: null, previous: null });
  const [stats, setStats] = useState({ total: 0, pending: 0, contacted: 0, converted: 0 });

  const fetchLeads = async (pageNumber = page) => {
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams({ page: pageNumber });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('conversion_status', statusFilter);
      const data = await apiFetch(`/api/v1/leads/?${params.toString()}`);
      setLeads(getResults(data));
      setPageInfo({ count: data.count || 0, next: data.next, previous: data.previous });
      try {
        const statsData = await apiFetch('/api/v1/leads/stats/');
        setStats(statsData);
      } catch (statsError) {
        // Keep the lead table usable if summary cards are temporarily unavailable.
        setStats({ total: data.count || 0, pending: 0, contacted: 0, converted: 0 });
        console.warn('Lead summary unavailable:', statsError.message);
      }
    } catch (requestError) {
      setError(requestError.message || 'Unable to load leads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads(page);
  }, [page, search, statusFilter]);

  const filteredLeads = leads;

  const counts = stats;

  const updateLead = async (lead, action) => {
    try {
      setUpdatingId(lead.id);
      const updatedLead = await apiFetch(`/api/v1/leads/${lead.id}/${action}/`, { method: 'POST' });
      setLeads((currentLeads) => currentLeads.map((item) => item.id === lead.id ? updatedLead : item));
    } catch (requestError) {
      setError(requestError.message || 'Unable to update this lead.');
    } finally {
      setUpdatingId(null);
    }
  };

  // Server-side export: every lead matching the current search/status, not just this page.
  const exportCsv = async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('conversion_status', statusFilter);
      const csv = await apiFetch(`/api/v1/leads/export/?${params.toString()}`, { responseType: 'text' });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ecodeed-leads.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.message || 'Unable to export leads.');
    }
  };

  // A new search or filter always starts from page 1 (page 3 may not exist for it).
  const handleSearchChange = (event) => {
    setSearch(event.target.value);
    setPage(1);
  };
  const handleStatusChange = (event) => {
    setStatusFilter(event.target.value);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-green dark:text-brand-yellow">Sales pipeline</p>
          <h1 className="mt-1 text-2xl font-bold text-brand-blue dark:text-white">Course leads</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Manage students who asked to hear when a course becomes available.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => fetchLeads(page)} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"><HiRefresh /> Refresh</button>
          <button type="button" onClick={exportCsv} disabled={!pageInfo.count} className="inline-flex items-center gap-2 rounded-lg bg-brand-green px-3 py-2 text-sm font-semibold text-white hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-50"><HiDownload /> Export CSV</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Total leads', counts.total, 'text-brand-blue dark:text-white'], ['Pending', counts.pending, 'text-yellow-600 dark:text-yellow-300'], ['Contacted', counts.contacted, 'text-blue-600 dark:text-blue-300'], ['Converted', counts.converted, 'text-green-600 dark:text-green-300']].map(([label, value, color]) => (
          <div key={label} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"><p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p><p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p></div>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="relative flex-1"><HiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={search} onChange={handleSearchChange} placeholder="Search email, phone, or course" className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-10 pr-3 text-sm outline-none focus:border-brand-green focus:ring-2 focus:ring-brand-green/20 dark:border-gray-600 dark:bg-gray-700 dark:text-white" /></div>
          <select value={statusFilter} onChange={handleStatusChange} className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"><option value="all">All statuses</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </div>
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        <div className="overflow-x-auto">
          <table className="min-w-[850px] w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-700/50 dark:text-gray-300"><tr><th className="px-4 py-3">Lead</th><th className="px-4 py-3">Course</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Received</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {loading ? <tr><td colSpan="5" className="px-4 py-10 text-center text-gray-500">Loading leads...</td></tr> : filteredLeads.map((lead) => <tr key={lead.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/30"><td className="px-4 py-4"><div className="font-medium text-brand-blue dark:text-white">{lead.email}</div><div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{lead.phone}</div></td><td className="max-w-[240px] px-4 py-4 text-gray-700 dark:text-gray-200">{lead.course_title || lead.course_slug || 'Course interest'}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[lead.conversion_status] || STATUS_STYLES.pending}`}>{STATUS_LABELS[lead.conversion_status] || lead.conversion_status}</span></td><td className="whitespace-nowrap px-4 py-4 text-gray-500 dark:text-gray-400">{new Date(lead.created_at).toLocaleDateString()}</td><td className="px-4 py-4 text-right"><div className="flex justify-end gap-2">{lead.conversion_status === 'pending' && <button type="button" disabled={updatingId === lead.id} onClick={() => updateLead(lead, 'mark_contacted')} className="rounded-lg border border-brand-green px-2.5 py-1.5 text-xs font-semibold text-brand-green hover:bg-brand-green hover:text-white disabled:opacity-50">Mark contacted</button>}{lead.conversion_status !== 'converted' && <button type="button" disabled={updatingId === lead.id} onClick={() => updateLead(lead, 'mark_converted')} className="rounded-lg bg-brand-green px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-blue disabled:opacity-50">Convert</button>}<a href={`mailto:${lead.email}`} className="inline-flex items-center rounded-lg border border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700" aria-label={`Email ${lead.email}`}><HiMail /></a><a href={`tel:${lead.phone}`} className="inline-flex items-center rounded-lg border border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700" aria-label={`Call ${lead.phone}`}><HiPhone /></a></div></td></tr>)}
              {!loading && !filteredLeads.length && <tr><td colSpan="5" className="px-4 py-10 text-center text-gray-500 dark:text-gray-400">No leads match your filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm dark:border-gray-700">
          <span className="text-gray-500 dark:text-gray-400">{pageInfo.count} total leads</span>
          <div className="flex gap-2">
            <button type="button" disabled={!pageInfo.previous || loading} onClick={() => setPage((currentPage) => currentPage - 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-600 dark:text-gray-200">Previous</button>
            <button type="button" disabled={!pageInfo.next || loading} onClick={() => setPage((currentPage) => currentPage + 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-600 dark:text-gray-200">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}
