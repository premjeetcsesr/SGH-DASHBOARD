import React, { useState, useEffect } from 'react';
import { Plus, Upload, X } from 'lucide-react';
import MessageQueueView from '../components/MessageQueueView';
import api, { getErrorMessage } from '../services/api';
import { useSocket } from '../context/SocketContext';

export default function IncomingMessagesPage() {
  const { pushToast } = useSocket();
  const [modalOpen, setModalOpen] = useState(false);
  const [sources, setSources] = useState([]);
  const [sourceChannelId, setSourceChannelId] = useState('');
  const [sourceChannelName, setSourceChannelName] = useState('');
  const [originalText, setOriginalText] = useState('');
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    api
      .get('/feed-sources')
      .then(({ data }) => setSources(data.sources || []))
      .catch(() => {});
  }, []);

  const handleIngest = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const formData = new FormData();
      if (sourceChannelId) formData.append('sourceChannelId', sourceChannelId);
      if (sourceChannelName.trim()) formData.append('sourceChannelName', sourceChannelName.trim());
      formData.append('originalText', originalText);
      formData.append('runAiSync', 'true');
      for (const f of files) {
        formData.append('attachments', f);
      }

      const { data } = await api.post('/messages/ingest', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      pushToast({
        title: data.isDuplicate ? 'Duplicate Detected & Blocked' : 'Notice Ingested into Pipeline',
        body: data.isDuplicate
          ? 'Flagged in Duplicate Messages for admin review.'
          : 'Processed and queued in Pending Approvals.',
        severity: data.isDuplicate ? 'warning' : 'success',
      });
      setModalOpen(false);
      setOriginalText('');
      setSourceChannelName('');
      setFiles([]);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      pushToast({ title: 'Ingestion failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <MessageQueueView
        title="Incoming Messages"
        subtitle="All detected notices from Google Alerts, Gmail, Official Websites (BTEUP/AKTU/Jobs), and manual photo/PDF submissions."
        statusFilter=""
        refreshTrigger={refreshTick}
        emptyMessage="No incoming notices yet. Open Notice Sources Hub to scan official websites/feeds or upload a photo/PDF notice."
        headerActions={
          <button type="button" onClick={() => setModalOpen(true)} className="btn-primary text-xs">
            <Plus className="w-3.5 h-3.5" /> Submit Notice to Pipeline
          </button>
        }
      />

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleIngest}
            className="w-full max-w-lg glass-card bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Submit Educational Notice</h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Runs full deduplication (SHA-256, dHash, notice number, similarity) and Gemini AI captioning before entering Mandatory Pending Approval.
            </p>

            <div>
              <label className="block text-xs font-medium mb-1">Source Channel (Optional)</label>
              <select
                className="input-field"
                value={sourceChannelId}
                onChange={(e) => setSourceChannelId(e.target.value)}
              >
                <option value="">Manual / Custom Source</option>
                {sources.map((s) => (
                  <option key={s._id} value={s._id}>{s.name} ({s.category})</option>
                ))}
              </select>
            </div>

            {!sourceChannelId && (
              <div>
                <label className="block text-xs font-medium mb-1">Source Attribution Name</label>
                <input
                  className="input-field"
                  value={sourceChannelName}
                  onChange={(e) => setSourceChannelName(e.target.value)}
                  placeholder="e.g., BTEUP Official Website / AKTU Circular"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Notice Text / Caption</label>
              <textarea
                rows={5}
                className="input-field"
                value={originalText}
                onChange={(e) => setOriginalText(e.target.value)}
                placeholder="Paste official notice text, circular number, dates, links..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Notice Image or PDF Attachment (Optional)
              </label>
              <label className="flex items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs">
                <Upload className="w-4 h-4 text-sgh-600" />
                <span>
                  {files.length > 0
                    ? `${files.length} file(s) selected: ${files.map((f) => f.name).join(', ')}`
                    : 'Click to upload JPG, PNG, WEBP, or PDF (max 15MB)'}
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => setFiles(Array.from(e.target.files || []))}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (!originalText.trim() && files.length === 0)}
                className="btn-primary"
              >
                {submitting ? 'Processing with AI...' : 'Run Pipeline & Queue for Approval'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
