import React, { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import api from '../services/api';
import { CardSkeleton } from '../components/SkeletonLoader';

const COLORS = ['#2f7bf6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#64748b'];

export default function AnalyticsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/analytics/overview')
      .then(({ data: res }) => setData(res))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <CardSkeleton count={4} />;

  const stats = data?.stats || {};
  const charts = data?.charts || {};

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-sgh-600" /> Analytics & Performance
        </h1>
        <p className="text-sm text-slate-500">
          Daily publishing trends, weekly message statistics, category mix, channel metrics, and approval/rejection rates.
        </p>
      </div>

      {/* Rate Highlights */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-5">
          <p className="text-xs text-slate-500">Approval Rate</p>
          <p className="text-3xl font-bold text-emerald-600 mt-1">{stats.approvalRate ?? 0}%</p>
        </div>
        <div className="glass-card p-5">
          <p className="text-xs text-slate-500">Rejection Rate</p>
          <p className="text-3xl font-bold text-rose-600 mt-1">{stats.rejectionRate ?? 0}%</p>
        </div>
        <div className="glass-card p-5">
          <p className="text-xs text-slate-500">Duplicates Prevented</p>
          <p className="text-3xl font-bold text-amber-600 mt-1">{stats.duplicateMessagesBlocked ?? 0}</p>
        </div>
        <div className="glass-card p-5">
          <p className="text-xs text-slate-500">Total Published Notices</p>
          <p className="text-3xl font-bold text-sgh-600 mt-1">{stats.publishedMessages ?? 0}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Daily Publishing Activity */}
        <div className="glass-card p-5">
          <h2 className="font-semibold mb-4">Daily Publishing Activity</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.dailyActivity || []}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Area type="monotone" dataKey="published" name="Published" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                <Area type="monotone" dataKey="approved" name="Approved" stroke="#2f7bf6" fill="#2f7bf6" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Weekly Message Statistics */}
        <div className="glass-card p-5">
          <h2 className="font-semibold mb-4">Weekly Message Statistics</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.dailyActivity || []}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="detected" name="Detected" fill="#2f7bf6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="rejected" name="Rejected" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                <Bar dataKey="duplicates" name="Duplicates" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category-wise Distribution */}
        <div className="glass-card p-5">
          <h2 className="font-semibold mb-4">Category-Wise Distribution</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts.categoryDistribution || []} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={95} label>
                  {(charts.categoryDistribution || []).map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Approval vs Rejection Breakdown */}
        <div className="glass-card p-5">
          <h2 className="font-semibold mb-4">Approval & Queue Outcome Rates</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts.approvalBreakdown || []} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={95}>
                  {(charts.approvalBreakdown || []).map((_, idx) => (
                    <Cell key={idx} fill={['#10b981', '#f43f5e', '#f59e0b', '#fb923c'][idx % 4]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
