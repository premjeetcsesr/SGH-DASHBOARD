import React, { useEffect, useState } from 'react';
import { Settings, Save, ShieldCheck, Lock } from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { TableSkeleton } from '../components/SkeletonLoader';

export default function SystemSettingsPage() {
  const { isSuperAdmin } = useAuth();
  const { pushToast } = useSocket();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [changingPw, setChangingPw] = useState(false);

  useEffect(() => {
    api
      .get('/system-settings')
      .then(({ data }) => setSettings(data.settings))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.patch('/system-settings', {
        platformName: settings.platformName,
        organizationName: settings.organizationName,
        websiteUrl: settings.websiteUrl,
        defaultBrandingFooter: settings.defaultBrandingFooter,
        pollingEnabled: settings.pollingEnabled,
        pollIntervalMinutes: Number(settings.pollIntervalMinutes),
        duplicatePerceptualHashMaxDistance: Number(settings.duplicatePerceptualHashMaxDistance),
        duplicateCaptionSimilarityThreshold: Number(settings.duplicateCaptionSimilarityThreshold),
        maxPublishRetries: Number(settings.maxPublishRetries),
      });
      setSettings(data.settings);
      pushToast({ title: 'System settings saved', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Save failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setChangingPw(true);
    try {
      await api.post('/auth/change-password', passwords);
      setPasswords({ currentPassword: '', newPassword: '' });
      pushToast({ title: 'Password updated successfully', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Password update failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setChangingPw(false);
    }
  };

  if (loading || !settings) return <TableSkeleton />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Settings className="w-6 h-6 text-sgh-600" /> System Settings
        </h1>
        <p className="text-sm text-slate-500">
          Platform branding, polling behavior, duplicate detection thresholds, and account security.
        </p>
      </div>

      {/* Mandatory Approval Platform Invariant Banner */}
      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-600" />
        <div>
          <strong>Mandatory Admin Approval Policy: ALWAYS ENFORCED (Immutable).</strong> No automated or scheduled message can be published without an active, content-hash-verified Admin Approval record.
        </div>
      </div>

      <form onSubmit={handleSaveSettings} className="glass-card p-6 space-y-4">
        <h2 className="font-semibold text-base">Branding & Automation Configuration</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Platform Name</label>
            <input
              disabled={!isSuperAdmin}
              className="input-field"
              value={settings.platformName || ''}
              onChange={(e) => setSettings({ ...settings, platformName: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Organization Website</label>
            <input
              disabled={!isSuperAdmin}
              className="input-field"
              value={settings.websiteUrl || ''}
              onChange={(e) => setSettings({ ...settings, websiteUrl: e.target.value })}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">Default Branding Footer</label>
          <input
            disabled={!isSuperAdmin}
            className="input-field"
            value={settings.defaultBrandingFooter || ''}
            onChange={(e) => setSettings({ ...settings, defaultBrandingFooter: e.target.value })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Poll Interval (Minutes)</label>
            <input
              type="number"
              min="1"
              max="60"
              disabled={!isSuperAdmin}
              className="input-field"
              value={settings.pollIntervalMinutes ?? 2}
              onChange={(e) => setSettings({ ...settings, pollIntervalMinutes: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Image dHash Max Distance</label>
            <input
              type="number"
              min="0"
              max="32"
              disabled={!isSuperAdmin}
              className="input-field"
              value={settings.duplicatePerceptualHashMaxDistance ?? 8}
              onChange={(e) =>
                setSettings({ ...settings, duplicatePerceptualHashMaxDistance: e.target.value })
              }
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Caption Similarity Threshold</label>
            <input
              type="number"
              step="0.02"
              min="0.5"
              max="0.99"
              disabled={!isSuperAdmin}
              className="input-field"
              value={settings.duplicateCaptionSimilarityThreshold ?? 0.78}
              onChange={(e) =>
                setSettings({ ...settings, duplicateCaptionSimilarityThreshold: e.target.value })
              }
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            disabled={!isSuperAdmin}
            checked={Boolean(settings.pollingEnabled)}
            onChange={(e) => setSettings({ ...settings, pollingEnabled: e.target.checked })}
          />
          Enable automated background source channel polling
        </label>

        {isSuperAdmin && (
          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save System Settings'}
            </button>
          </div>
        )}
      </form>

      {/* Change Own Password */}
      <form onSubmit={handlePasswordChange} className="glass-card p-6 space-y-4">
        <h2 className="font-semibold text-base flex items-center gap-2">
          <Lock className="w-4 h-4 text-sgh-600" /> Change Your Account Password
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Current Password</label>
            <input
              required
              type="password"
              className="input-field"
              value={passwords.currentPassword}
              onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">New Password (min 8 chars)</label>
            <input
              required
              minLength={8}
              type="password"
              className="input-field"
              value={passwords.newPassword}
              onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={changingPw} className="btn-secondary">
            {changingPw ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </div>
  );
}
