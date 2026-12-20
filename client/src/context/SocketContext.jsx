import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import api from '../services/api';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { token, isAuthenticated } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [lastMessageEvent, setLastMessageEvent] = useState(null);
  const toastCounter = useRef(0);

  const pushToast = useCallback((toast) => {
    const id = ++toastCounter.current;
    const item = {
      id,
      title: toast.title || 'Notice',
      body: toast.body || '',
      severity: toast.severity || 'info',
    };
    setToasts((prev) => [item, ...prev].slice(0, 5));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const { data } = await api.get('/notifications?limit=30');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore transient load errors
    }
  }, [isAuthenticated]);

  const markRead = useCallback(async (id) => {
    try {
      await api.post(`/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignore
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    fetchNotifications();

    const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;
    const sock = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });

    sock.on('connect', () => setConnected(true));
    sock.on('disconnect', () => setConnected(false));

    sock.on('notification:new', (notif) => {
      setNotifications((prev) => [{ ...notif, isRead: false }, ...prev].slice(0, 50));
      setUnreadCount((c) => c + 1);
      pushToast({
        title: notif.title,
        body: notif.body,
        severity: notif.severity || 'info',
      });
    });

    sock.on('message:updated', (payload) => {
      setLastMessageEvent({ ...payload, ts: Date.now() });
    });

    sock.on('chat:online_users', (payload) => {
      setOnlineUsers(payload?.users || []);
    });

    sock.on('chat:message_new', (chatMsg) => {
      if (!window.location.pathname.startsWith('/admin-chat')) {
        setUnreadChatCount((c) => c + 1);
      }
    });

    setSocket(sock);

    return () => {
      sock.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [isAuthenticated, token, fetchNotifications, pushToast]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        notifications,
        unreadCount,
        onlineUsers,
        unreadChatCount,
        clearUnreadChat: () => setUnreadChatCount(0),
        lastMessageEvent,
        toasts,
        pushToast,
        dismissToast,
        fetchNotifications,
        markRead,
        markAllRead,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
