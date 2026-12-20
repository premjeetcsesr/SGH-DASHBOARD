const DestinationChannel = require('../models/DestinationChannel');
const PublishingLog = require('../models/PublishingLog');
const { AppError } = require('../middleware/errorHandler');
const { recordActivity } = require('../services/auditService');

function extractInviteCode(input = '') {
  const trimmed = String(input || '').trim();
  const match = trimmed.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  return match ? match[1] : '';
}

async function listDestinationChannels(req, res, next) {
  try {
    const destinations = await DestinationChannel.find()
      .sort({ isDefaultSeed: -1, createdAt: 1 })
      .lean();
    res.json({ success: true, channels: destinations });
  } catch (err) {
    next(err);
  }
}

async function createDestinationChannel(req, res, next) {
  try {
    const {
      name,
      channelUrl,
      category,
      description,
      customPrompt,
      brandingHeader,
      brandingFooter,
      preferredLanguage,
      publishingEnabled,
      scheduleConfig,
    } = req.body;

    const inviteCode = extractInviteCode(channelUrl || '');
    const channel = await DestinationChannel.create({
      name,
      inviteCode,
      channelUrl,
      category: category || 'General Update',
      description: description || '',
      customPrompt: customPrompt || '',
      brandingHeader: brandingHeader || '',
      brandingFooter:
        brandingFooter || '📚 Study Group Hub | https://www.studygrouphub.in',
      preferredLanguage: preferredLanguage || 'Hinglish',
      publishingEnabled: publishingEnabled !== undefined ? publishingEnabled : true,
      scheduleConfig: scheduleConfig || undefined,
      createdBy: req.user._id,
    });

    await recordActivity({
      actor: req.user,
      action: 'destination_channel.created',
      resourceType: 'DestinationChannel',
      resourceId: channel._id,
      details: { name: channel.name, category: channel.category },
      req,
    });

    res.status(201).json({ success: true, channel });
  } catch (err) {
    next(err);
  }
}

async function updateDestinationChannel(req, res, next) {
  try {
    const allowed = [
      'name',
      'channelUrl',
      'category',
      'description',
      'profileImage',
      'customPrompt',
      'brandingHeader',
      'brandingFooter',
      'preferredLanguage',
      'publishingEnabled',
      'scheduleConfig',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    if (updates.channelUrl) {
      updates.inviteCode = extractInviteCode(updates.channelUrl);
    }

    const updated = await DestinationChannel.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw new AppError('Destination channel not found', 404, 'DESTINATION_CHANNEL_NOT_FOUND');
    }

    await recordActivity({
      actor: req.user,
      action: 'destination_channel.updated',
      resourceType: 'DestinationChannel',
      resourceId: updated._id,
      details: updates,
      req,
    });

    res.json({ success: true, channel: updated });
  } catch (err) {
    next(err);
  }
}

async function deleteDestinationChannel(req, res, next) {
  try {
    const deleted = await DestinationChannel.findByIdAndDelete(req.params.id);
    if (!deleted) {
      throw new AppError('Destination channel not found', 404, 'DESTINATION_CHANNEL_NOT_FOUND');
    }

    await recordActivity({
      actor: req.user,
      action: 'destination_channel.deleted',
      resourceType: 'DestinationChannel',
      resourceId: deleted._id,
      severity: 'warning',
      details: { name: deleted.name },
      req,
    });

    res.json({ success: true, message: 'Destination channel deleted.' });
  } catch (err) {
    next(err);
  }
}

async function getDestinationPublishingHistory(req, res, next) {
  try {
    const logs = await PublishingLog.find({ destinationChannel: req.params.id })
      .populate('message', 'aiResult.title category status publishedAt')
      .populate('initiatedBy', 'name email role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, logs });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  extractInviteCode,
  listDestinationChannels,
  createDestinationChannel,
  updateDestinationChannel,
  deleteDestinationChannel,
  getDestinationPublishingHistory,
};
