import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Upload,
  Copy,
  Check,
  Save,
  Send,
  ExternalLink,
  Trash2,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  Wand2,
  ArrowRight,
  KeyRound,
  Bot,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  CategoryBadge,
  StatusBadge,
  PriorityBadge,
  VerificationBadge,
} from '../components/StatusBadge';

const TONE_PRESETS = [
  { id: 'default', label: 'Student Friendly', prompt: 'Keep it crisp, clear, student-friendly with bullet points and emojis.' },
  { id: 'urgent', label: 'Urgent Deadline', prompt: 'Highlight the last date / deadline prominently at the top with urgent alert emojis.' },
  { id: 'job', label: 'Diploma Job / Apprentice', prompt: 'Format clearly with Post Name, Eligibility (Diploma/Polytechnic), Stipend/Salary, Last Date, and Apply Link.' },
  { id: 'scholarship', label: 'UP Scholarship Alert', prompt: 'Highlight scholarship dates, correction/status steps, and official scholarship.up.gov.in link clearly.' },
  { id: 'exam', label: 'Exam / Result Notice', prompt: 'Highlight exam dates, semester/branch details, and official result/time-table link clearly.' },
];

export default function AICaptionStudioPage() {
  const { isAdmin, isSuperAdmin } = useAuth();
  const { pushToast } = useSocket();

  const [destinations, setDestinations] = useState([]);
  const [recentDrafts, setRecentDrafts] = useState([]);

  // AI Provider & Inline ChatGPT API Key state
  const [aiProvider, setAiProvider] = useState('gemini');
  const [providerInitialized, setProviderInitialized] = useState(false);
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini');
  const [openaiConfigured, setOpenaiConfigured] = useState(false);
  const [openaiMaskedKey, setOpenaiMaskedKey] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [newOpenaiKey, setNewOpenaiKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [lastError, setLastError] = useState('');

  // Input form state
  const [originalText, setOriginalText] = useState('');
  const [sourceName, setSourceName] = useState('External Notice / Manual Post');
  const [destinationId, setDestinationId] = useState('');
  const [language, setLanguage] = useState('Hinglish');
  const [toneId, setToneId] = useState('default');
  const [customInstruction, setCustomInstruction] = useState('');
  const [files, setFiles] = useState([]);
  const [previewUrls, setPreviewUrls] = useState([]);

  // Generated Output state
  const [generating, setGenerating] = useState(false);
  const [savingAction, setSavingAction] = useState('');
  const [generatedMessage, setGeneratedMessage] = useState(null);
  const [aiMeta, setAiMeta] = useState(null);
  const [editableCaption, setEditableCaption] = useState('');
  const [copied, setCopied] = useState(false);

  const loadInitial = useCallback(async () => {
    try {
      const [destRes, draftRes, aiRes] = await Promise.all([
        api.get('/destination-channels'),
        api.get('/messages?status=Draft&limit=6'),
        api.get('/ai-settings').catch(() => ({ data: {} })),
      ]);
      const destList = destRes.data.channels || [];
      setDestinations(destList);
      if (destList.length > 0 && !destinationId) {
        setDestinationId(destList[0]._id);
      }
      setRecentDrafts(draftRes.data.messages || []);

      const cfg = aiRes.data?.settings;
      if (cfg) {
        setOpenaiConfigured(Boolean(cfg.openaiConfigured));
        setOpenaiMaskedKey(cfg.openaiMaskedApiKey || '');
        setGeminiConfigured(Boolean(cfg.isConfigured));
        if (cfg.openaiModel) setOpenaiModel(cfg.openaiModel);
        if (!providerInitialized) {
          if (cfg.provider === 'gemini') {
            setAiProvider('gemini');
          } else if (cfg.provider === 'openai' && cfg.openaiConfigured) {
            setAiProvider('openai');
          } else if (cfg.openaiConfigured) {
            setAiProvider('openai');
          } else {
            setAiProvider('gemini');
          }
          setProviderInitialized(true);
        }
      }
    } catch {
      // Non-fatal
    }
  }, [destinationId, providerInitialized]);

  const handleSwitchProvider = async (nextProvider) => {
    setAiProvider(nextProvider);
    setLastError('');
    if (isSuperAdmin) {
      try {
        await api.patch('/ai-settings', { provider: nextProvider });
        pushToast({
          title:
            nextProvider === 'gemini'
              ? 'Switched to Google Gemini AI'
              : 'Switched to ChatGPT (OpenAI)',
          severity: 'info',
        });
      } catch {
        // Local switch still works
      }
    }
  };

  const handleClearOpenaiKey = async () => {
    setSavingKey(true);
    try {
      await api.patch('/ai-settings', { clearOpenaiApiKey: true, provider: 'gemini' });
      setAiProvider('gemini');
      setOpenaiConfigured(false);
      setOpenaiMaskedKey('');
      setNewOpenaiKey('');
      setShowKeyBox(false);
      pushToast({
        title: 'ChatGPT Key Removed — Switched to Google Gemini',
        severity: 'info',
      });
    } catch (err) {
      pushToast({ title: 'Clear failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveOpenaiKey = async (e) => {
    e.preventDefault();
    if (!newOpenaiKey.trim() && !openaiConfigured) {
      pushToast({ title: 'Enter OpenAI API Key (sk-...)', severity: 'warning' });
      return;
    }
    setSavingKey(true);
    try {
      const payload = {
        provider: aiProvider,
        openaiModel,
      };
      if (newOpenaiKey.trim()) {
        payload.openaiApiKey = newOpenaiKey.trim();
        payload.provider = 'openai';
      }
      await api.patch('/ai-settings', payload);
      setNewOpenaiKey('');
      setShowKeyBox(false);
      pushToast({
        title: 'ChatGPT (OpenAI) API Saved!',
        body: 'Key AES-256 encrypted save ho gayi hai. Ab saare captions ChatGPT se banenge!',
        severity: 'success',
      });
      await loadInitial();
    } catch (err) {
      pushToast({ title: 'Save failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSavingKey(false);
    }
  };

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  // Clean up object URLs on file changes
  useEffect(() => {
    const urls = files.map((f) =>
      f.type.startsWith('image/') ? { name: f.name, type: 'image', url: URL.createObjectURL(f) } : { name: f.name, type: 'pdf', url: '' }
    );
    setPreviewUrls(urls);
    const handleDeleteDraft = async (draft) => {
    const label = draft.aiResult?.title || 'this draft';
    if (!window.confirm(`Delete "${label}" permanently?`)) return;
    try {
      await api.delete(`/messages/${draft._id}`);
      setRecentDrafts((prev) => prev.filter((item) => item._id !== draft._id));
      if (generatedMessage?._id === draft._id) {
        setGeneratedMessage(null);
      }
      pushToast({ title: 'Draft Deleted', body: label, severity: 'warning' });
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return () => {
      urls.forEach((u) => u.url && URL.revokeObjectURL(u.url));
    };
  }, [files]);

  const selectedDest = destinations.find((d) => d._id === destinationId);

  const handleFilePick = (e) => {
    const picked = Array.from(e.target.files || []).slice(0, 4);
    setFiles(picked);
  };

  const handleGenerate = async (e, saveMode = 'draft') => {
    e?.preventDefault();
    if (!originalText.trim() && files.length === 0) {
      pushToast({
        title: 'Notice Text ya Image/PDF Daalein',
        body: 'Pehle koi bahar ka notice text paste karein ya photo/PDF upload karein.',
        severity: 'warning',
      });
      return;
    }

    setGenerating(true);
    setCopied(false);
    setLastError('');
    try {
      const preset = TONE_PRESETS.find((t) => t.id === toneId);
      const extraInstructions = [preset?.prompt, customInstruction.trim()].filter(Boolean).join(' ');

      const fd = new FormData();
      fd.append('originalText', originalText);
      fd.append('sourceName', sourceName.trim() || 'AI Caption Studio');
      if (destinationId) fd.append('destinationChannelId', destinationId);
      fd.append('language', language);
      if (extraInstructions) fd.append('extraInstructions', extraInstructions);
      fd.append('saveMode', saveMode);
      fd.append('provider', aiProvider);
      if (aiProvider === 'openai' && openaiModel) {
        fd.append('modelOverride', openaiModel);
      }
      for (const f of files) {
        fd.append('attachments', f);
      }

      const { data } = await api.post('/messages/ai-create-caption', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setAiMeta(data.aiResult);
      setGeneratedMessage(data.message);
      setEditableCaption(data.aiResult?.generatedCaption || '');
      if (data.aiResult?.matchedDestinationId) {
        setDestinationId(data.aiResult.matchedDestinationId);
      }

      pushToast({
        title:
          saveMode === 'draft'
            ? 'AI Caption Ready & Auto-Saved in Drafts!'
            : 'AI Caption Ready!',
        body: 'Channel link automatically add ho gaya hai — copy karke post kar dein!',
        severity: 'success',
      });

      loadInitial();
    } catch (err) {
      const msg = getErrorMessage(err);
      setLastError(msg);
      pushToast({
        title: 'AI Caption Generation Failed',
        body: msg,
        severity: 'error',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (text = editableCaption) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      pushToast({
        title: 'Caption + Channel Link Copied!',
        body: 'Ab seedhe WhatsApp Channel open karke paste kar dein.',
        severity: 'success',
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      pushToast({ title: 'Copy failed', severity: 'error' });
    }
  };

  const handleSaveDraftEdits = async () => {
    if (!generatedMessage?._id) return;
    setSavingAction('draft');
    try {
      const { data } = await api.patch(`/messages/${generatedMessage._id}`, {
        finalCaption: editableCaption,
        selectedDestination: destinationId || null,
        saveAsDraft: true,
      });
      setGeneratedMessage(data.message);
      pushToast({ title: 'Draft Updated & Saved', severity: 'success' });
      loadInitial();
    } catch (err) {
      pushToast({ title: 'Save failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSavingAction('');
    }
  };

  const handleSendToApproval = async () => {
    if (!generatedMessage?._id) return;
    setSavingAction('submit');
    try {
      await api.patch(`/messages/${generatedMessage._id}`, {
        finalCaption: editableCaption,
        selectedDestination: destinationId || null,
        saveAsDraft: false,
      });
      pushToast({
        title: 'Moved to Pending Approvals',
        body: 'Admin approval queue me save ho gaya hai.',
        severity: 'success',
      });
      loadInitial();
    } catch (err) {
      pushToast({ title: 'Failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSavingAction('');
    }
  };

  const handleApproveAndMarkPublished = async () => {
    if (!generatedMessage?._id) return;
    setSavingAction('publish');
    try {
      await api.patch(`/messages/${generatedMessage._id}`, {
        finalCaption: editableCaption,
        selectedDestination: destinationId || null,
        saveAsDraft: false,
      });
      await api.post(`/messages/${generatedMessage._id}/approve-and-publish`, {
        destinationChannelId: destinationId,
        mode: 'manual_fallback',
      });
      pushToast({
        title: 'Approved & Marked Published!',
        body: 'Published history aur analytics me record ho gaya.',
        severity: 'success',
      });
      setGeneratedMessage((prev) => (prev ? { ...prev, status: 'Published' } : prev));
      loadInitial();
    } catch (err) {
      pushToast({ title: 'Publish failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSavingAction('');
    }
  };

  const handleDeleteDraft = async (draft) => {
    const label = draft.aiResult?.title || 'this draft';
    if (!window.confirm(`Delete "${label}" permanently?`)) return;
    try {
      await api.delete(`/messages/${draft._id}`);
      setRecentDrafts((prev) => prev.filter((item) => item._id !== draft._id));
      if (generatedMessage?._id === draft._id) {
        setGeneratedMessage(null);
      }
      pushToast({ title: 'Draft Deleted', body: label, severity: 'warning' });
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold mb-1.5">
            <Bot className="w-3.5 h-3.5" />
            {aiProvider === 'openai'
              ? `Powered by ChatGPT (${openaiModel})`
              : 'Powered by Google Gemini AI'}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">AI Create Caption Studio</h1>
          <p className="text-sm text-slate-500">
            Koi bhi bahar ka notice text, image, ya PDF daalein — ChatGPT / Gemini AI turant channel link ke saath WhatsApp post bana kar Draft me save kar dega!
          </p>
        </div>
        <Link to="/drafts" className="btn-secondary text-xs self-start sm:self-auto">
          View All Saved Drafts <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Inline ChatGPT (OpenAI) / Gemini Engine & API Key Panel */}
      <div className="glass-card p-4 space-y-3 border-emerald-200/70 dark:border-emerald-900/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-emerald-600" /> AI Engine:
            </span>
            <button
              type="button"
              onClick={() => handleSwitchProvider('openai')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                aiProvider === 'openai'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              ChatGPT (OpenAI) {openaiConfigured ? '✓' : ''}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchProvider('gemini')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                aiProvider === 'gemini'
                  ? 'bg-sgh-600 text-white border-sgh-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              Google Gemini {geminiConfigured ? '✓' : ''}
            </button>

            {aiProvider === 'openai' && (
              <select
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b182e]"
              >
                <option value="gpt-4o-mini">gpt-4o-mini (Fast &amp; Cheap)</option>
                <option value="gpt-4o">gpt-4o (Best Hindi/Hinglish + Vision)</option>
                <option value="gpt-4.1-mini">gpt-4.1-mini</option>
                <option value="gpt-4.1">gpt-4.1</option>
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            {openaiConfigured ? (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                🔑 ChatGPT Key Saved ({openaiMaskedKey})
              </span>
            ) : (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                ⚠️ ChatGPT API Key Not Set
              </span>
            )}
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowKeyBox((v) => !v)}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {showKeyBox ? 'Hide Key Box' : openaiConfigured ? 'Change ChatGPT Key' : 'Add ChatGPT API Key'}
              </button>
            )}
          </div>
        </div>

        {isSuperAdmin && showKeyBox && (
          <form
            onSubmit={handleSaveOpenaiKey}
            className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
          >
            <input
              type="password"
              value={newOpenaiKey}
              onChange={(e) => setNewOpenaiKey(e.target.value)}
              placeholder="Paste your OpenAI ChatGPT API Key (sk-proj-... or sk-...) — encrypted securely on server"
              className="input-field py-2 text-xs flex-1"
            />
            <button
              type="submit"
              disabled={savingKey}
              className="btn-success text-xs shrink-0 py-2 px-4"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {savingKey ? 'Saving...' : 'Save ChatGPT API Key & Activate'}
            </button>
            {openaiConfigured && (
              <button
                type="button"
                disabled={savingKey}
                onClick={handleClearOpenaiKey}
                className="btn-danger text-xs shrink-0 py-2 px-3"
              >
                Remove Key
              </button>
            )}
          </form>
        )}
      </div>

      {lastError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          <strong>AI Error:</strong> {lastError}
        </div>
      )}

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT: External Notice + Photo/PDF Input */}
        <form onSubmit={(e) => handleGenerate(e, 'draft')} className="glass-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-sgh-600" />
              1. Notice Text ya Image / PDF Daalein
            </h2>
            {(originalText || files.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setOriginalText('');
                  setFiles([]);
                }}
                className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          {/* Image / PDF Dropzone */}
          <label className="block p-4 rounded-2xl border-2 border-dashed border-sky-200 dark:border-slate-700 hover:border-sgh-500 bg-sky-50/40 dark:bg-slate-900/40 cursor-pointer transition">
            <div className="flex flex-col items-center text-center gap-1.5">
              <Upload className="w-6 h-6 text-sgh-600" />
              <p className="text-xs font-semibold">
                Notice Photo (JPG/PNG/WEBP) ya PDF Upload Karein (Optional)
              </p>
              <p className="text-[11px] text-slate-500">
                Gemini AI image/PDF ko read karke accurate dates, fees &amp; links nikal lega (max 4 files, 15MB each)
              </p>
            </div>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="hidden"
              onChange={handleFilePick}
            />
          </label>

          {/* Uploaded Preview Strip */}
          {previewUrls.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {previewUrls.map((item, idx) => (
                <div
                  key={idx}
                  className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1.5 text-center"
                >
                  {item.type === 'image' ? (
                    <img
                      src={item.url}
                      alt={item.name}
                      className="w-full h-20 object-cover rounded-lg"
                    />
                  ) : (
                    <div className="h-20 flex flex-col items-center justify-center text-sgh-600">
                      <FileText className="w-7 h-7" />
                      <span className="text-[10px] font-semibold mt-1">PDF</span>
                    </div>
                  )}
                  <p className="text-[10px] truncate mt-1 text-slate-600 dark:text-slate-400">
                    {item.name}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* External Notice Textarea */}
          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Bahar ka Notice / Circular Text Paste Karein
            </label>
            <textarea
              rows={6}
              className="input-field leading-relaxed"
              value={originalText}
              onChange={(e) => setOriginalText(e.target.value)}
              placeholder="WhatsApp, Telegram, BTEUP, AKTU, UP Scholarship, ya Job Portal ka koi bhi notice yahan paste karein..."
            />
          </div>

          {/* Destination Channel & Language */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Destination Channel (Link Auto-Add Hoga)
              </label>
              <select
                className="input-field py-2 text-xs"
                value={destinationId}
                onChange={(e) => setDestinationId(e.target.value)}
              >
                <option value="">Auto-detect by Gemini AI</option>
                {destinations.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({d.category})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Caption Language</label>
              <select
                className="input-field py-2 text-xs"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                <option value="Hinglish">Hinglish (Recommended)</option>
                <option value="Hindi">Hindi (हिंदी)</option>
                <option value="English">English</option>
              </select>
            </div>
          </div>

          {/* Tone Preset Chips */}
          <div>
            <label className="block text-xs font-semibold mb-1.5">Post Style Preset</label>
            <div className="flex flex-wrap gap-1.5">
              {TONE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setToneId(preset.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    toneId === preset.id
                      ? 'bg-[#0e2240] text-amber-300 border-amber-400'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Source Attribution (Optional)</label>
              <input
                className="input-field py-2 text-xs"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Extra AI Instruction (Optional)</label>
              <input
                className="input-field py-2 text-xs"
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                placeholder="e.g., 5 bullet points me likho"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={generating || (!originalText.trim() && files.length === 0)}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0e2240] via-sgh-600 to-emerald-600 hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 transition"
          >
            <Sparkles className={`w-4 h-4 text-amber-300 ${generating ? 'animate-spin' : ''}`} />
            {generating
              ? `${aiProvider === 'openai' ? 'ChatGPT' : 'Gemini AI'} Caption Generate Kar Raha Hai...`
              : `✨ Create Caption with ${aiProvider === 'openai' ? `ChatGPT (${openaiModel})` : 'Gemini AI'} + Auto-Save Draft`}
          </button>
        </form>

        {/* RIGHT: Live Editable Ready Post + WhatsApp Preview */}
        <div className="glass-card p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-base flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-emerald-600" />
                2. Ready WhatsApp Caption &amp; Channel Link
              </h2>
              {aiMeta && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <CategoryBadge category={aiMeta.category} />
                  {aiMeta.priority && <PriorityBadge priority={aiMeta.priority} />}
                  {aiMeta.verificationStatus && (
                    <VerificationBadge status={aiMeta.verificationStatus} />
                  )}
                  {aiMeta.educationalBoard && aiMeta.educationalBoard !== 'UNKNOWN' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                      {aiMeta.educationalBoard}
                    </span>
                  )}
                  {aiMeta.targetAudience && aiMeta.targetAudience !== 'Unknown' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300">
                      🎓 {aiMeta.targetAudience}
                    </span>
                  )}
                  {(aiMeta.eligibleBranches || []).map((b, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"
                    >
                      {b}
                    </span>
                  ))}
                  {aiMeta.isExpired === true && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-600 text-white">
                      EXPIRED
                    </span>
                  )}
                  {generatedMessage && <StatusBadge status={generatedMessage.status} />}
                </div>
              )}
            </div>

            {aiMeta && (aiMeta.destinationCaptions?.BTEUP || aiMeta.destinationCaptions?.AKTU) && (
              <div className="p-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">Channel Caption Variant:</span>
                {aiMeta.destinationCaptions.BTEUP && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditableCaption(aiMeta.destinationCaptions.BTEUP);
                      const b = destinations.find((d) => /bteup/i.test(d.name) || d.category === 'BTEUP');
                      if (b) setDestinationId(b._id);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold"
                  >
                    BTEUP / Diploma
                  </button>
                )}
                {aiMeta.destinationCaptions.AKTU && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditableCaption(aiMeta.destinationCaptions.AKTU);
                      const a = destinations.find((d) => /aktu/i.test(d.name) || d.category === 'AKTU');
                      if (a) setDestinationId(a._id);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-purple-600 text-white font-semibold"
                  >
                    AKTU / B.Tech
                  </button>
                )}
              </div>
            )}

            {selectedDest && (
              <div className="p-3 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs flex items-center justify-between gap-2">
                <span className="truncate">
                  <strong>Auto-Attached Channel Link:</strong> {selectedDest.name}
                </span>
                <a
                  href={selectedDest.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sgh-600 hover:underline font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            {/* Editable Generated Caption */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Generated Caption (Edit karke direct copy ya save karein)
                </label>
                {aiMeta?.modelUsed && (
                  <span className="text-[10px] font-mono text-slate-400">
                    Model: {aiMeta.modelUsed}
                  </span>
                )}
              </div>
              <textarea
                rows={10}
                className="input-field leading-relaxed"
                value={editableCaption}
                onChange={(e) => setEditableCaption(e.target.value)}
                placeholder="Left side me notice text ya photo/PDF daal kar '✨ AI Create Caption' click karein — yahan poora ready WhatsApp caption channel link ke saath aa jayega..."
              />
            </div>

            {/* Live WhatsApp Bubble Preview */}
            {editableCaption && (
              <div className="rounded-2xl p-3.5 bg-[#e5ddd5] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1.5">
                  WhatsApp Channel Post Preview
                </p>
                <div className="bg-white dark:bg-emerald-950/60 rounded-xl rounded-tl-none p-3.5 shadow-sm text-xs whitespace-pre-wrap text-slate-800 dark:text-slate-100 max-h-48 overflow-y-auto">
                  {editableCaption}
                </div>
              </div>
            )}
          </div>

          {/* 1-Click Safe Action Buttons */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!editableCaption}
              onClick={() => handleCopy(editableCaption)}
              className="btn-primary text-xs"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy Full Caption'}
            </button>

            {generatedMessage && (
              <>
                <button
                  type="button"
                  disabled={Boolean(savingAction)}
                  onClick={handleSaveDraftEdits}
                  className="btn-secondary text-xs"
                >
                  <Save className="w-3.5 h-3.5" /> Save Draft
                </button>
                <button
                  type="button"
                  disabled={Boolean(savingAction)}
                  onClick={handleSendToApproval}
                  className="btn-secondary text-xs"
                >
                  Send to Pending Approval
                </button>
              </>
            )}

            {selectedDest?.channelUrl && (
              <a
                href={selectedDest.channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Channel
              </a>
            )}

            {isAdmin && generatedMessage && generatedMessage.status !== 'Published' && (
              <button
                type="button"
                disabled={Boolean(savingAction) || !destinationId}
                onClick={handleApproveAndMarkPublished}
                className="btn-success text-xs ml-auto"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Mark Published
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recent Saved Drafts Ready to Copy & Post */}
      {recentDrafts.length > 0 && (
        <div className="glass-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">Recent Saved Drafts (1-Click Copy &amp; Post)</h3>
            <Link to="/drafts" className="text-xs text-sgh-600 hover:underline">
              Manage All Drafts
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentDrafts.map((d) => (
              <div
                key={d._id}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <CategoryBadge category={d.category} />
                    <span className="text-[10px] text-slate-400">
                      {new Date(d.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="font-semibold text-xs truncate">
                    {d.aiResult?.title || 'Draft Notice'}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 whitespace-pre-line">
                    {d.finalCaption}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(d.finalCaption)}
                    className="btn-secondary text-[11px] py-1.5 px-2.5 flex-1"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                  {d.selectedDestination?.channelUrl && (
                    <a
                      href={d.selectedDestination.channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary text-[11px] py-1.5 px-2.5"
                    >
                      <Send className="w-3 h-3" /> Channel
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteDraft(d)}
                    className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/70 transition"
                    title="Delete Draft"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
