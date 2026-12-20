import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Mail,
  Globe,
  FileUp,
  Link2,
  RefreshCw,
  Plus,
  Play,
  Power,
  Trash2,
  Sparkles,
  ShieldCheck,
  X,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { CategoryBadge } from '../components/StatusBadge';
import { TableSkeleton } from '../components/SkeletonLoader';

const CATEGORIES = [
  'BTEUP',
  'AKTU',
  'Diploma Job',
  'Internship',
  'Scholarship',
  'Admission',
  'General Update',
];

const TYPE_META = {
  google_alert_rss: {
    label: 'Google Alerts RSS',
    icon: Bell,
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40',
  },
  gmail_imap: {
    label: 'Gmail Auto-Reader',
    icon: Mail,
    color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/40',
  },
  official_website: {
    label: 'Official Website',
    icon: Globe,
    color: 'text-sgh-600 bg-sgh-50 dark:bg-sgh-950/40',
  },
};

const EMPTY_SOURCE = {
  name: '',
  type: 'google_alert_rss',
  url: '',
  description: '',
  category: 'BTEUP',
  defaultDestinationChannel: '',
  includeKeywords: '',
  excludeKeywords: '',
  linkSelector: '',
  downloadLinkedPdf: true,
  gmailEmail: '',
  gmailAppPassword: '',
  gmailFromFilter: '',
  gmailSubjectKeywords: 'BTEUP, Diploma, Polytechnic, Job, AKTU, Scholarship',
};

export default function NoticeSourcesPage() {
  const { isAdmin } = useAuth();
  const { pushToast } = useSocket();

  const [sources, setSources] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [scanningAll, setScanningAll] = useState(false);
  const [scanningId, setScanningId] = useState('');

  // Quick Upload (Photo / PDF / Text)
  const [uploadText, setUploadText] = useState('');
  const [uploadSourceName, setUploadSourceName] = useState('BTEUP / Diploma Manual Upload');
  const [uploadFiles, setUploadFiles] = useState([]);
  const [uploading, setUploading] = useState(false);

  // Quick Browser URL / PDF Clipper
  const [clipUrl, setClipUrl] = useState('');
  const [clipCategory, setClipCategory] = useState('BTEUP');
  const [clipNotes, setClipNotes] = useState('');
  const [clipping, setClipping] = useState(false);

  // Add Source Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_SOURCE);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [srcRes, dstRes] = await Promise.all([
        api.get('/feed-sources'),
        api.get('/destination-channels'),
      ]);
      setSources(srcRes.data.sources || []);
      setDestinations(dstRes.data.channels || []);
    } catch (err) {
      pushToast({ title: 'Failed loading sources', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleQuickUpload = async (e) => {
    e.preventDefault();
    if (!uploadText.trim() && uploadFiles.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('sourceChannelName', uploadSourceName || 'Manual Photo/PDF Notice');
      fd.append('originalText', uploadText);
      fd.append('runAiSync', 'true');
      for (const f of uploadFiles) fd.append('attachments', f);

      const { data } = await api.post('/messages/ingest', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      pushToast({
        title: data.isDuplicate ? 'Duplicate Notice Detected' : 'Ready in Pending Approvals!',
        body: data.isDuplicate
          ? 'This notice was already processed earlier.'
          : 'Gemini AI generated the student-friendly caption. Open Pending Approvals to copy & post!',
        severity: data.isDuplicate ? 'warning' : 'success',
      });
      setUploadText('');
      setUploadFiles([]);
    } catch (err) {
      pushToast({ title: 'Upload failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleClipUrl = async (e) => {
    e.preventDefault();
    if (!clipUrl.trim()) return;
    setClipping(true);
    try {
      const { data } = await api.post('/feed-sources/clip-url', {
        url: clipUrl.trim(),
        category: clipCategory,
        notes: clipNotes.trim(),
        sourceName: 'Google / Browser Notice',
      });
      pushToast({
        title: data.isDuplicate ? 'Duplicate URL Notice Blocked' : 'Web/PDF Notice Ready!',
        body: data.isDuplicate
          ? 'Already exists in your queue.'
          : 'Extracted content & generated AI caption in Pending Approvals.',
        severity: data.isDuplicate ? 'warning' : 'success',
      });
      setClipUrl('');
      setClipNotes('');
    } catch (err) {
      pushToast({ title: 'URL extraction failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setClipping(false);
    }
  };

  const handleScanAll = async () => {
    setScanningAll(true);
    try {
      const { data } = await api.post('/feed-sources/scan-all');
      pushToast({
        title: 'Multi-Source Scan Complete',
        body: `Scanned ${data.scannedSources} source(s) • ${data.totalCollected} new notice(s) sent to AI • ${data.totalDuplicates} duplicate(s) blocked.`,
        severity: 'success',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Scan failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setScanningAll(false);
    }
  };

  const handleScanOne = async (src) => {
    setScanningId(src._id);
    try {
      const { data } = await api.post(`/feed-sources/${src._id}/scan`);
      pushToast({
        title: `Scanned: ${src.name}`,
        body: `Checked ${data.summary?.scannedItems || 0} item(s) • ${data.summary?.collected || 0} new • ${data.summary?.duplicates || 0} duplicates.`,
        severity: 'success',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: `Scan failed (${src.name})`, body: getErrorMessage(err), severity: 'error' });
      await loadData();
    } finally {
      setScanningId('');
    }
  };

  const handleToggle = async (src) => {
    try {
      await api.patch(`/feed-sources/${src._id}`, { enabled: !src.enabled });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Update failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const handleDelete = async (src) => {
    if (!window.confirm(`Delete "${src.name}"?`)) return;
    try {
      await api.delete(`/feed-sources/${src._id}`);
      pushToast({ title: 'Source deleted', severity: 'warning' });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const handleCreateSource = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        type: form.type,
        url: form.url.trim(),
        description: form.description.trim(),
        category: form.category,
        defaultDestinationChannel: form.defaultDestinationChannel || null,
        keywordFilters: {
          include: form.includeKeywords.split(',').map((s) => s.trim()).filter(Boolean),
          exclude: form.excludeKeywords.split(',').map((s) => s.trim()).filter(Boolean),
        },
        websiteConfig: {
          linkSelector: form.linkSelector.trim(),
          downloadLinkedPdf: form.downloadLinkedPdf,
        },
      };

      if (form.type === 'gmail_imap') {
        payload.gmailConfig = {
          email: form.gmailEmail.trim(),
          appPassword: form.gmailAppPassword.trim(),
          fromFilter: form.gmailFromFilter.trim(),
          subjectKeywords: form.gmailSubjectKeywords
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        };
      }

      await api.post('/feed-sources', payload);
      pushToast({ title: 'Auto-Collector Source Added', severity: 'success' });
      setModalOpen(false);
      setForm(EMPTY_SOURCE);
      await loadData();
    } catch (err) {
      pushToast({ title: 'Could not save source', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const filteredSources = sources.filter((s) => tab === 'all' || s.type === tab);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold mb-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Safe Semi-Automation (95% Automated • Zero Ban Risk)
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Notice Sources Hub</h1>
          <p className="text-sm text-slate-500">
            Auto-collect Diploma, BTEUP, AKTU & Polytechnic Job notices from Google Alerts, Gmail, Official Websites, or direct Photo/PDF uploads → Gemini AI caption ready for 1-click Copy & Channel Paste.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          {isAdmin && (
            <>
              <button
                type="button"
                disabled={scanningAll}
                onClick={handleScanAll}
                className="btn-secondary text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanningAll ? 'animate-spin' : ''}`} />
                {scanningAll ? 'Scanning Sources...' : 'Scan All Sources Now'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForm(EMPTY_SOURCE);
                  setModalOpen(true);
                }}
                className="btn-primary text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> Add Auto Source
              </button>
            </>
          )}
          <Link to="/pending-approvals" className="btn-success text-xs">
            <Sparkles className="w-3.5 h-3.5" /> Open Ready Notices
          </Link>
        </div>
      </div>

      {/* Quick Intake Studio: Photo/PDF Upload + Browser URL Clipper */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. Photo / PDF / Text Drop */}
        <form onSubmit={handleQuickUpload} className="glass-card p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-violet-50 dark:bg-violet-950/40 text-violet-600">
              <FileUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-sm">Manual Photo / PDF / Notice Upload</h2>
              <p className="text-xs text-slate-500">
                BTEUP circular photo, PDF, ya job notice daalein — Gemini AI OCR karke WhatsApp caption ready kar dega.
              </p>
            </div>
          </div>

          <input
            className="input-field text-xs py-2"
            value={uploadSourceName}
            onChange={(e) => setUploadSourceName(e.target.value)}
            placeholder="Source Name (e.g., BTEUP Official Notice / Polytechnic Job)"
          />

          <textarea
            rows={3}
            className="input-field text-xs"
            value={uploadText}
            onChange={(e) => setUploadText(e.target.value)}
            placeholder="Optional notice text ya details paste karein (agar sirf Photo/PDF upload kar rahe hain to blank chhod sakte hain)..."
          />

          <label className="flex items-center justify-center gap-2 p-3.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs">
            <FileUp className="w-4 h-4 text-violet-600" />
            <span className="truncate">
              {uploadFiles.length > 0
                ? `${uploadFiles.length} file(s): ${uploadFiles.map((f) => f.name).join(', ')}`
                : 'Select Notice Photo (JPG/PNG) or PDF (max 15MB)'}
            </span>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setUploadFiles(Array.from(e.target.files || []))}
            />
          </label>

          <button
            type="submit"
            disabled={uploading || (!uploadText.trim() && uploadFiles.length === 0)}
            className="btn-primary w-full text-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {uploading ? 'Processing with Gemini AI...' : 'Process Photo/PDF & Generate AI Caption'}
          </button>
        </form>

        {/* 2. Google Browser URL / PDF Link Clipper */}
        <form onSubmit={handleClipUrl} className="glass-card p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-sm">Google / Browser URL & PDF Link Clipper</h2>
              <p className="text-xs text-slate-500">
                Chrome ya Google se kisi bhi BTEUP/Job webpage ya direct `.pdf` notice ka link paste karein — auto-fetch & AI caption ready!
              </p>
            </div>
          </div>

          <input
            type="url"
            required
            className="input-field text-xs py-2"
            value={clipUrl}
            onChange={(e) => setClipUrl(e.target.value)}
            placeholder="https://bteup.ac.in/... or any Diploma Job / PDF notice link"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={clipCategory}
              onChange={(e) => setClipCategory(e.target.value)}
              className="input-field text-xs py-2"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              className="input-field text-xs py-2"
              value={clipNotes}
              onChange={(e) => setClipNotes(e.target.value)}
              placeholder="Optional note (e.g., Last date highlight karo)"
            />
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-500 leading-relaxed">
            Auto-supports: Direct PDF circular links (Gemini reads the full PDF), BTEUP/AKTU webpages, Google Alert redirect links, & Diploma job portals.
          </div>

          <button
            type="submit"
            disabled={clipping || !clipUrl.trim()}
            className="btn-primary w-full text-xs"
          >
            <Globe className="w-3.5 h-3.5" />
            {clipping ? 'Fetching & Generating AI Notice...' : 'Fetch Link & Generate AI Caption'}
          </button>
        </form>
      </div>

      {/* Automated Collectors Section */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all', label: `All Sources (${sources.length})` },
              { id: 'official_website', label: 'Official Websites' },
              { id: 'google_alert_rss', label: 'Google Alerts RSS' },
              { id: 'gmail_imap', label: 'Gmail Inbox' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                  tab === t.id
                    ? 'bg-sgh-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Background auto-scan runs every 15 minutes automatically.
          </p>
        </div>

        {loading ? (
          <TableSkeleton rows={4} />
        ) : filteredSources.length === 0 ? (
          <div className="glass-card p-10 text-center space-y-2">
            <p className="text-sm font-medium">No sources in this category yet.</p>
            <p className="text-xs text-slate-500">
              Click &ldquo;Add Auto Source&rdquo; to connect a Google Alerts RSS feed, Gmail App Password, or Official Website.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredSources.map((src) => {
              const meta = TYPE_META[src.type] || TYPE_META.official_website;
              const Icon = meta.icon;
              return (
                <div key={src._id} className="glass-card p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`p-2 rounded-xl shrink-0 ${meta.color}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm truncate">{src.name}</h3>
                          <p className="text-[11px] text-slate-500">{meta.label}</p>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          src.enabled
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                        }`}
                      >
                        {src.enabled ? 'Active' : 'Paused'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <CategoryBadge category={src.category} />
                      {src.defaultDestinationChannel && (
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          → {src.defaultDestinationChannel.name}
                        </span>
                      )}
                    </div>

                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-sgh-600 hover:underline inline-flex items-center gap-1 truncate max-w-full"
                      >
                        {src.url} <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                    {src.type === 'gmail_imap' && src.gmailConfig?.email && (
                      <p className="text-xs text-slate-500 truncate">
                        Inbox: <strong>{src.gmailConfig.email}</strong>
                      </p>
                    )}

                    {src.lastError ? (
                      <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{src.lastError}</span>
                      </div>
                    ) : src.lastScannedAt ? (
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Last scanned {new Date(src.lastScannedAt).toLocaleString()}
                      </div>
                    ) : null}

                    <div className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                      <span>Collected: <strong>{src.totalCollectedCount || 0}</strong></span>
                      <span>
                        {src.keywordFilters?.include?.length
                          ? `Keywords: ${src.keywordFilters.include.slice(0, 3).join(', ')}`
                          : 'All Educational Notices'}
                      </span>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={scanningId === src._id}
                        onClick={() => handleScanOne(src)}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        <Play className="w-3 h-3" />
                        {scanningId === src._id ? 'Scanning...' : 'Scan Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggle(src)}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        <Power className="w-3.5 h-3.5" /> {src.enabled ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(src)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 ml-auto"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Source Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleCreateSource}
            className="w-full max-w-xl glass-card bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Add Automated Notice Source</h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Source Type Selector */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'google_alert_rss', label: 'Google Alerts RSS', icon: Bell },
                { id: 'gmail_imap', label: 'Gmail Inbox', icon: Mail },
                { id: 'official_website', label: 'Official Website', icon: Globe },
              ].map((opt) => {
                const OptIcon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm({ ...form, type: opt.id })}
                    className={`p-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition ${
                      form.type === opt.id
                        ? 'border-sgh-600 bg-sgh-50 text-sgh-700 dark:bg-sgh-950/50 dark:text-sgh-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <OptIcon className="w-4 h-4" />
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Source Name *</label>
              <input
                required
                className="input-field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={
                  form.type === 'google_alert_rss'
                    ? 'e.g., Google Alert — BTEUP & Diploma Jobs'
                    : form.type === 'gmail_imap'
                    ? 'e.g., SGH Alerts Gmail Inbox'
                    : 'e.g., BTEUP Official Notice Board'
                }
              />
            </div>

            {form.type === 'google_alert_rss' && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-semibold">How to get your Google Alerts RSS URL (30 seconds):</p>
                <p>
                  1. Open <a href="https://www.google.com/alerts" target="_blank" rel="noopener noreferrer" className="underline font-semibold">google.com/alerts</a> → type keywords like <code>&quot;BTEUP&quot; OR &quot;UP Polytechnic&quot; OR &quot;Diploma Job&quot;</code>.
                </p>
                <p>2. Click <strong>Show options</strong> → Deliver to: <strong>RSS feed</strong> → Create Alert → copy the RSS icon link and paste below!</p>
              </div>
            )}

            {form.type !== 'gmail_imap' ? (
              <div>
                <label className="block text-xs font-medium mb-1">
                  {form.type === 'google_alert_rss' ? 'Google Alerts RSS Feed URL *' : 'Official Website Notices URL *'}
                </label>
                <input
                  required
                  type="url"
                  className="input-field"
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  placeholder={
                    form.type === 'google_alert_rss'
                      ? 'https://www.google.com/alerts/feeds/...'
                      : 'https://bteup.ac.in/webapp/News.aspx'
                  }
                />
              </div>
            ) : (
              <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-500">
                  Use a Google <strong>App Password</strong> (Google Account → Security → 2-Step Verification → App Passwords). Stored with AES-256-GCM encryption; never exposed in browser.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Gmail Address *</label>
                    <input
                      required
                      type="email"
                      className="input-field"
                      value={form.gmailEmail}
                      onChange={(e) => setForm({ ...form, gmailEmail: e.target.value })}
                      placeholder="alerts@gmail.com"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">16-Char Gmail App Password *</label>
                    <input
                      required
                      type="password"
                      className="input-field"
                      value={form.gmailAppPassword}
                      onChange={(e) => setForm({ ...form, gmailAppPassword: e.target.value })}
                      placeholder="xxxx xxxx xxxx xxxx"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">From Filter (Optional)</label>
                    <input
                      className="input-field"
                      value={form.gmailFromFilter}
                      onChange={(e) => setForm({ ...form, gmailFromFilter: e.target.value })}
                      placeholder="googlealerts-noreply@google.com"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Subject/Body Keywords</label>
                    <input
                      className="input-field"
                      value={form.gmailSubjectKeywords}
                      onChange={(e) => setForm({ ...form, gmailSubjectKeywords: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Default Category</label>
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
              <div>
                <label className="block text-xs font-medium mb-1">Default Destination Channel</label>
                <select
                  className="input-field"
                  value={form.defaultDestinationChannel}
                  onChange={(e) => setForm({ ...form, defaultDestinationChannel: e.target.value })}
                >
                  <option value="">Auto-suggest via Gemini AI</option>
                  {destinations.map((d) => (
                    <option key={d._id} value={d._id}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Include Keywords (Optional)</label>
                <input
                  className="input-field"
                  value={form.includeKeywords}
                  onChange={(e) => setForm({ ...form, includeKeywords: e.target.value })}
                  placeholder="diploma, bteup, polytechnic, job"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Exclude Keywords (Optional)</label>
                <input
                  className="input-field"
                  value={form.excludeKeywords}
                  onChange={(e) => setForm({ ...form, excludeKeywords: e.target.value })}
                  placeholder="cricket, movie, promo"
                />
              </div>
            </div>

            {form.type === 'official_website' && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={form.downloadLinkedPdf}
                  onChange={(e) => setForm({ ...form, downloadLinkedPdf: e.target.checked })}
                />
                Automatically download linked PDF circulars so Gemini AI reads the full official PDF
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving...' : 'Save Auto Source'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
