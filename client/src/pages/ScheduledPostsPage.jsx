import React, { useEffect, useState } from 'react';
import { CalendarClock, XCircle, RefreshCw } from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { StatusBadge, CategoryBadge } from '../components/StatusBadge';
import { TableSkeleton } from '../components/SkeletonLoader';

export default function ScheduledPostsPage() {
  const { isAdmin } = useAuth();
  const { pushToast, lastMessageEvent } = useSocket();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadPosts = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/scheduled-posts');
      setPosts(data.scheduledPosts || []);
    } catch (err) {
      pushToast({ title: 'Failed loading schedule', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosts();
  }, [lastMessageEvent]);

  const handleCancel = async (id) => {
    if (!window.confirm('Cancel this scheduled post?')) return;
    try {
      await api.post(`/scheduled-posts/${id}/cancel`);
      pushToast({ title: 'Scheduled post cancelled', severity: 'warning' });
      await loadPosts();
    } catch (err) {
      pushToast({ title: 'Cancel failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Scheduled Posts</h1>
          <p className="text-sm text-slate-500">
            Explicitly approved notices queued for automated publishing at their scheduled timestamps.
          </p>
        </div>
        <button type="button" onClick={loadPosts} className="btn-secondary text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loading ? (
        <TableSkeleton />
      ) : posts.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-2">
          <CalendarClock className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-500">No scheduled posts yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((p) => (
            <div key={p._id} className="glass-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={p.status === 'scheduled' ? 'Scheduled' : p.status} />
                  {p.message?.category && <CategoryBadge category={p.message.category} />}
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    Approved v{p.approvedContentVersion}
                  </span>
                </div>
                <p className="font-semibold text-sm truncate">
                  {p.message?.aiResult?.title || p.message?.finalCaption?.slice(0, 70) || 'Scheduled Notice'}
                </p>
                <p className="text-xs text-slate-500">
                  Destination: <strong>{p.destinationChannel?.name || 'N/A'}</strong> • Scheduled For:{' '}
                  <strong>{new Date(p.scheduledFor).toLocaleString()}</strong> • Created by:{' '}
                  {p.createdBy?.name || 'Admin'}
                </p>
                {p.failureReason && <p className="text-xs text-rose-600">{p.failureReason}</p>}
              </div>

              {isAdmin && p.status === 'scheduled' && (
                <button
                  type="button"
                  onClick={() => handleCancel(p._id)}
                  className="btn-danger text-xs shrink-0"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel Schedule
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
