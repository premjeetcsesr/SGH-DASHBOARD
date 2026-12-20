import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import Layout from './components/Layout';

// All 17 Required Dashboard Pages
import LoginPage from './pages/LoginPage';
import OverviewDashboardPage from './pages/OverviewDashboardPage';
import AICaptionStudioPage from './pages/AICaptionStudioPage';
import AdminChatPage from './pages/AdminChatPage';
import NoticeSourcesPage from './pages/NoticeSourcesPage';
import DestinationChannelsPage from './pages/DestinationChannelsPage';
import IncomingMessagesPage from './pages/IncomingMessagesPage';
import PendingApprovalsPage from './pages/PendingApprovalsPage';
import DraftMessagesPage from './pages/DraftMessagesPage';
import ScheduledPostsPage from './pages/ScheduledPostsPage';
import PublishedMessagesPage from './pages/PublishedMessagesPage';
import RejectedMessagesPage from './pages/RejectedMessagesPage';
import DuplicateMessagesPage from './pages/DuplicateMessagesPage';
import AISettingsPage from './pages/AISettingsPage';
import AdminManagementPage from './pages/AdminManagementPage';
import AnalyticsPage from './pages/AnalyticsPage';
import ActivityLogsPage from './pages/ActivityLogsPage';
import SystemSettingsPage from './pages/SystemSettingsPage';

function ProtectedRoute({ children, roles }) {
  const { isAuthenticated, loading, user } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading SGH Auto Publisher...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user?.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SocketProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<OverviewDashboardPage />} />
                <Route path="ai-caption-studio" element={<AICaptionStudioPage />} />
                <Route path="admin-chat" element={<AdminChatPage />} />
                <Route path="notice-sources" element={<NoticeSourcesPage />} />
                <Route path="destination-channels" element={<DestinationChannelsPage />} />
                <Route path="incoming" element={<IncomingMessagesPage />} />
                <Route path="pending-approvals" element={<PendingApprovalsPage />} />
                <Route path="drafts" element={<DraftMessagesPage />} />
                <Route path="scheduled" element={<ScheduledPostsPage />} />
                <Route path="published" element={<PublishedMessagesPage />} />
                <Route path="rejected" element={<RejectedMessagesPage />} />
                <Route path="duplicates" element={<DuplicateMessagesPage />} />
                <Route
                  path="ai-settings"
                  element={
                    <ProtectedRoute roles={['super_admin', 'admin']}>
                      <AISettingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="admins"
                  element={
                    <ProtectedRoute roles={['super_admin']}>
                      <AdminManagementPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="analytics" element={<AnalyticsPage />} />
                <Route
                  path="activity-logs"
                  element={
                    <ProtectedRoute roles={['super_admin', 'admin']}>
                      <ActivityLogsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="settings" element={<SystemSettingsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </SocketProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
