import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  AlertTriangle,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  Eye,
  Trash2,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  StatusBadge,
  CategoryBadge,
  PriorityBadge,
  VerificationBadge,
  ALL_CATEGORIES,
} from './StatusBadge';
import { TableSkeleton } from './SkeletonLoader';
import MessageReviewModal from './MessageReviewModal';

const CATEGORIES = ['', ...ALL_CATEGORIES];

export default function MessageQueueView({
  title,
  subtitle,
  statusFilter = '',
  headerActions = null,
  emptyMessage = 'No messages found in this queue.',
  renderRowExtra = null,
  refreshTrigger = 0,
}) {
  const { isAdmin, isSuperAdmin } = useAuth();
  const { lastMessageEvent, pushToast } = useSocket();
  const [messages, setMessages] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [selectedId, setSelectedId] = useState(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      if (category) params.set('category', category);
      if (search.trim()) params.set('search', search.trim());

      const [msgRes, dstRes] = await Promise.all([
        api.get(`/messages?${params.toString()}`),
        api.get('/destination-channels'),
      ]);
      setMessages(msgRes.data.messages || []);
      setPagination(msgRes.data.pagination || { page: 1, totalPages: 1, total: 0 });
      setDestinations(dstRes.data.channels || []);
    } catch (err) {
      pushToast({ title: 'Failed loading messages', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, category, search, page, pushToast]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages, lastMessageEvent, refreshTrigger]);

  const handleDeleteMessage = async (m) => {
    const label = m.aiResult?.title || 'this notice';
    if (!window.confirm(`Delete "${label}" permanently?`)) return;
    try {
      await api.delete(`/messages/${m._id}`);
      pushToast({ title: 'Notice Deleted', body: label, severity: 'warning' });
      loadMessages();
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerActions}
          <button type="button" onClick={loadMessages} className="btn-secondary text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-card p-3.5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search notice title, caption, source channel..."
            className="input-field pl-10"
          />
        </div>
        <select
          value={category}
          onChange={(e) => {
            setPage(1);
            setCategory(e.target.value);
          }}
          className="input-field sm:w-48"
        >
          <option value="">All Categories</option>
          {CATEGORIES.filter(Boolean).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {/* List */}
      {loading ? (
        <TableSkeleton rows={5} />
      ) : messages.length === 0 ? (
        <div className="glass-card p-12 text-center text-sm text-slate-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((m) => (
            <div
              key={m._id}
              className="glass-card p-4 sm:p-5 hover:border-sgh-400/60 transition space-y-3"
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={m.status} />
                    <CategoryBadge category={m.category} />
                    {m.aiResult?.priority && m.aiResult.priority !== 'NORMAL' && (
                      <PriorityBadge priority={m.aiResult.priority} />
                    )}
                    {m.aiResult?.educationalBoard && m.aiResult.educationalBoard !== 'UNKNOWN' && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                        {m.aiResult.educationalBoard}
                      </span>
                    )}
                    {m.aiResult?.targetAudience && m.aiResult.targetAudience !== 'Unknown' && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/70">
                        🎓 {m.aiResult.targetAudience}
                      </span>
                    )}
                    {(m.aiResult?.eligibleBranches || []).slice(0, 4).map((branch, bi) => (
                      <span
                        key={bi}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70"
                      >
                        {branch}
                      </span>
                    ))}
                    {m.aiResult?.isExpired === true && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                        EXPIRED
                      </span>
                    )}
                    {m.aiResult?.verificationStatus === 'SUSPICIOUS' && (
                      <VerificationBadge status="SUSPICIOUS" />
                    )}
                    {m.attachments?.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        <Paperclip className="w-3 h-3" /> {m.attachments.length} file(s)
                      </span>
                    )}
                    {m.aiResult?.warnings?.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-medium">
                        <AlertTriangle className="w-3 h-3" /> {m.aiResult.warnings.length} warning(s)
                      </span>
                    )}
                    {m.publishingMode && m.publishingMode !== 'none' && (
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">
                        {m.publishingMode === 'manual_fallback' ? 'Manual Fallback' : 'Automated'}
                      </span>
                    )}
                  </div>

                  <h3 className="font-bold text-sm sm:text-base truncate">
                    {m.aiResult?.title || m.originalText?.slice(0, 80) || 'Educational Notice'}
                  </h3>

                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 whitespace-pre-line">
                    {m.finalCaption || m.originalText || m.originalCaption || '(Attachment only)'}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
                    <span>Source: <strong>{m.sourceChannelName}</strong></span>
                    {m.selectedDestination && (
                      <span>Destination: <strong>{m.selectedDestination.name}</strong></span>
                    )}
                    <span>Detected: {new Date(m.createdAt).toLocaleString()}</span>
                    {m.approvedBy && <span>Approved by: {m.approvedBy.name}</span>}
                    {m.rejectionReason && (
                      <span className="text-rose-600 dark:text-rose-400">
                        Reason: {m.rejectionReason}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {renderRowExtra && renderRowExtra(m, loadMessages)}
                  <button
                    type="button"
                    onClick={() => setSelectedId(m._id)}
                    className="btn-primary text-xs"
                  >
                    <Eye className="w-3.5 h-3.5" /> Review & Actions
                  </button>
                  {(m.status === 'Draft' || (isAdmin && m.status !== 'Published') || isSuperAdmin) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteMessage(m)}
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/70 transition"
                      title="Delete Notice"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {selectedId && (
        <MessageReviewModal
          messageId={selectedId}
          destinations={destinations}
          onClose={() => setSelectedId(null)}
          onUpdated={loadMessages}
        />
      )}
    </div>
  );
}
