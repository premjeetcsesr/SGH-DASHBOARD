import React, { useEffect, useState } from 'react';
import {
  Plus,
  Send,
  Edit3,
  Trash2,
  ShieldCheck,
  ExternalLink,
  History,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { CategoryBadge } from '../components/StatusBadge';
import { TableSkeleton } from '../components/SkeletonLoader';

const CATEGORIES = ['BTEUP', 'AKTU', 'Diploma Job', 'Internship', 'Scholarship', 'Admission', 'General Update'];

const EMPTY_FORM = {
  name: '',
  channelUrl: '',
  channelId: '',
  category: 'BTEUP',
  description: '',
  customPrompt: '',
  brandingHeader: '',
  brandingFooter: '📚 Study Group Hub | https://www.studygrouphub.in',
  preferredLanguage: 'Hinglish',
  publishingEnabled: true,
};

export default function DestinationChannelsPage() {
  const { isSuperAdmin, isAdmin } = useAuth();
  const { pushToast } = useSocket();

  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState('');
  const [historyDrawer, setHistoryDrawer] = useState({ open: false, channel: null, logs: [] });

  const loadChannels = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/destination-channels');
      setChannels(data.channels || []);
    } catch (err) {
      pushToast({ title: 'Load failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChannels();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (ch) => {
    setEditingId(ch._id);
    setForm({
      name: ch.name || '',
      channelUrl: ch.channelUrl || '',
      channelId: ch.channelId || '',
      category: ch.category || 'General Update',
      description: ch.description || '',
      customPrompt: ch.customPrompt || '',
      brandingHeader: ch.brandingHeader || '',
      brandingFooter: ch.brandingFooter || '',
      preferredLanguage: ch.preferredLanguage || 'Hinglish',
      publishingEnabled: Boolean(ch.publishingEnabled),
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await api.patch(`/destination-channels/${editingId}`, form);
        pushToast({ title: 'Destination channel updated', severity: 'success' });
      } else {
        await api.post('/destination-channels', form);
        pushToast({ title: 'Destination channel created', severity: 'success' });
      }
      setModalOpen(false);
      await loadChannels();
    } catch (err) {
      pushToast({ title: 'Save failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyPermission = async (ch) => {
    setVerifyingId(ch._id);
    try {
      const { data } = await api.post('/whatsapp/verify-permission', {
        channelIdOrUrl: ch.channelId || ch.channelUrl,
        destinationChannelId: ch._id,
      });
      pushToast({
        title: data.verification?.canPublish ? 'Publishing Permission Verified' : 'Read-Only / Unverified',
        body: data.verification?.reason,
        severity: data.verification?.canPublish ? 'success' : 'warning',
      });
      await loadChannels();
    } catch (err) {
      pushToast({ title: 'Permission check failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setVerifyingId('');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this destination channel?')) return;
    try {
      await api.delete(`/destination-channels/${id}`);
      pushToast({ title: 'Destination deleted', severity: 'warning' });
      await loadChannels();
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const openHistory = async (ch) => {
    try {
      const { data } = await api.get(`/destination-channels/${ch._id}/history`);
      setHistoryDrawer({ open: true, channel: ch, logs: data.logs || [] });
    } catch (err) {
      pushToast({ title: 'Failed loading history', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Destination Channels</h1>
          <p className="text-sm text-slate-500">
            Configure target Study Group Hub WhatsApp Channels, custom AI prompts, branding, and publishing permissions.
          </p>
        </div>
        {isSuperAdmin && (
          <button type="button" onClick={openCreate} className="btn-primary self-start sm:self-auto">
            <Plus className="w-4 h-4" /> Add Destination Channel
          </button>
        )}
      </div>

      {loading ? (
        <TableSkeleton />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {channels.map((ch) => (
            <div key={ch._id} className="glass-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Send className="w-4 h-4 text-sgh-600 shrink-0" />
                    <h3 className="font-bold text-base truncate">{ch.name}</h3>
                  </div>
                  <a
                    href={ch.channelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-sgh-600 hover:underline inline-flex items-center gap-1 mt-1 truncate max-w-full"
                  >
                    {ch.channelUrl} <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
                <CategoryBadge category={ch.category} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-slate-500">Language</p>
                  <p className="font-semibold mt-0.5">{ch.preferredLanguage}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-slate-500">Published</p>
                  <p className="font-semibold mt-0.5">{ch.totalPublishedCount || 0} notices</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-slate-500">Safety Mode</p>
                  <p className="font-semibold mt-0.5 flex items-center gap-1 text-emerald-600">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ban-Safe Manual
                  </p>
                </div>
              </div>

              {ch.brandingFooter && (
                <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-950/40 p-2.5 rounded-xl">
                  <strong>Footer:</strong> {ch.brandingFooter}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <a
                  href={ch.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-xs py-1.5 px-3"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open Channel
                </a>
                <button
                  type="button"
                  onClick={() => openHistory(ch)}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  <History className="w-3.5 h-3.5" /> History
                </button>
                {isSuperAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEdit(ch)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ch._id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 ml-auto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl glass-card bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {editingId ? 'Edit Destination Channel' : 'Add Destination Channel'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Channel Name *</label>
                <input
                  required
                  className="input-field"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  className="input-field"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">WhatsApp Channel URL *</label>
              <input
                required
                type="url"
                className="input-field"
                value={form.channelUrl}
                onChange={(e) => setForm({ ...form, channelUrl: e.target.value })}
                placeholder="https://whatsapp.com/channel/..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Preferred Language</label>
                <select
                  className="input-field"
                  value={form.preferredLanguage}
                  onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}
                >
                  <option value="Hinglish">Hinglish</option>
                  <option value="Hindi">Hindi</option>
                  <option value="English">English</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Channel JID (Optional)</label>
                <input
                  className="input-field"
                  value={form.channelId}
                  onChange={(e) => setForm({ ...form, channelId: e.target.value })}
                  placeholder="Auto-filled on verify"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Branding Footer</label>
              <input
                className="input-field"
                value={form.brandingFooter}
                onChange={(e) => setForm({ ...form, brandingFooter: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Custom AI Prompt Override (Optional)</label>
              <textarea
                rows={3}
                className="input-field"
                value={form.customPrompt}
                onChange={(e) => setForm({ ...form, customPrompt: e.target.value })}
                placeholder="Extra Gemini instructions specific to this channel..."
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={form.publishingEnabled}
                onChange={(e) => setForm({ ...form, publishingEnabled: e.target.checked })}
              />
              Publishing enabled for this destination channel
            </label>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving...' : 'Save Destination'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Drawer */}
      {historyDrawer.open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 h-full p-6 flex flex-col shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold">Publishing History — {historyDrawer.channel?.name}</h3>
              <button type="button" onClick={() => setHistoryDrawer({ open: false, channel: null, logs: [] })}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {historyDrawer.logs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No publishing attempts recorded yet.</p>
              ) : (
                historyDrawer.logs.map((log) => (
                  <div key={log._id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span className="uppercase">{log.status} ({log.mode})</span>
                      <span>v{log.contentVersion}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 line-clamp-2">{log.captionSnapshot}</p>
                    <p className="text-[11px] text-slate-400">
                      By {log.initiatedBy?.name || 'System'} • {new Date(log.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
