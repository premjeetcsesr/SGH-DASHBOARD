const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const logger = require('../utils/logger');

let ioInstance = null;

// Live online presence map: userId -> { id, name, email, role, socketIds: Set, connectedAt }
const onlineUsersMap = new Map();

function getOnlineUsersList() {
  return Array.from(onlineUsersMap.values()).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    connectedAt: u.connectedAt,
    isOnline: true,
  }));
}

function broadcastOnlineUsers() {
  if (!ioInstance) return;
  ioInstance.to('admins').emit('chat:online_users', {
    users: getOnlineUsersList(),
    count: onlineUsersMap.size,
  });
}

function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.allowedOrigins || env.clientUrl.split(',').map((o) => o.trim().replace(/\/+$/, '')),
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Authenticate Socket.IO clients with JWT
  ioInstance.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('Authentication token required'));
      }

      const decoded = jwt.verify(token, env.jwtSecret);
      const user = await User.findById(decoded.sub);
      if (!user || !user.isActive) {
        return next(new Error('Invalid or inactive user'));
      }

      socket.user = {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
      };
      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const u = socket.user;
    logger.info({ userId: u.id, role: u.role }, 'Socket client connected');
    socket.join('admins');
    socket.join(`role:${u.role}`);
    socket.join(`user:${u.id}`);

    // Register online presence
    const existing = onlineUsersMap.get(u.id);
    if (existing) {
      existing.socketIds.add(socket.id);
    } else {
      onlineUsersMap.set(u.id, {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        socketIds: new Set([socket.id]),
        connectedAt: new Date().toISOString(),
      });
    }
    broadcastOnlineUsers();

    // Live typing indicator for Team Chat / DMs
    socket.on('chat:typing', ({ room = 'general', recipientId = null, isTyping = false } = {}) => {
      const payload = {
        room,
        userId: u.id,
        userName: u.name,
        isTyping: Boolean(isTyping),
      };
      if (recipientId) {
        ioInstance.to(`user:${recipientId}`).emit('chat:typing', payload);
      } else {
        socket.to('admins').emit('chat:typing', payload);
      }
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ userId: u.id, reason }, 'Socket client disconnected');
      const entry = onlineUsersMap.get(u.id);
      if (entry) {
        entry.socketIds.delete(socket.id);
        if (entry.socketIds.size === 0) {
          onlineUsersMap.delete(u.id);
        }
      }
      broadcastOnlineUsers();
    });
  });

  return ioInstance;
}

function getIO() {
  return ioInstance;
}

function emitToAdmins(event, payload) {
  if (!ioInstance) return;
  ioInstance.to('admins').emit(event, payload);
}

function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${String(userId)}`).emit(event, payload);
}

module.exports = {
  initSocketServer,
  getIO,
  emitToAdmins,
  emitToUser,
  getOnlineUsersList,
};
