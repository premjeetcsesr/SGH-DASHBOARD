import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  CheckCircle2,
  Sparkles,
  CalendarClock,
  XCircle,
  Save,
  Copy,
  Download,
  Eye,
  AlertTriangle,
  ExternalLink,
  Send,
  ShieldAlert,
  FileText,
  RefreshCw,
} from 'lucide-react';
import api, { getErrorMessage, downloadProtectedMedia } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  StatusBadge,
  CategoryBadge,
  PriorityBadge,
  VerificationBadge,
  ALL_CATEGORIES,
} from './StatusBadge';

const CATEGORIES = ALL_CATEGORIES;

export default function MessageReviewModal({ messageId, destinations = [], onClose, onUpdated }) {
  const { isAdmin, isModerator } = useAuth();
  const { pushToast } = useSocket();

  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('General Update');
  const [destinationId, setDestinationId] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [showOriginalModal, setShowOriginalModal] = useState(false);
  const [showScheduleBox, setShowScheduleBox] = useState(false);
  const [scheduleDateTime, setScheduleDateTime] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [manualFallbackInfo, setManualFallbackInfo] = useState(null);
  const [regenLang, setRegenLang] = useState('Hinglish');

  const loadDetail = async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/messages/${messageId}`);
      setDetail(data);
      const m = data.message;
      setCaption(m.finalCaption || m.aiResult?.generatedCaption || m.originalText || '');
      setCategory(m.category || 'General Update');
      setDestinationId(m.selectedDestination?._id || destinations[0]?._id || '');
    } catch (err) {
      pushToast({ title: 'Failed to load notice', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (messageId) loadDetail();
  }, [messageId]);

  if (!messageId) return null;

  const msg = detail?.message;

  const handleSaveEdit = async (saveAsDraft = false) => {
    setBusyAction(saveAsDraft ? 'draft' : 'edit');
    try {
      const { data } = await api.patch(`/messages/${messageId}`, {
        finalCaption: caption,
        selectedDestination: destinationId || null,
        category,
        saveAsDraft,
      });
      pushToast({
        title: data.approvalInvalidated
          ? 'Saved — Previous Approval Invalidated'
          : saveAsDraft
          ? 'Saved as Draft'
          : 'Caption Updated',
        body: data.approvalInvalidated
          ? 'Because content changed, fresh admin approval is now required before publishing.'
          : 'Changes saved successfully.',
        severity: data.approvalInvalidated ? 'warning' : 'success',
      });
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Update failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSubmitDraft = async () => {
    setBusyAction('submit-draft');
    try {
      await api.post(`/messages/${messageId}/submit-draft`);
      pushToast({
        title: 'Submitted for Admin Approval',
        body: 'Message moved to Pending Approval queue.',
        severity: 'success',
      });
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Submit failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleApproveAndPrepareCopy = async () => {
    setBusyAction('approve-prepare');
    try {
      const { data } = await api.post(`/messages/${messageId}/approve`, {
        destinationChannelId: destinationId,
        autoGenerateCaption: !caption.trim() || !msg?.aiResult?.generatedCaption,
        ensureChannelLink: true,
        language: regenLang,
        notes: 'Approved with Gemini AI caption + destination channel link ready to copy',
      });
      const readyText = data.message?.finalCaption || caption;
      setCaption(readyText);
      if (readyText) {
        await navigator.clipboard.writeText(readyText).catch(() => {});
      }
      pushToast({
        title: 'Approved + Caption & Channel Link Copied!',
        body: 'Ready to paste directly into your destination WhatsApp Channel.',
        severity: 'success',
      });
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Approve failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleRegenerateAI = async () => {
    setBusyAction('regenerate');
    try {
      await api.post(`/messages/${messageId}/regenerate-ai`, {
        destinationChannelId: destinationId || undefined,
        language: regenLang,
      });
      pushToast({
        title: 'AI Caption Regenerated',
        body: 'Review the updated Gemini caption before approving.',
        severity: 'info',
      });
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Gemini regeneration failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleApproveAndPublish = async () => {
    setBusyAction('approve-publish');
    setManualFallbackInfo(null);
    try {
      // Save latest edits first if changed
      if (
        caption.trim() !== (msg?.finalCaption || '').trim() ||
        destinationId !== (msg?.selectedDestination?._id || '') ||
        category !== msg?.category
      ) {
        await api.patch(`/messages/${messageId}`, {
          finalCaption: caption,
          selectedDestination: destinationId || null,
          category,
          saveAsDraft: false,
        });
      }

      const { data } = await api.post(`/messages/${messageId}/approve-and-publish`, {
        destinationChannelId: destinationId,
        mode: 'manual_fallback',
      });
      pushToast({
        title: 'Approved & Marked Published!',
        body: 'Safe Semi-Automation publish recorded in audit logs & analytics.',
        severity: 'success',
      });
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({
        title: 'Publish Blocked / Failed',
        body: getErrorMessage(err),
        severity: 'error',
      });
      await loadDetail();
      onUpdated?.();
    } finally {
      setBusyAction('');
    }
  };

  const handleManualFallbackPublish = async () => {
    setBusyAction('manual-fallback');
    try {
      // Save latest caption/destination edits first if changed
      if (
        caption.trim() !== (msg?.finalCaption || '').trim() ||
        destinationId !== (msg?.selectedDestination?._id || '') ||
        category !== msg?.category
      ) {
        await api.patch(`/messages/${messageId}`, {
          finalCaption: caption,
          selectedDestination: destinationId || null,
          category,
          saveAsDraft: false,
        });
      }
      // Ensure approved first if not yet approved
      if (msg?.status !== 'Approved' && msg?.status !== 'Failed') {
        await api.post(`/messages/${messageId}/approve`, {
          destinationChannelId: destinationId,
          notes: 'Approved for safe semi-automated copy & manual WhatsApp channel posting',
        });
      }
      await api.post(`/messages/${messageId}/publish`, {
        mode: 'manual_fallback',
        manualNotes: 'Published safely via Semi-Automation (Copy Caption + Open Channel + Manual Paste)',
        allowManualRetryAfterReview: true,
      });
      pushToast({
        title: 'Approved & Marked Published!',
        body: 'Safe Semi-Automation publish recorded in audit logs & analytics.',
        severity: 'success',
      });
      setManualFallbackInfo(null);
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Publish record failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSchedule = async () => {
    if (!scheduleDateTime) return;
    setBusyAction('schedule');
    try {
      await api.patch(`/messages/${messageId}`, {
        finalCaption: caption,
        selectedDestination: destinationId || null,
        category,
      });
      await api.post(`/messages/${messageId}/schedule`, {
        scheduledFor: new Date(scheduleDateTime).toISOString(),
        destinationChannelId: destinationId,
      });
      pushToast({
        title: 'Post Approved & Scheduled',
        body: `Scheduled for ${new Date(scheduleDateTime).toLocaleString()}.`,
        severity: 'success',
      });
      setShowScheduleBox(false);
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Schedule failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleReject = async () => {
    setBusyAction('reject');
    try {
      await api.post(`/messages/${messageId}/reject`, { reason: rejectReason });
      pushToast({ title: 'Message Rejected', severity: 'warning' });
      setShowRejectBox(false);
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      pushToast({ title: 'Reject failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      pushToast({ title: 'Caption Copied', body: 'Ready to paste in WhatsApp Channel.', severity: 'success' });
    } catch {
      pushToast({ title: 'Copy failed', severity: 'error' });
    }
  };

  const handleDownloadMedia = async (att) => {
    try {
      await downloadProtectedMedia(att.url, att.originalFilename || 'notice-media');
      pushToast({ title: 'Media Download Started', severity: 'info' });
    } catch (err) {
      pushToast({ title: 'Download failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-6xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold truncate">
                {msg?.aiResult?.title || 'Notice Review & Approval Workbench'}
              </h2>
              {msg && <StatusBadge status={msg.status} />}
              {msg && <CategoryBadge category={msg.category} />}
              {msg && (
                <span className="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  v{msg.contentVersion}
                </span>
              )}
            </div>
            {msg && (
              <p className="text-xs text-slate-500 mt-1">
                Source: <strong>{msg.sourceChannelName}</strong> • Original Timestamp:{' '}
                {new Date(msg.originalTimestamp).toLocaleString()}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {loading || !msg ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading notice details...</div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Warnings & Duplicate Banner */}
            {(msg.aiResult?.warnings?.length > 0 || msg.duplicateInfo?.isDuplicate || msg.requiresManualReviewBeforeRetry) && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Verification Warnings & Safety Checks</span>
                </div>
                {msg.duplicateInfo?.isDuplicate && (
                  <p className="text-xs text-amber-800 dark:text-amber-200">
                    • Duplicate Alert ({msg.duplicateInfo.matchType}): {msg.duplicateInfo.reason}
                  </p>
                )}
                {msg.requiresManualReviewBeforeRetry && (
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                    • Previous publish outcome was uncertain. Verify WhatsApp Channel manually before retrying to prevent double posting.
                  </p>
                )}
                {(msg.aiResult?.warnings || []).map((w, idx) => (
                  <p key={idx} className="text-xs text-amber-800 dark:text-amber-200">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Safe Semi-Automation 1-Click Workflow Bar (Always Visible for Non-Published Notices) */}
            {msg.status !== 'Published' && (
              <div className="p-4 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Safe Semi-Automation Publish (Zero Ban Risk — Copy & Paste to Channel)
                    </p>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      1) Ready caption copy karein → 2) Media download karein (agar hai) → 3) Channel open karke paste & send karein → 4) Mark Published click karein.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handleCopyCaption} className="btn-secondary text-xs">
                    <Copy className="w-3.5 h-3.5" /> 1. Copy Ready Caption
                  </button>
                  {msg.attachments?.[0] && (
                    <button
                      type="button"
                      onClick={() => handleDownloadMedia(msg.attachments[0])}
                      className="btn-secondary text-xs"
                    >
                      <Download className="w-3.5 h-3.5" /> 2. Download Photo/PDF
                    </button>
                  )}
                  {(destinations.find((d) => d._id === destinationId)?.channelUrl || msg.selectedDestination?.channelUrl) && (
                    <a
                      href={
                        destinations.find((d) => d._id === destinationId)?.channelUrl ||
                        msg.selectedDestination?.channelUrl
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> 3. Open WhatsApp Channel
                    </a>
                  )}
                  {isAdmin && msg.status !== 'Duplicate' && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || !destinationId}
                      onClick={handleManualFallbackPublish}
                      className="btn-success text-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {busyAction === 'manual-fallback' ? 'Recording...' : '4. Approve & Mark Published'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Manual Fallback Banner (when automated publishing fails or channel is read-only) */}
            {(manualFallbackInfo || msg.status === 'Failed') && (
              <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-blue-900 dark:text-blue-200 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4" />
                      Manual Publishing Fallback Available
                    </p>
                    <p className="text-xs text-blue-800 dark:text-blue-300 mt-1">
                      Automated channel delivery could not complete ({msg.lastPublishError || 'WhatsApp not connected or read-only channel'}). Copy the approved caption, download the attachment, post directly to WhatsApp Channel, then click &ldquo;Mark Published (Manual Fallback)&rdquo;.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handleCopyCaption} className="btn-secondary text-xs">
                    <Copy className="w-3.5 h-3.5" /> Copy Approved Caption
                  </button>
                  {msg.selectedDestination?.channelUrl && (
                    <a
                      href={msg.selectedDestination.channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Destination Channel
                    </a>
                  )}
                  {isAdmin && msg.status !== 'Published' && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={handleManualFallbackPublish}
                      className="btn-success text-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Published (Manual Fallback)
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Side-by-Side Comparison */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* LEFT: Original Source Message */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 bg-slate-50/70 dark:bg-slate-950/40">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Original Source Message
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowOriginalModal(true)}
                    className="text-xs text-sgh-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> View Original
                  </button>
                </div>

                <div className="text-xs space-y-1 text-slate-600 dark:text-slate-400">
                  <p>
                    <strong>Attribution:</strong> {msg.attribution?.sourceName || msg.sourceChannelName}
                  </p>
                  {msg.sourceChannelUrl && (
                    <p className="truncate">
                      <strong>Source URL:</strong>{' '}
                      <a
                        href={msg.sourceChannelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sgh-600 hover:underline"
                      >
                        {msg.sourceChannelUrl}
                      </a>
                    </p>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap max-h-60 overflow-y-auto">
                  {msg.originalText || msg.originalCaption || '(No original text; see attached media)'}
                </div>

                {/* Attachments */}
                {msg.attachments?.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Original Attachments ({msg.attachments.length})
                    </p>
                    <div className="space-y-2">
                      {msg.attachments.map((att, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-sgh-600 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium truncate">
                                {att.originalFilename || `Attachment ${i + 1}`}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {att.mimeType} {att.perceptualHash ? `• dHash: ${att.perceptualHash.slice(0, 10)}...` : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDownloadMedia(att)}
                            className="btn-secondary text-xs py-1.5 px-3 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" /> Download Media
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Extracted Dates & Links */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="font-semibold mb-1 text-slate-700 dark:text-slate-300">
                      Important Dates
                    </p>
                    {msg.aiResult?.importantDates?.length ? (
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-400">
                        {msg.aiResult.importantDates.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-400">None extracted</p>
                    )}
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="font-semibold mb-1 text-slate-700 dark:text-slate-300">
                      Official Source Links
                    </p>
                    {msg.aiResult?.sourceLinks?.length || msg.extractedLinks?.length ? (
                      <ul className="space-y-1">
                        {[...new Set([...(msg.aiResult?.sourceLinks || []), ...(msg.extractedLinks || [])])].map(
                          (link, i) => (
                            <li key={i} className="truncate">
                              <a
                                href={link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sgh-600 hover:underline"
                              >
                                {link}
                              </a>
                            </li>
                          )
                        )}
                      </ul>
                    ) : (
                      <p className="text-slate-400">None detected</p>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT: AI Caption Editor & WhatsApp Preview */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-sgh-600" />
                    AI-Generated Notice & Approval Editor
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={regenLang}
                      onChange={(e) => setRegenLang(e.target.value)}
                      className="text-xs px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="Hinglish">Hinglish</option>
                      <option value="Hindi">Hindi</option>
                      <option value="English">English</option>
                    </select>
                    <button
                      type="button"
                      disabled={Boolean(busyAction) || msg.status === 'Published'}
                      onClick={handleRegenerateAI}
                      className="btn-primary text-xs py-1.5 px-3"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'regenerate' ? 'animate-spin' : ''}`} />
                      ✨ AI Create Caption + Link
                    </button>
                  </div>
                </div>

                {/* Destination & Category Selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Destination WhatsApp Channel
                    </label>
                    <select
                      value={destinationId}
                      onChange={(e) => setDestinationId(e.target.value)}
                      disabled={msg.status === 'Published'}
                      className="input-field py-2 text-xs"
                    >
                      <option value="">Select destination...</option>
                      {destinations.map((d) => (
                        <option key={d._id} value={d._id}>
                          {d.name} ({d.category})
                        </option>
                      ))}
                    </select>
                    {msg.aiResult?.suggestedDestination && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        AI Suggested: <strong>{msg.aiResult.suggestedDestination}</strong>
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Notice Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      disabled={msg.status === 'Published'}
                      className="input-field py-2 text-xs"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Extracted Rich SGH AI Metadata */}
                {msg.aiResult && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {msg.aiResult.priority && <PriorityBadge priority={msg.aiResult.priority} />}
                    {msg.aiResult.verificationStatus && (
                      <VerificationBadge status={msg.aiResult.verificationStatus} />
                    )}
                    {msg.aiResult.educationalBoard && msg.aiResult.educationalBoard !== 'UNKNOWN' && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold">
                        Board: {msg.aiResult.educationalBoard}
                      </span>
                    )}
                    {msg.aiResult.targetAudience && msg.aiResult.targetAudience !== 'Unknown' && (
                      <span className="px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-bold">
                        🎓 {msg.aiResult.targetAudience}
                      </span>
                    )}
                    {(msg.aiResult.eligibleBranches || []).map((branch, bi) => (
                      <span
                        key={bi}
                        className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-semibold"
                      >
                        {branch}
                      </span>
                    ))}
                    {msg.aiResult.applicationFee && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                        Fee: {msg.aiResult.applicationFee}
                      </span>
                    )}
                    {msg.aiResult.isExpired === true && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold">
                        DEADLINE EXPIRED
                      </span>
                    )}
                  </div>
                )}

                {/* Dual BTEUP / AKTU Tailored Caption Switcher when BOTH channels generated */}
                {(msg.aiResult?.destinationCaptions?.BTEUP || msg.aiResult?.destinationCaptions?.AKTU) && (
                  <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs">
                    <span className="font-semibold text-sky-900 dark:text-sky-200">
                      Load Channel-Specific Caption:
                    </span>
                    {msg.aiResult.destinationCaptions.BTEUP && (
                      <button
                        type="button"
                        onClick={() => {
                          setCaption(msg.aiResult.destinationCaptions.BTEUP);
                          const bteup = destinations.find((d) => /bteup/i.test(d.name) || d.category === 'BTEUP');
                          if (bteup) setDestinationId(bteup._id);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700"
                      >
                        BTEUP Caption
                      </button>
                    )}
                    {msg.aiResult.destinationCaptions.AKTU && (
                      <button
                        type="button"
                        onClick={() => {
                          setCaption(msg.aiResult.destinationCaptions.AKTU);
                          const aktu = destinations.find((d) => /aktu/i.test(d.name) || d.category === 'AKTU');
                          if (aktu) setDestinationId(aktu._id);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-purple-600 text-white font-semibold hover:bg-purple-700"
                      >
                        AKTU Caption
                      </button>
                    )}
                  </div>
                )}

                {/* Editable Caption */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Caption to Publish (WhatsApp Markdown Supported)
                    </label>
                    <button
                      type="button"
                      onClick={handleCopyCaption}
                      className="text-xs text-sgh-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy Caption
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    disabled={msg.status === 'Published'}
                    className="input-field font-sans leading-relaxed"
                    placeholder="Edit the student-friendly notice caption..."
                  />
                </div>

                {/* WhatsApp Bubble Live Preview */}
                <div className="rounded-xl p-3.5 bg-[#e5ddd5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 mb-2">
                    WhatsApp Channel Preview
                  </p>
                  <div className="bg-white dark:bg-emerald-950/60 rounded-xl rounded-tl-none p-3 shadow-sm text-xs whitespace-pre-wrap text-slate-800 dark:text-slate-100 max-h-40 overflow-y-auto">
                    {caption || '(Empty caption)'}
                  </div>
                </div>

                {/* Schedule Input Box */}
                {showScheduleBox && isAdmin && (
                  <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex flex-col sm:flex-row items-end gap-3">
                    <div className="flex-1 w-full">
                      <label className="block text-xs font-semibold mb-1">
                        Schedule Publishing Date & Time
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduleDateTime}
                        onChange={(e) => setScheduleDateTime(e.target.value)}
                        className="input-field py-2 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!scheduleDateTime || Boolean(busyAction)}
                      onClick={handleSchedule}
                      className="btn-primary text-xs shrink-0"
                    >
                      Confirm Schedule
                    </button>
                  </div>
                )}

                {/* Reject Input Box */}
                {showRejectBox && isAdmin && (
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                    <label className="block text-xs font-semibold text-rose-800 dark:text-rose-200">
                      Rejection Reason
                    </label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g., Unverified notice / outdated circular"
                      className="input-field py-2 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRejectBox(false)}
                        className="btn-secondary text-xs py-1.5"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={handleReject}
                        className="btn-danger text-xs py-1.5"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Approval & Publishing Audit History */}
            {(detail?.approvals?.length > 0 || detail?.publishingLogs?.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <p className="font-semibold mb-2">Approval History</p>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {detail.approvals.map((a) => (
                      <div key={a._id} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                        <span className="font-semibold capitalize">{a.decision}</span> by{' '}
                        {a.approvedBy?.name || 'Admin'} (v{a.approvedContentVersion}) •{' '}
                        {new Date(a.createdAt).toLocaleString()}
                        {a.invalidationReason && (
                          <p className="text-amber-600 dark:text-amber-400">{a.invalidationReason}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                  <p className="font-semibold mb-2">Publishing Logs</p>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {detail.publishingLogs.map((l) => (
                      <div key={l._id} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                        <span className="font-semibold uppercase">{l.status}</span> ({l.mode}) •{' '}
                        {new Date(l.createdAt).toLocaleString()}
                        {l.errorMessage && <p className="text-rose-600">{l.errorMessage}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sticky Action Bar (All 10 Admin Actions) */}
        {msg && msg.status !== 'Published' && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleSaveEdit(false)}
                className="btn-secondary text-xs"
              >
                <Save className="w-3.5 h-3.5" /> Save Caption Edit
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleSaveEdit(true)}
                className="btn-secondary text-xs"
              >
                Save as Draft
              </button>
              {msg.status === 'Draft' && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={handleSubmitDraft}
                  className="btn-primary text-xs"
                >
                  Submit for Approval
                </button>
              )}
              <button type="button" onClick={handleCopyCaption} className="btn-secondary text-xs">
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
            </div>

            {isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => setShowRejectBox((v) => !v)}
                  className="btn-danger text-xs"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject Message
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || !destinationId}
                  onClick={() => setShowScheduleBox((v) => !v)}
                  className="btn-secondary text-xs"
                >
                  <CalendarClock className="w-3.5 h-3.5" /> Schedule Post
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || !destinationId || msg.status === 'Duplicate'}
                  onClick={handleApproveAndPrepareCopy}
                  className="btn-primary text-xs"
                  title="Approves notice, ensures Gemini AI caption + destination channel link are attached, and copies to clipboard"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  {busyAction === 'approve-prepare' ? 'Preparing...' : 'Approve + AI Link & Copy'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || !destinationId || msg.status === 'Duplicate'}
                  onClick={handleApproveAndPublish}
                  className="btn-success text-xs"
                >
                  <Send className="w-3.5 h-3.5" />
                  {busyAction === 'approve-publish' ? 'Recording...' : 'Approve & Mark Published'}
                </button>
              </div>
            ) : (
              isModerator && (
                <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  Moderator Role: You can edit captions and submit drafts. Admin approval is required to publish.
                </span>
              )
            )}
          </div>
        )}
      </motion.div>

      {/* Raw Original Viewer Overlay */}
      {showOriginalModal && msg && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70">
          <div className="w-full max-w-2xl glass-card bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm">Raw Original Source Message</h4>
              <button
                type="button"
                onClick={() => setShowOriginalModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="text-xs p-4 rounded-xl bg-slate-100 dark:bg-slate-950 whitespace-pre-wrap max-h-96 overflow-y-auto">
              {msg.originalText || msg.originalCaption || '(No text body)'}
            </pre>
            <p className="text-[11px] text-slate-500">
              Source Message ID: {msg.sourceMessageId} | SHA-256: {msg.textHash || 'N/A'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
