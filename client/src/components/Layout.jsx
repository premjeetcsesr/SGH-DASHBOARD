import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Send,
  Inbox,
  ShieldCheck,
  FileEdit,
  CalendarClock,
  CheckCircle2,
  XCircle,
  CopyX,
  Sparkles,
  Users,
  BarChart3,
  ScrollText,
  Settings,
  Bell,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  OctagonAlert,
  ExternalLink,
  Rss,
  Snowflake,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocket } from '../context/SocketContext';
import api, { getErrorMessage } from '../services/api';
import ConfirmDialog from './ConfirmDialog';
import {
  SnowfallOverlay,
  ChristmasLightsBar,
  SidebarSnowCap,
  SantaHatLogo,
} from './WinterDecorations';

const NAV_SECTIONS = [
  {
    label: 'Command Center',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/ai-caption-studio', label: 'AI Create Caption', icon: Sparkles, badge: 'AI', badgeColor: 'bg-gradient-to-r from-amber-400 to-rose-500 text-[#0f2342]' },
      { to: '/admin-chat', label: 'Admin Live Chat', icon: MessageSquare, dynamicOnline: true },
      { to: '/notice-sources', label: 'Notice Sources Hub', icon: Rss, badge: 'Live', badgeColor: 'bg-rose-500 text-white' },
      { to: '/destination-channels', label: 'Destination Channels', icon: Send },
    ],
  },
  {
    label: 'Approval Pipeline',
    items: [
      { to: '/pending-approvals', label: 'Pending Approvals', icon: ShieldCheck, badge: 'Gate', badgeColor: 'bg-amber-400 text-[#0f2342]' },
      { to: '/incoming', label: 'Incoming Messages', icon: Inbox },
      { to: '/drafts', label: 'Draft Messages', icon: FileEdit },
      { to: '/scheduled', label: 'Scheduled Posts', icon: CalendarClock },
      { to: '/published', label: 'Published Messages', icon: CheckCircle2 },
      { to: '/rejected', label: 'Rejected Messages', icon: XCircle },
      { to: '/duplicates', label: 'Duplicate Messages', icon: CopyX },
    ],
  },
  {
    label: 'Intelligence & Admin',
    items: [
      { to: '/ai-settings', label: 'AI Prompt Settings', icon: Sparkles, roles: ['super_admin', 'admin'] },
      { to: '/admins', label: 'Admin Management', icon: Users, roles: ['super_admin'] },
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/activity-logs', label: 'Activity Logs', icon: ScrollText, roles: ['super_admin', 'admin'] },
      { to: '/settings', label: 'System Settings', icon: Settings },
    ],
  },
];

export default function Layout() {
  const { user, logout, isAdmin } = useAuth();
  const { darkMode, toggleDarkMode, winterMode, toggleWinterMode } = useTheme();
  const {
    notifications,
    unreadCount,
    onlineUsers,
    unreadChatCount,
    markRead,
    markAllRead,
    toasts,
    dismissToast,
    connected,
    pushToast,
  } = useSocket();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [emergencyStop, setEmergencyStop] = useState(false);
  const [emergencyDialog, setEmergencyDialog] = useState(false);
  const [togglingStop, setTogglingStop] = useState(false);

  useEffect(() => {
    api
      .get('/system-settings')
      .then(({ data }) => setEmergencyStop(Boolean(data.settings?.emergencyStopPublishing)))
      .catch(() => {});
  }, []);

  const handleToggleEmergencyStop = async (reason) => {
    setTogglingStop(true);
    try {
      const next = !emergencyStop;
      const { data } = await api.post('/system-settings/emergency-stop', {
        active: next,
        reason: next ? reason : '',
      });
      setEmergencyStop(Boolean(data.settings?.emergencyStopPublishing));
      pushToast({
        title: next ? 'Emergency Publishing Stop Active' : 'Publishing Resumed',
        body: next
          ? 'All publishing has been halted immediately.'
          : 'Approved messages can now be published again.',
        severity: next ? 'error' : 'success',
      });
      setEmergencyDialog(false);
    } catch (err) {
      pushToast({ title: 'Action failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setTogglingStop(false);
    }
  };

  const userInitial = (user?.name || 'A').trim().charAt(0).toUpperCase();

  const renderSidebarLinks = (isMobile = false) => (
    <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
      {NAV_SECTIONS.map((section) => {
        const visibleItems = section.items.filter(
          (item) => !item.roles || item.roles.includes(user?.role)
        );
        if (visibleItems.length === 0) return null;
        return (
          <div key={section.label}>
            {(!collapsed || isMobile) && (
              <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-sky-200/45">
                {section.label}
              </p>
            )}
            <div className="space-y-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => isMobile && setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all ${
                        isActive
                          ? 'bg-white/10 text-white border border-amber-400/90 shadow-[0_0_16px_rgba(251,191,36,0.18)]'
                          : 'text-sky-100/80 hover:text-white hover:bg-white/8 border border-transparent'
                      }`
                    }
                    title={collapsed && !isMobile ? item.label : undefined}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0 opacity-90" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </span>
                    {(!collapsed || isMobile) && item.dynamicOnline && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-emerald-500 text-white inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        {unreadChatCount > 0 ? `${unreadChatCount} new` : `${onlineUsers.length || 1} on`}
                      </span>
                    )}
                    {(!collapsed || isMobile) && item.badge && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${item.badgeColor}`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#f3f7fc] dark:bg-[#081326] text-slate-900 dark:text-slate-100 relative">
      {/* Gentle Winter Snowfall Overlay */}
      {winterMode && <SnowfallOverlay count={36} />}

      {/* Deep Midnight-Winter Navy Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-gradient-to-b from-[#0e2240] via-[#11284b] to-[#0b1b34] text-white transition-all duration-200 sticky top-0 h-screen z-30 shadow-xl ${
          collapsed ? 'w-[78px]' : 'w-64'
        }`}
      >
        {/* Crisp Snow Drift Cap along top of Sidebar */}
        {winterMode && <SidebarSnowCap />}

        {/* Brand Header with Santa Hat */}
        <div className="px-4 pt-3 pb-3 flex items-center justify-between">
          {!collapsed ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <SantaHatLogo showHat={winterMode} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-extrabold text-sm tracking-tight text-amber-300 truncate">
                    SGH Publisher
                  </p>
                  <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-amber-400 text-[#0f2342] uppercase">
                    PRO
                  </span>
                </div>
                <p className="text-[11px] text-sky-200/70 truncate">Study Group Hub</p>
              </div>
            </div>
          ) : (
            <div className="mx-auto">
              <SantaHatLogo showHat={winterMode} />
            </div>
          )}

          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-sky-200/70 hover:text-white"
              title="Collapse sidebar"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Frosted Profile Card inside Sidebar (matching reference UI) */}
        {!collapsed && (
          <div className="mx-3 mb-2 p-3 rounded-2xl bg-white/8 border border-white/10 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-700 to-amber-900 border-2 border-amber-400/80 flex items-center justify-center font-bold text-sm text-amber-100 shrink-0 shadow">
              {userInitial}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{user?.name || 'Admin'}</p>
              <p className="text-[11px] text-sky-200/70 capitalize truncate">
                {user?.role?.replace('_', ' ')} • Safe Mode
              </p>
            </div>
          </div>
        )}

        {renderSidebarLinks(false)}

        <div className="p-3 border-t border-white/10 flex items-center justify-between gap-2">
          {!collapsed ? (
            <a
              href="https://www.studygrouphub.in"
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 flex items-center justify-between px-3 py-2 rounded-xl text-xs text-sky-200/80 hover:text-amber-300 hover:bg-white/8 transition"
            >
              <span>studygrouphub.in</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="p-2 rounded-lg hover:bg-white/10 text-sky-200 mx-auto"
              title="Expand sidebar"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              className="relative w-72 max-w-[85vw] bg-gradient-to-b from-[#0e2240] to-[#0b1b34] text-white h-full flex flex-col z-10 shadow-2xl"
            >
              {winterMode && <SidebarSnowCap />}
              <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <SantaHatLogo showHat={winterMode} />
                  <span className="font-bold text-sm text-amber-300">SGH Publisher</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderSidebarLinks(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Emergency Stop Global Alert */}
        {emergencyStop && (
          <div className="bg-rose-600 text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 z-40">
            <div className="flex items-center gap-2">
              <OctagonAlert className="w-4 h-4 shrink-0 animate-pulse" />
              <span>
                EMERGENCY PUBLISHING STOP ACTIVE — All publishing is halted until lifted.
              </span>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setEmergencyDialog(true)}
                className="px-3 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-semibold shrink-0"
              >
                Lift Stop
              </button>
            )}
          </div>
        )}

        {/* Crisp Winter Topbar + Hanging Christmas Fairy Lights */}
        <div className="sticky top-0 z-30">
          <header className="h-16 bg-white/90 dark:bg-[#0d1d36]/90 backdrop-blur-md border-b border-sky-100 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="hidden sm:flex items-center gap-2 text-xs font-semibold px-3.5 py-1.5 rounded-full bg-sky-50 dark:bg-slate-800/90 border border-sky-100 dark:border-slate-700 text-slate-700 dark:text-sky-200">
                <span
                  className={`w-2 h-2 rounded-full ${
                    connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                <span>{connected ? 'Live Sync Active' : 'Reconnecting...'}</span>
              </div>

              {winterMode && (
                <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-gradient-to-r from-[#0e2240] to-[#1a3a6b] text-amber-300 border border-amber-400/50 shadow-sm">
                  🎄 Winter Festive Mode
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5">
              {/* Snowflake Winter Toggle (matching reference blue snowflake button!) */}
              <button
                type="button"
                onClick={toggleWinterMode}
                className={`p-2 rounded-full border transition ${
                  winterMode
                    ? 'bg-sky-50 border-sky-200 text-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.3)] dark:bg-sky-950/60 dark:border-sky-700 dark:text-sky-300'
                    : 'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700'
                }`}
                title={winterMode ? 'Disable Snowfall & Christmas Lights' : 'Enable Winter & Christmas Mode'}
              >
                <Snowflake className={`w-4 h-4 ${winterMode ? 'animate-spin' : ''}`} style={{ animationDuration: '9s' }} />
              </button>

              {/* Emergency Stop Pill */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setEmergencyDialog(true)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    emergencyStop
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                  }`}
                  title="Emergency Publishing Stop"
                >
                  <OctagonAlert className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">
                    {emergencyStop ? 'Stop Active' : 'Emergency Stop'}
                  </span>
                </button>
              )}

              {/* Dark / Light Frost Toggle */}
              <button
                type="button"
                onClick={toggleDarkMode}
                className="p-2 rounded-full bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-amber-300 transition"
                title="Toggle Dark / Winter Light Mode"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Notifications Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative p-2 rounded-full bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 transition"
                  title="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 glass-card bg-white dark:bg-[#0f1f3a] shadow-2xl overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="font-semibold text-sm">Notifications ({unreadCount})</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="text-xs text-sgh-600 hover:underline font-medium"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="p-6 text-center text-xs text-slate-500">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n._id}
                            type="button"
                            onClick={() => {
                              if (!n.isRead) markRead(n._id);
                              setNotifOpen(false);
                              if (n.type === 'approval_required') navigate('/pending-approvals');
                              else if (n.type === 'duplicate_detected') navigate('/duplicates');
                              else navigate('/notice-sources');
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition ${
                              !n.isRead ? 'bg-sky-50/50 dark:bg-sky-950/30' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold">{n.title}</p>
                              {!n.isRead && <span className="w-2 h-2 rounded-full bg-sgh-600 mt-1 shrink-0" />}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                              {n.body}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-1">
                              {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Profile Avatar Circle + Logout */}
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
                <div
                  className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-700 to-amber-900 border-2 border-amber-400 flex items-center justify-center text-xs font-bold text-amber-100 shadow-sm"
                  title={`${user?.name} (${user?.role})`}
                >
                  {userInitial}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                  className="p-2 rounded-full hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 text-slate-500 transition"
                  title="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Hanging Multicolored Twinkling Christmas Fairy Lights */}
          {winterMode && <ChristmasLightsBar />}
        </div>

        {/* Page Container */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto relative z-10">
          <Outlet />
        </main>
      </div>

      {/* Live Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className={`pointer-events-auto p-3.5 rounded-2xl shadow-xl border backdrop-blur-md flex items-start justify-between gap-3 ${
                t.severity === 'error'
                  ? 'bg-rose-50/95 border-rose-200 text-rose-900 dark:bg-rose-950/90 dark:border-rose-800 dark:text-rose-100'
                  : t.severity === 'warning'
                  ? 'bg-amber-50/95 border-amber-200 text-amber-900 dark:bg-amber-950/90 dark:border-amber-800 dark:text-amber-100'
                  : t.severity === 'success'
                  ? 'bg-emerald-50/95 border-emerald-200 text-emerald-900 dark:bg-emerald-950/90 dark:border-emerald-800 dark:text-emerald-100'
                  : 'bg-white/95 border-slate-200 text-slate-900 dark:bg-slate-900/95 dark:border-slate-700 dark:text-slate-100'
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold">{t.title}</p>
                {t.body && <p className="text-xs opacity-85 mt-0.5">{t.body}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Emergency Stop Confirmation */}
      <ConfirmDialog
        open={emergencyDialog}
        title={emergencyStop ? 'Lift Emergency Publishing Stop?' : 'Activate Emergency Publishing Stop?'}
        description={
          emergencyStop
            ? 'Publishing of explicitly approved messages will resume immediately.'
            : 'This immediately blocks ALL publishing at the backend level.'
        }
        confirmLabel={emergencyStop ? 'Resume Publishing' : 'STOP ALL PUBLISHING'}
        variant={emergencyStop ? 'primary' : 'danger'}
        requireInput={!emergencyStop}
        inputLabel="Reason for Emergency Stop"
        inputPlaceholder="e.g., Verifying official notice..."
        loading={togglingStop}
        onConfirm={handleToggleEmergencyStop}
        onClose={() => setEmergencyDialog(false)}
      />
    </div>
  );
}
