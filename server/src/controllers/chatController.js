const User = require('../models/User');
const AdminChatMessage = require('../models/AdminChatMessage');
const { AppError } = require('../middleware/errorHandler');
const {
  emitToAdmins,
  emitToUser,
  getOnlineUsersList,
} = require('../sockets/socketServer');

function buildDmRoomId(userIdA, userIdB) {
  const sorted = [String(userIdA), String(userIdB)].sort();
  return `dm:${sorted[0]}_${sorted[1]}`;
}

async function listTeamPresence(req, res, next) {
  try {
    const users = await User.find({ isActive: true })
      .select('name email role lastLoginAt')
      .sort({ role: 1, name: 1 })
      .lean();

    const onlineList = getOnlineUsersList();
    const onlineSet = new Set(onlineList.map((u) => String(u.id)));

    const team = users.map((u) => ({
      id: String(u._id),
      _id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      lastLoginAt: u.lastLoginAt,
      isOnline: onlineSet.has(String(u._id)),
    }));

    // Sort online users to the top
    team.sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.name.localeCompare(b.name));

    res.json({
      success: true,
      team,
      onlineCount: team.filter((t) => t.isOnline).length,
    });
  } catch (err) {
    next(err);
  }
}

async function listChatMessages(req, res, next) {
  try {
    const { peerUserId, limit = 80 } = req.query;
    const room = peerUserId
      ? buildDmRoomId(req.user._id, peerUserId)
      : 'general';

    const limitNum = Math.min(200, Math.max(10, parseInt(limit, 10) || 80));
    const messages = await AdminChatMessage.find({ room })
      .sort({ createdAt: -1 })
      .limit(limitNum)
      .lean();

    res.json({
      success: true,
      room,
      messages: messages.reverse(),
    });
  } catch (err) {
    next(err);
  }
}

async function sendChatMessage(req, res, next) {
  try {
    const { text, peerUserId = null } = req.body;
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      throw new AppError('Message text cannot be empty.', 400, 'EMPTY_MESSAGE');
    }

    let room = 'general';
    let recipient = null;

    if (peerUserId) {
      const peer = await User.findById(peerUserId).select('_id isActive').lean();
      if (!peer || !peer.isActive) {
        throw new AppError('Recipient admin not found.', 404, 'RECIPIENT_NOT_FOUND');
      }
      room = buildDmRoomId(req.user._id, peer._id);
      recipient = peer._id;
    }

    const msg = await AdminChatMessage.create({
      room,
      sender: req.user._id,
      senderName: req.user.name,
      senderRole: req.user.role,
      recipient,
      text: cleanText,
      readBy: [req.user._id],
    });

    const payload = msg.toObject();

    if (recipient) {
      emitToUser(req.user._id, 'chat:message_new', payload);
      if (String(recipient) !== String(req.user._id)) {
        emitToUser(recipient, 'chat:message_new', payload);
      }
    } else {
      emitToAdmins('chat:message_new', payload);
    }

    res.status(201).json({ success: true, message: payload });
  } catch (err) {
    next(err);
  }
}

async function deleteChatMessage(req, res, next) {
  try {
    const msg = await AdminChatMessage.findById(req.params.id);
    if (!msg) {
      throw new AppError('Chat message not found', 404, 'CHAT_MESSAGE_NOT_FOUND');
    }

    const isOwner = String(msg.sender) === String(req.user._id);
    if (!isOwner && req.user.role !== 'super_admin') {
      throw new AppError('Only the sender or a Super Admin can delete this message.', 403, 'FORBIDDEN');
    }

    const room = msg.room;
    const recipient = msg.recipient;
    const sender = msg.sender;
    await AdminChatMessage.findByIdAndDelete(msg._id);

    const payload = { id: String(msg._id), room };
    if (recipient) {
      emitToUser(sender, 'chat:message_deleted', payload);
      emitToUser(recipient, 'chat:message_deleted', payload);
    } else {
      emitToAdmins('chat:message_deleted', payload);
    }

    res.json({ success: true, message: 'Chat message deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  buildDmRoomId,
  listTeamPresence,
  listChatMessages,
  sendChatMessage,
  deleteChatMessage,
};
