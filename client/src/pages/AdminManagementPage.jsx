import React, { useEffect, useState } from 'react';
import { Plus, Users, Trash2, Shield, X, UserCheck, UserX } from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { TableSkeleton } from '../components/SkeletonLoader';

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'admin',
  assignedDestinationChannels: [],
};

export default function AdminManagementPage() {
  const { pushToast } = useSocket();
  const [users, setUsers] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uRes, dRes] = await Promise.all([
        api.get('/users'),
        api.get('/destination-channels'),
      ]);
      setUsers(uRes.data.users || []);
      setDestinations(dRes.data.channels || []);
    } catch (err) {
      pushToast({ title: 'Failed loading admins', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/users', form);
      pushToast({ title: 'Admin account created', severity: 'success' });
      setModalOpen(false);
      setForm(EMPTY_FORM);
      await loadData();
    } catch (err) {
      pushToast({ title: 'Creation failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (u) => {
    try {
      await api.patch(`/users/${u._id}`, { isActive: !u.isActive });
      pushToast({
        title: u.isActive ? 'Account Deactivated' : 'Account Activated',
        body: u.email,
        severity: 'info',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Update failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const handleDelete = async (u) => {
    if (!window.confirm(`Permanently delete ${u.email}?`)) return;
    try {
      await api.delete(`/users/${u._id}`);
      pushToast({ title: 'User removed', severity: 'warning' });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const toggleChannelAssign = (destId) => {
    setForm((prev) => {
      const exists = prev.assignedDestinationChannels.includes(destId);
      return {
        ...prev,
        assignedDestinationChannels: exists
          ? prev.assignedDestinationChannels.filter((id) => id !== destId)
          : [...prev.assignedDestinationChannels, destId],
      };
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Users className="w-6 h-6 text-sgh-600" /> Admin Management
          </h1>
          <p className="text-sm text-slate-500">
            Manage Super Admin, Admin, and Moderator RBAC accounts and assigned destination channels.
          </p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="btn-primary self-start sm:self-auto">
          <Plus className="w-4 h-4" /> Add Team Member
        </button>
      </div>

      {loading ? (
        <TableSkeleton />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 uppercase">
                <th className="py-3.5 px-4">Name & Email</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Assigned Channels</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Last Login</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3.5 px-4">
                    <p className="font-semibold">{u.name}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sgh-50 text-sgh-700 dark:bg-sgh-950/60 dark:text-sgh-300 capitalize">
                      <Shield className="w-3 h-3" /> {u.role.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                    {u.role === 'super_admin'
                      ? 'All Channels'
                      : u.role === 'moderator'
                      ? 'Drafts & Review Only (No Publish)'
                      : u.assignedDestinationChannels?.length
                      ? u.assignedDestinationChannels.map((c) => c.name || c).join(', ')
                      : 'All Channels'}
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        u.isActive
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                      }`}
                    >
                      {u.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-500">
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleActive(u)}
                        className="btn-secondary text-xs py-1 px-2.5"
                        title={u.isActive ? 'Deactivate' : 'Activate'}
                      >
                        {u.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(u)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form onSubmit={handleCreate} className="w-full max-w-md glass-card bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Add Team Account</h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <input
                required
                className="input-field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input
                required
                type="email"
                className="input-field"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Password (min 8 chars) *</label>
              <input
                required
                minLength={8}
                type="password"
                className="input-field"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Role *</label>
              <select
                className="input-field"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="super_admin">Super Admin (Full Control)</option>
                <option value="admin">Admin (Approve, Schedule & Publish)</option>
                <option value="moderator">Moderator (Edit & Submit Drafts Only)</option>
              </select>
            </div>

            {form.role === 'admin' && destinations.length > 0 && (
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Restrict to Destination Channels (Leave unchecked for all)
                </label>
                <div className="space-y-1.5 max-h-32 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                  {destinations.map((d) => (
                    <label key={d._id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={form.assignedDestinationChannels.includes(d._id)}
                        onChange={() => toggleChannelAssign(d._id)}
                      />
                      {d.name} ({d.category})
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
