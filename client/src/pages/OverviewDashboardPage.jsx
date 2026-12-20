import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Radio,
  Send,
  Inbox,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  CopyX,
  AlertOctagon,
  Wifi,
  ArrowRight,
  ThumbsUp,
  Snowflake,
  Sparkles,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import api from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useTheme } from '../context/ThemeContext';
import { CardSkeleton } from '../components/SkeletonLoader';
import { StatusBadge, CategoryBadge } from '../components/StatusBadge';

const PIE_COLORS = ['#1d5ee8', '#8b5cf6', '#10b981', '#f59e0b', '#e11d48', '#64748b'];

function useChristmasCountdown() {
  const getRemaining = () => {
    const now = new Date();
    let target = new Date(now.getFullYear(), 11, 25, 0, 0, 0); // Dec 25
    if (now > target) {
      target = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0); // New Year fallback
    }
    const diff = Math.max(0, target.getTime() - now.getTime());
    return {
      label: target.getMonth() === 11 ? 'CHRISTMAS COUNTDOWN' : 'NEW YEAR COUNTDOWN',
      days: String(Math.floor(diff / 86400000)).padStart(2, '0'),
      hrs: String(Math.floor((diff / 3600000) % 24)).padStart(2, '0'),
      mins: String(Math.floor((diff / 60000) % 60)).padStart(2, '0'),
      secs: String(Math.floor((diff / 1000) % 60)).padStart(2, '0'),
    };
  };

  const [timeLeft, setTimeLeft] = useState(getRemaining);

  useEffect(() => {
    const id = setInterval(() => setTimeLeft(getRemaining()), 1000);
    return () => clearInterval(id);
  }, []);

  return timeLeft;
}

export default function OverviewDashboardPage() {
  const { lastMessageEvent } = useSocket();
  const { winterMode } = useTheme();
  const countdown = useChristmasCountdown();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchOverview = useCallback(async () => {
    try {
      const { data: res } = await api.get('/analytics/overview');
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview, lastMessageEvent]);

  const stats = data?.stats || {};
  const charts = data?.charts || {};

  const kpiCards = [
    { label: 'Notice Sources', value: stats.totalNoticeSources ?? stats.totalSourceChannels ?? 0, icon: Radio, color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/40', to: '/notice-sources' },
    { label: 'Destination Channels', value: stats.totalDestinationChannels ?? 0, icon: Send, color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40', to: '/destination-channels' },
    { label: 'Detected Today', value: stats.messagesDetectedToday ?? 0, icon: Inbox, color: 'text-sgh-600 bg-sgh-50 dark:bg-sgh-950/40', to: '/incoming' },
    { label: 'Pending Approvals', value: stats.pendingApprovals ?? 0, icon: ShieldCheck, color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40', to: '/pending-approvals' },
    { label: 'Approved Queue', value: stats.approvedMessages ?? 0, icon: ThumbsUp, color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/40', to: '/scheduled' },
    { label: 'Published Messages', value: stats.publishedMessages ?? 0, icon: CheckCircle2, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40', to: '/published' },
    { label: 'Rejected Messages', value: stats.rejectedMessages ?? 0, icon: XCircle, color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/40', to: '/rejected' },
    { label: 'Duplicates Blocked', value: stats.duplicateMessagesBlocked ?? 0, icon: CopyX, color: 'text-orange-600 bg-orange-50 dark:bg-orange-950/40', to: '/duplicates' },
    { label: 'Failed Publishes', value: stats.failedMessages ?? 0, icon: AlertOctagon, color: 'text-red-600 bg-red-50 dark:bg-red-950/40', to: '/pending-approvals' },
    { label: 'Publishing Mode', value: 'Zero-Ban Safe', icon: Wifi, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40', to: '/notice-sources', isText: true },
  ];

  return (
    <div className="space-y-6">
      {/* Festive Winter & Christmas Hero Section (inspired by Abekus Winter Dashboard) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0e2240] via-[#173766] to-[#7f1d2e] text-white p-6 sm:p-7 shadow-xl border border-white/15">
          {/* Decorative festive snow & stars SVG backdrop */}
          <div aria-hidden="true" className="absolute -right-8 -top-8 w-56 h-56 rounded-full bg-rose-500/20 blur-3xl pointer-events-none" />
          <div aria-hidden="true" className="absolute right-12 bottom-0 w-44 h-44 rounded-full bg-sky-400/20 blur-3xl pointer-events-none" />
          {winterMode && (
            <div aria-hidden="true" className="absolute right-5 top-4 opacity-20 pointer-events-none">
              <Snowflake className="w-28 h-28 text-sky-200" />
            </div>
          )}

          <div className="relative z-10 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/90 text-white shadow">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                LIVE NOW
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 text-amber-200 backdrop-blur">
                🎄 DECEMBER WINTER EDITION • STUDY GROUP HUB
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              SGH Auto Publisher — Winter Command Center
            </h1>
            <p className="text-xs sm:text-sm text-sky-100/85 max-w-2xl leading-relaxed">
              Live BTEUP, AKTU, UP Scholarship, Diploma Jobs &amp; Apprenticeship notice automation powered by Gemini AI with mandatory Admin approval and 100% ban-safe semi-automated publishing.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Link
                to="/pending-approvals"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0f2342] font-bold text-xs sm:text-sm transition shadow-lg"
              >
                <ShieldCheck className="w-4 h-4" />
                Review Pending Approvals ({stats.pendingApprovals ?? 0})
              </Link>
              <Link
                to="/notice-sources"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs sm:text-sm transition border border-white/20"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                Open Notice Sources Hub
              </Link>
            </div>
          </div>
        </div>

        {/* Right Festive Countdown & Safe Status Card (matching reference widget!) */}
        <div className="glass-card p-5 flex flex-col justify-between gap-4">
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
                Safe Semi-Automation Active
              </p>
              <p className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                {stats.totalNoticeSources ?? 0} live collectors auto-scanning every 10 mins.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold tracking-widest uppercase text-slate-500 dark:text-slate-400 text-center">
              🎅 {countdown.label}
            </p>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { v: countdown.days, l: 'DAYS' },
                { v: countdown.hrs, l: 'HRS' },
                { v: countdown.mins, l: 'MIN' },
                { v: countdown.secs, l: 'SEC' },
              ].map((unit) => (
                <div key={unit.l} className="space-y-1">
                  <div className="py-2.5 rounded-xl bg-[#0e2240] dark:bg-slate-950 text-white font-extrabold text-lg sm:text-xl tracking-wider shadow-inner border border-sky-900/60">
                    {unit.v}
                  </div>
                  <p className="text-[10px] font-semibold text-slate-400">{unit.l}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      {loading ? (
        <CardSkeleton count={8} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {kpiCards.map((card, i) => {
            const Icon = card.icon;
            return (
              <motion.div
                key={card.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
              >
                <Link
                  to={card.to}
                  className="block glass-card p-4 hover:border-amber-400/70 hover:-translate-y-0.5 transition-all group"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                      {card.label}
                    </span>
                    <div className={`p-2 rounded-xl ${card.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>
                  <p className={`font-extrabold ${card.isText ? 'text-base capitalize' : 'text-2xl'}`}>
                    {card.value}
                  </p>
                </Link>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold text-base">7-Day Detection &amp; Publishing Activity</h2>
              <p className="text-xs text-slate-500">Detected vs Approved vs Published notices</p>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">
              Approval Rate: {stats.approvalRate ?? 0}%
            </span>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.dailyActivity || []}>
                <defs>
                  <linearGradient id="gradDetected" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1d5ee8" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#1d5ee8" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradPublished" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.18} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Area type="monotone" dataKey="detected" name="Detected" stroke="#1d5ee8" fill="url(#gradDetected)" strokeWidth={2} />
                <Area type="monotone" dataKey="published" name="Published" stroke="#10b981" fill="url(#gradPublished)" strokeWidth={2} />
                <Area type="monotone" dataKey="duplicates" name="Duplicates" stroke="#f59e0b" fill="transparent" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card p-5">
          <h2 className="font-semibold text-base mb-1">Category Distribution</h2>
          <p className="text-xs text-slate-500 mb-4">BTEUP, AKTU, Diploma Job, Scholarship, Admission</p>
          <div className="h-72">
            {(charts.categoryDistribution || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No notices classified yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts.categoryDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={4}
                  >
                    {charts.categoryDistribution.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Channel Publishing + Recent Notices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card p-5">
          <h2 className="font-semibold text-base mb-1">Channel-Wise Publishing</h2>
          <p className="text-xs text-slate-500 mb-4">Safe Semi-Automated deliveries per channel</p>
          <div className="h-64">
            {(charts.channelPublishing || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No published messages yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.channelPublishing}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.18} />
                  <XAxis dataKey="channelName" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="publishedCount" name="Published" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-base">Recent Notices</h2>
            <Link to="/incoming" className="text-xs text-sgh-600 hover:underline inline-flex items-center gap-1">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {(data?.recentMessages || []).length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-10">
                No notices ingested yet. Open Notice Sources Hub to scan official portals or upload a notice.
              </p>
            ) : (
              data.recentMessages.map((m) => (
                <div
                  key={m._id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">
                      {m.aiResult?.title || m.originalText?.slice(0, 60) || 'Educational Notice'}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {m.sourceChannelName} • {new Date(m.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <CategoryBadge category={m.category} />
                    <StatusBadge status={m.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
