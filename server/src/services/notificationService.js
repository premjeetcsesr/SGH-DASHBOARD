const Notification = require('../models/Notification');
const { emitToAdmins } = require('../sockets/socketServer');
const logger = require('../utils/logger');

async function createAndEmitNotification({
  type,
  title,
  body,
  severity = 'info',
  relatedMessage = null,
  relatedChannelId = '',
  metadata = {},
}) {
  try {
    const notification = await Notification.create({
      type,
      title,
      body,
      severity,
      relatedMessage,
      relatedChannelId,
      metadata,
    });

    emitToAdmins('notification:new', {
      id: notification._id,
      _id: notification._id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      severity: notification.severity,
      relatedMessage: notification.relatedMessage,
      relatedChannelId: notification.relatedChannelId,
      metadata: notification.metadata,
      createdAt: notification.createdAt,
      readBy: [],
    });

    return notification;
  } catch (err) {
    logger.error({ err, type }, 'Failed to create/emit notification');
    return null;
  }
}

function emitMessageUpdated(message) {
  emitToAdmins('message:updated', {
    id: message._id,
    status: message.status,
    category: message.category,
    contentVersion: message.contentVersion,
    updatedAt: message.updatedAt || new Date(),
  });
}

module.exports = {
  createAndEmitNotification,
  emitMessageUpdated,
};
