import React, { useEffect, useState } from 'react';
import { Sparkles, KeyRound, Save, ShieldCheck, Bot } from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { TableSkeleton } from '../components/SkeletonLoader';

export default function AISettingsPage() {
  const { isSuperAdmin } = useAuth();
  const { pushToast } = useSocket();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState(null);
  const [newOpenaiKey, setNewOpenaiKey] = useState('');
  const [newGeminiKey, setNewGeminiKey] = useState('');

  const loadSettings = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/ai-settings');
      setSettings(data.settings);
    } catch (err) {
      pushToast({ title: 'Load failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        provider: settings.provider || 'auto',
        openaiModel: settings.openaiModel || 'gpt-4o-mini',
        model: settings.model,
        temperature: Number(settings.temperature),
        maxOutputTokens: Number(settings.maxOutputTokens),
        defaultSystemPrompt: settings.defaultSystemPrompt,
        defaultLanguage: settings.defaultLanguage,
        duplicateSimilarityThreshold: Number(settings.duplicateSimilarityThreshold),
      };
      if (newOpenaiKey.trim()) payload.openaiApiKey = newOpenaiKey.trim();
      if (newGeminiKey.trim()) payload.geminiApiKey = newGeminiKey.trim();

      await api.patch('/ai-settings', payload);
      setNewOpenaiKey('');
      setNewGeminiKey('');
      pushToast({ title: 'AI Settings & API Keys Saved', severity: 'success' });
      await loadSettings();
    } catch (err) {
      pushToast({ title: 'Save failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) return <TableSkeleton />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-sgh-600" /> AI Prompt &amp; API Settings
        </h1>
        <p className="text-sm text-slate-500">
          Configure ChatGPT (OpenAI) &amp; Google Gemini API keys (AES-256-GCM encrypted), active provider, and the Study Group Hub master system prompt.
        </p>
      </div>

      <form onSubmit={handleSave} className="glass-card p-6 space-y-5">
        {/* Active AI Provider Switcher */}
        <div className="p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Bot className="w-4 h-4 text-emerald-600" /> Active Caption Generation Provider
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { id: 'openai', label: 'ChatGPT (OpenAI)', desc: 'Best for Hindi/Hinglish & Vision OCR' },
              { id: 'auto', label: 'Auto (ChatGPT First)', desc: 'Uses ChatGPT if key set, else Gemini' },
              { id: 'gemini', label: 'Google Gemini', desc: 'Uses Gemini 3.5 Flash / Lite' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!isSuperAdmin}
                onClick={() => setSettings({ ...settings, provider: opt.id })}
                className={`p-3 rounded-xl border text-left transition ${
                  (settings.provider || 'auto') === opt.id
                    ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                }`}
              >
                <p className="text-xs font-bold">{opt.label}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* OpenAI ChatGPT Key Status */}
        <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="w-4 h-4 text-emerald-600" />
              ChatGPT (OpenAI) API Key
            </div>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                settings.openaiConfigured
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
              }`}
            >
              {settings.openaiConfigured
                ? `Configured (${settings.openaiMaskedApiKey} via ${settings.openaiKeySource})`
                : 'Not Configured'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin && (
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Set / Rotate OpenAI API Key (Leave blank to keep existing)
                </label>
                <input
                  type="password"
                  value={newOpenaiKey}
                  onChange={(e) => setNewOpenaiKey(e.target.value)}
                  placeholder="sk-proj-... (encrypted with AES-256-GCM)"
                  className="input-field"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">ChatGPT Model</label>
              <select
                disabled={!isSuperAdmin}
                value={settings.openaiModel || 'gpt-4o-mini'}
                onChange={(e) => setSettings({ ...settings, openaiModel: e.target.value })}
                className="input-field"
              >
                <option value="gpt-4o-mini">gpt-4o-mini (Fast &amp; Affordable)</option>
                <option value="gpt-4o">gpt-4o (Best Hindi/Hinglish + Vision)</option>
                <option value="gpt-4.1-mini">gpt-4.1-mini</option>
                <option value="gpt-4.1">gpt-4.1</option>
              </select>
            </div>
          </div>
        </div>

        {/* Gemini Key Status */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="w-4 h-4 text-sgh-600" />
              Google Gemini API Key (Optional / Fallback)
            </div>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                settings.isConfigured
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
              }`}
            >
              {settings.isConfigured
                ? `Configured (${settings.maskedApiKey} via ${settings.keySource})`
                : 'Not Configured'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin && (
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Set / Rotate Gemini API Key
                </label>
                <input
                  type="password"
                  value={newGeminiKey}
                  onChange={(e) => setNewGeminiKey(e.target.value)}
                  placeholder="AIzaSy... (encrypted with AES-256-GCM)"
                  className="input-field"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Gemini Model</label>
              <select
                disabled={!isSuperAdmin}
                value={settings.model}
                onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                className="input-field"
              >
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast)</option>
                <option value="gemini-3.5-flash">gemini-3.5-flash</option>
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
                <option value="gemini-3.8-flash">gemini-3.8-flash</option>
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Default Language</label>
            <select
              disabled={!isSuperAdmin}
              value={settings.defaultLanguage}
              onChange={(e) => setSettings({ ...settings, defaultLanguage: e.target.value })}
              className="input-field"
            >
              <option value="Hinglish">Hinglish</option>
              <option value="Hindi">Hindi</option>
              <option value="English">English</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Temperature ({settings.temperature})</label>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              disabled={!isSuperAdmin}
              value={settings.temperature}
              onChange={(e) => setSettings({ ...settings, temperature: e.target.value })}
              className="input-field"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Default Study Group Hub System Prompt
          </label>
          <textarea
            rows={14}
            disabled={!isSuperAdmin}
            value={settings.defaultSystemPrompt}
            onChange={(e) => setSettings({ ...settings, defaultSystemPrompt: e.target.value })}
            className="input-field font-mono text-xs leading-relaxed"
          />
          <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            Prompt-injection defense automatically wraps all incoming notice content inside untrusted data delimiters for both ChatGPT and Gemini.
          </p>
        </div>

        {isSuperAdmin && (
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save AI Settings'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
