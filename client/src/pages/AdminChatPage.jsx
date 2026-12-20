import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  MessageSquare,
  Send,
  Users,
  Trash2,
  Circle,
  Sparkles,
  Hash,
  Shield,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

const QUICK_REPLIES = [
  'BTEUP Notice Ready for Approval ✅',
  'AKTU Notice Channel me Post Ho Gaya 📢',
  'Pending Approvals check kar lo pls 👀',
  'UP Scholarship / Job circular verify karo 🔍',
];

function buildDmRoom(idA, idB) {
  return `dm:${[String(idA), String(idB)].sort().join('_')}`;
}

export default function AdminChatPage() {
  const { user, isSuperAdmin } = useAuth();
  const { socket, onlineUsers, clearUnreadChat, pushToast } = useSocket();

  const [team, setTeam] = useState([]);
  const [activePeer, setActivePeer] = useState(null); // null = Team Group Chat ('general')
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [typingUser, setTypingUser] = useState('');

  const bottomRef = useRef(null);
  const typingTimerRef = useRef(null);

  const myId = String(user?._id || user?.id || '');
  const activeRoom = activePeer ? buildDmRoom(myId, activePeer.id) : 'general';

  useEffect(() => {
    clearUnreadChat?.();
  }, [clearUnreadChat]);

  const loadTeam = useCallback(async () => {
    try {
      const { data } = await api.get('/chat/team');
      setTeam(data.team || []);
    } catch {
      // Ignore transient errors
    }
  }, []);

  // Re-sync live online indicators whenever Socket.IO broadcasts onlineUsers
  useEffect(() => {
    loadTeam();
  }, [loadTeam, onlineUsers]);

  const loadMessages = useCallback(async () => {
    setLoadingMsgs(true);
    try {
      const qs = activePeer ? `?peerUserId=${activePeer.id}` : '';
      const { data } = await api.get(`/chat/messages${qs}`);
      setMessages(data.messages || []);
    } catch (err) {
      pushToast({ title: 'Could not load chat', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setLoadingMsgs(false);
    }
  }, [activePeer, pushToast]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUser]);

  // Real-time Socket.IO chat listeners
  useEffect(() => {
    if (!socket) return;

    const handleNew = (msg) => {
      if (msg.room !== activeRoom) return;
      setMessages((prev) => {
        if (prev.some((m) => String(m._id) === String(msg._id))) return prev;
        return [...prev, msg];
      });
    };

    const handleDeleted = ({ id, room }) => {
      if (room !== activeRoom) return;
      setMessages((prev) => prev.filter((m) => String(m._id) !== String(id)));
    };

    const handleTyping = ({ room, userId, userName, isTyping }) => {
      if (room !== activeRoom || String(userId) === myId) return;
      setTypingUser(isTyping ? userName : '');
    };

    socket.on('chat:message_new', handleNew);
    socket.on('chat:message_deleted', handleDeleted);
    socket.on('chat:typing', handleTyping);

    return () => {
      socket.off('chat:message_new', handleNew);
      socket.off('chat:message_deleted', handleDeleted);
      socket.off('chat:typing', handleTyping);
    };
  }, [socket, activeRoom, myId]);

  const emitTyping = (isTyping) => {
    if (!socket) return;
    socket.emit('chat:typing', {
      room: activeRoom,
      recipientId: activePeer ? activePeer.id : null,
      isTyping,
    });
  };

  const handleInputChange = (val) => {
    setText(val);
    emitTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
  };

  const handleSend = async (e, overrideText = null) => {
    e?.preventDefault();
    const payloadText = (overrideText !== null ? overrideText : text).trim();
    if (!payloadText || sending) return;

    setSending(true);
    emitTyping(false);
    try {
      const { data } = await api.post('/chat/messages', {
        text: payloadText,
        peerUserId: activePeer ? activePeer.id : null,
      });
      if (overrideText === null) setText('');
      // Optimistically append if socket hasn't delivered yet
      setMessages((prev) => {
        if (prev.some((m) => String(m._id) === String(data.message._id))) return prev;
        return [...prev, data.message];
      });
    } catch (err) {
      pushToast({ title: 'Message failed', body: getErrorMessage(err), severity: 'error' });
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (msgId) => {
    try {
      await api.delete(`/chat/messages/${msgId}`);
      setMessages((prev) => prev.filter((m) => String(m._id) !== String(msgId)));
    } catch (err) {
      pushToast({ title: 'Delete failed', body: getErrorMessage(err), severity: 'error' });
    }
  };

  const onlineIds = new Set(onlineUsers.map((u) => String(u.id)));
  const mergedTeam = team.map((member) => ({
    ...member,
    isOnline: onlineIds.has(String(member.id)) || member.isOnline,
  }));
  const onlineCount = mergedTeam.filter((m) => m.isOnline).length;
  const activePeerOnline = activePeer
    ? mergedTeam.find((m) => String(m.id) === String(activePeer.id))?.isOnline
    : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-emerald-600" /> Admin Live Chat
          </h1>
          <p className="text-sm text-slate-500">
            Real-time team coordination for Super Admins, Admins &amp; Moderators — see who is online right now.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 self-start sm:self-auto">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
          {onlineCount} Team Member{onlineCount === 1 ? '' : 's'} Online Now
        </div>
      </div>

      {/* Main Chat Container */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[72vh] min-h-[520px]">
        {/* LEFT: Team Online Roster & Rooms */}
        <div className="lg:col-span-4 xl:col-span-3 glass-card p-3.5 flex flex-col overflow-hidden">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-2">
            Group Channel
          </p>

          <button
            type="button"
            onClick={() => setActivePeer(null)}
            className={`w-full flex items-center justify-between gap-2.5 p-3 rounded-xl text-left transition mb-4 ${
              !activePeer
                ? 'bg-[#0e2240] text-white shadow border border-amber-400/80'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Hash className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">Team Notice Room</p>
                <p className={`text-[11px] truncate ${!activePeer ? 'text-sky-200/80' : 'text-slate-500'}`}>
                  All Admins &amp; Moderators
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white shrink-0">
              {onlineCount} live
            </span>
          </button>

          <div className="flex items-center justify-between px-2 mb-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" /> Team Members ({mergedTeam.length})
            </p>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {mergedTeam.map((member) => {
              const isMe = String(member.id) === myId;
              const isSelected = activePeer && String(activePeer.id) === String(member.id);
              const initial = (member.name || 'A').charAt(0).toUpperCase();

              return (
                <button
                  key={member.id}
                  type="button"
                  disabled={isMe}
                  onClick={() => !isMe && setActivePeer(member)}
                  className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl text-left transition ${
                    isSelected
                      ? 'bg-[#0e2240] text-white border border-amber-400/80'
                      : isMe
                      ? 'bg-slate-50 dark:bg-slate-800/40 cursor-default'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-700 to-amber-900 text-amber-100 font-bold text-xs flex items-center justify-center border border-amber-400/60">
                        {initial}
                      </div>
                      <span
                        className={`w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 absolute -bottom-0.5 -right-0.5 ${
                          member.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                        title={member.isOnline ? 'Online' : 'Offline'}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">
                        {member.name} {isMe ? '(You)' : ''}
                      </p>
                      <p
                        className={`text-[10px] capitalize truncate ${
                          isSelected ? 'text-sky-200/80' : 'text-slate-500'
                        }`}
                      >
                        {member.role?.replace('_', ' ')}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      member.isOnline
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {member.isOnline ? 'Online' : 'Offline'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Live Message Thread */}
        <div className="lg:col-span-8 xl:col-span-9 glass-card flex flex-col overflow-hidden">
          {/* Chat Room Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0e2240] text-amber-300 font-bold flex items-center justify-center shrink-0">
                {activePeer ? activePeer.name.charAt(0).toUpperCase() : <Hash className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-sm truncate">
                  {activePeer ? activePeer.name : 'Team Notice Room (All Admins)'}
                </h2>
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  {activePeer ? (
                    <>
                      <Circle
                        className={`w-2.5 h-2.5 fill-current ${
                          activePeerOnline ? 'text-emerald-500' : 'text-slate-400'
                        }`}
                      />
                      {activePeerOnline ? 'Online right now' : 'Offline — message will be saved'}
                    </>
                  ) : (
                    <>
                      <Circle className="w-2.5 h-2.5 fill-current text-emerald-500" />
                      {onlineCount} online • Live Socket.IO chat
                    </>
                  )}
                </p>
              </div>
            </div>
            {typingUser && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium animate-pulse">
                {typingUser} is typing...
              </span>
            )}
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/50 dark:bg-[#081326]/50">
            {loadingMsgs ? (
              <p className="text-xs text-slate-400 text-center py-10">Loading chat history...</p>
            ) : messages.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <MessageSquare className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No messages yet in this chat!
                </p>
                <p className="text-xs text-slate-400">
                  Say hi or coordinate notice approvals with your Study Group Hub team live.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const isMine = String(m.sender) === myId;
                const canDelete = isMine || isSuperAdmin;
                return (
                  <div
                    key={m._id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 shadow-sm group relative ${
                        isMine
                          ? 'bg-[#0e2240] text-white rounded-br-sm border border-sky-900'
                          : 'bg-white dark:bg-[#112445] text-slate-900 dark:text-slate-100 rounded-bl-sm border border-slate-200/80 dark:border-slate-700/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <span
                          className={`text-[11px] font-bold flex items-center gap-1 ${
                            isMine ? 'text-amber-300' : 'text-sgh-600 dark:text-sky-300'
                          }`}
                        >
                          {m.senderName}
                          <span className="text-[9px] font-semibold opacity-75 uppercase inline-flex items-center gap-0.5">
                            <Shield className="w-2.5 h-2.5" /> {m.senderRole?.replace('_', ' ')}
                          </span>
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(m._id)}
                            className="opacity-0 group-hover:opacity-100 transition text-rose-400 hover:text-rose-500 p-0.5"
                            title="Delete message"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm whitespace-pre-wrap break-words leading-relaxed">
                        {m.text}
                      </p>
                      <p
                        className={`text-[10px] mt-1 text-right ${
                          isMine ? 'text-sky-200/60' : 'text-slate-400'
                        }`}
                      >
                        {m.createdAt
                          ? new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ''}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick Team Notice Replies */}
          <div className="px-4 pt-2.5 pb-1 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5 bg-white dark:bg-[#0d1d36]">
            {QUICK_REPLIES.map((qr) => (
              <button
                key={qr}
                type="button"
                onClick={() => handleSend(null, qr)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-sky-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition inline-flex items-center gap-1"
              >
                <Sparkles className="w-2.5 h-2.5 text-amber-500" /> {qr}
              </button>
            ))}
          </div>

          {/* Message Input Bar */}
          <form
            onSubmit={handleSend}
            className="p-3.5 bg-white dark:bg-[#0d1d36] flex items-center gap-2.5"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder={
                activePeer
                  ? `Message ${activePeer.name} live...`
                  : 'Write a live message to all admins...'
              }
              className="input-field flex-1 py-2.5"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="btn-success py-2.5 px-4 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
