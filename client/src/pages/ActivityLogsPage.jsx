import React, { useEffect, useState, useCallback } from 'react';
import { ScrollText, RefreshCw, Search } from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { TableSkeleton } from '../components/SkeletonLoader';

export default function ActivityLogsPage() {
  const { pushToast } = useSocket();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');
  const [severity, setSeverity] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (actionFilter.trim()) params.set('action', actionFilter.trim());
      if (severity) params.set('severity', severity);
      const { data } = await api.get(`/activity-logs?${params.toString()}`);
      setLogs(data.logs || []);
    } catch (err) {
      pushToast({ title: 'Failed loading logs', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  }, [actionFilter, severity, pushToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ScrollText className="w-6 h-6 text-sgh-600" /> Activity & Audit Logs
          </h1>
          <p className="text-sm text-slate-500">
            Immutable security trail of admin logins, approvals, edits, invalidations, emergency stops, and publishing attempts.
          </p>
        </div>
        <button type="button" onClick={loadLogs} className="btn-secondary text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="glass-card p-3.5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g., message.approved, emergency_stop, auth.login)..."
            className="input-field pl-10"
          />
        </div>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="input-field sm:w-44"
        >
          <option value="">All Severities</option>
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="critical">Critical</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={8} />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Resource</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No activity logs recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold">{l.actorName}</p>
                      <p className="text-[11px] text-slate-500">{l.actorRole}</p>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-sgh-700 dark:text-sgh-300">
                      {l.action}
                    </td>
                    <td className="py-3 px-4">
                      {l.resourceType} {l.resourceId ? `#${l.resourceId.slice(-6)}` : ''}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold uppercase text-[10px] ${
                          l.severity === 'critical'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                            : l.severity === 'warning'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {l.severity}
                      </span>
                    </td>
                    <td className="py-3 px-4 max-w-xs truncate font-mono text-[11px] text-slate-500">
                      {JSON.stringify(l.details || {})}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
