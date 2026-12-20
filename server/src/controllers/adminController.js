const User = require('../models/User');
const AISettings = require('../models/AISettings');
const SystemSettings = require('../models/SystemSettings');
const Notification = require('../models/Notification');
const ActivityLog = require('../models/ActivityLog');
const FeedSource = require('../models/FeedSource');
const DestinationChannel = require('../models/DestinationChannel');
const Message = require('../models/Message');
const PublishingLog = require('../models/PublishingLog');
const { AppError } = require('../middleware/errorHandler');
const { encrypt, maskSecret, decrypt } = require('../services/cryptoService');
const { createAndEmitNotification } = require('../services/notificationService');
const { recordActivity } = require('../services/auditService');
const env = require('../config/env');

// ================= ADMIN / USER MANAGEMENT =================

async function listUsers(req, res, next) {
  try {
    const users = await User.find()
      .populate('assignedDestinationChannels', 'name category')
      .sort({ createdAt: -1 });
    res.json({ success: true, users: users.map((u) => u.toSafeJSON()) });
  } catch (err) {
    next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const { name, email, password, role, assignedDestinationChannels = [] } = req.body;
    const passwordHash = await User.hashPassword(password);
    const user = await User.create({
      name,
      email: email.toLowerCase().trim(),
      passwordHash,
      role,
      assignedDestinationChannels,
      createdBy: req.user._id,
    });

    await recordActivity({
      actor: req.user,
      action: 'user.created',
      resourceType: 'User',
      resourceId: user._id,
      details: { email: user.email, role: user.role },
      req,
    });

    res.status(201).json({ success: true, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { name, role, isActive, assignedDestinationChannels, password } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    if (String(user._id) === String(req.user._id) && isActive === false) {
      throw new AppError('You cannot deactivate your own account.', 400, 'SELF_DEACTIVATE_BLOCKED');
    }

    if (name !== undefined) user.name = name;
    if (role !== undefined) user.role = role;
    if (isActive !== undefined) user.isActive = isActive;
    if (assignedDestinationChannels !== undefined) {
      user.assignedDestinationChannels = assignedDestinationChannels;
    }
    if (password) {
      user.passwordHash = await User.hashPassword(password);
    }

    await user.save();

    await recordActivity({
      actor: req.user,
      action: 'user.updated',
      resourceType: 'User',
      resourceId: user._id,
      details: { role: user.role, isActive: user.isActive },
      req,
    });

    res.json({ success: true, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    if (String(req.params.id) === String(req.user._id)) {
      throw new AppError('You cannot delete your own account.', 400, 'SELF_DELETE_BLOCKED');
    }
    const deleted = await User.findByIdAndDelete(req.params.id);
    if (!deleted) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    await recordActivity({
      actor: req.user,
      action: 'user.deleted',
      resourceType: 'User',
      resourceId: deleted._id,
      severity: 'warning',
      details: { email: deleted.email, role: deleted.role },
      req,
    });

    res.json({ success: true, message: 'User removed.' });
  } catch (err) {
    next(err);
  }
}

// ================= AI PROMPT & GEMINI SETTINGS =================

async function getAISettings(req, res, next) {
  try {
    const settings = await AISettings.findOne({ singletonKey: 'default' })
      .select('+encryptedGeminiApiKey +encryptedOpenaiApiKey')
      .populate('channelPrompts.destinationChannel', 'name category')
      .lean();

    let maskedApiKey = '';
    let keySource = 'none';
    if (settings?.encryptedGeminiApiKey) {
      try {
        maskedApiKey = maskSecret(decrypt(settings.encryptedGeminiApiKey));
        keySource = 'database_encrypted';
      } catch {
        maskedApiKey = '****';
      }
    } else if (env.geminiApiKey) {
      maskedApiKey = maskSecret(env.geminiApiKey);
      keySource = 'environment';
    }

    let openaiMaskedApiKey = '';
    let openaiKeySource = 'none';
    if (settings?.encryptedOpenaiApiKey) {
      try {
        openaiMaskedApiKey = maskSecret(decrypt(settings.encryptedOpenaiApiKey));
        openaiKeySource = 'database_encrypted';
      } catch {
        openaiMaskedApiKey = '****';
      }
    } else if (env.openaiApiKey) {
      openaiMaskedApiKey = maskSecret(env.openaiApiKey);
      openaiKeySource = 'environment';
    }

    // NEVER return raw or encrypted API keys to the frontend
    const safeSettings = {
      ...(settings || {}),
      provider: settings?.provider || 'auto',
      openaiModel: settings?.openaiModel || env.openaiModel || 'gpt-4o-mini',
      maskedApiKey,
      keySource,
      isConfigured: Boolean(maskedApiKey),
      openaiMaskedApiKey,
      openaiKeySource,
      openaiConfigured: Boolean(openaiMaskedApiKey),
    };
    delete safeSettings.encryptedGeminiApiKey;
    delete safeSettings.encryptedOpenaiApiKey;

    res.json({ success: true, settings: safeSettings });
  } catch (err) {
    next(err);
  }
}

async function updateAISettings(req, res, next) {
  try {
    const {
      provider,
      openaiApiKey,
      clearOpenaiApiKey,
      openaiModel,
      geminiApiKey,
      clearCustomApiKey,
      model,
      temperature,
      maxOutputTokens,
      defaultSystemPrompt,
      defaultLanguage,
      channelPrompts,
      duplicateSimilarityThreshold,
    } = req.body;

    const updates = { updatedBy: req.user._id };
    if (provider && ['openai', 'gemini', 'auto'].includes(provider)) {
      updates.provider = provider;
    }
    if (openaiModel !== undefined) updates.openaiModel = openaiModel;
    if (model !== undefined) updates.model = model;
    if (temperature !== undefined) updates.temperature = temperature;
    if (maxOutputTokens !== undefined) updates.maxOutputTokens = maxOutputTokens;
    if (defaultSystemPrompt !== undefined) updates.defaultSystemPrompt = defaultSystemPrompt;
    if (defaultLanguage !== undefined) updates.defaultLanguage = defaultLanguage;
    if (channelPrompts !== undefined) updates.channelPrompts = channelPrompts;
    if (duplicateSimilarityThreshold !== undefined) {
      updates.duplicateSimilarityThreshold = duplicateSimilarityThreshold;
    }

    if (clearOpenaiApiKey) {
      updates.encryptedOpenaiApiKey = '';
      updates.hasOpenaiApiKey = false;
    } else if (openaiApiKey && String(openaiApiKey).trim().length > 10) {
      updates.encryptedOpenaiApiKey = encrypt(String(openaiApiKey).trim());
      updates.hasOpenaiApiKey = true;
    }

    if (clearCustomApiKey) {
      updates.encryptedGeminiApiKey = '';
      updates.hasCustomApiKey = false;
    } else if (geminiApiKey && String(geminiApiKey).trim().length > 10) {
      updates.encryptedGeminiApiKey = encrypt(String(geminiApiKey).trim());
      updates.hasCustomApiKey = true;
    }

    const updated = await AISettings.findOneAndUpdate(
      { singletonKey: 'default' },
      { $set: updates },
      { upsert: true, new: true }
    ).lean();

    delete updated.encryptedGeminiApiKey;
    delete updated.encryptedOpenaiApiKey;

    await recordActivity({
      actor: req.user,
      action: 'ai_settings.updated',
      resourceType: 'AISettings',
      details: {
        provider: updated.provider,
        openaiModel: updated.openaiModel,
        model: updated.model,
        openaiKeyRotated: Boolean(openaiApiKey || clearOpenaiApiKey),
        geminiKeyRotated: Boolean(geminiApiKey || clearCustomApiKey),
      },
      req,
    });

    res.json({ success: true, settings: updated });
  } catch (err) {
    next(err);
  }
}

// ================= SYSTEM SETTINGS & EMERGENCY STOP =================

async function getSystemSettings(req, res, next) {
  try {
    const settings = await SystemSettings.findOne({ singletonKey: 'default' })
      .populate('emergencyStoppedBy', 'name email role')
      .lean();
    res.json({ success: true, settings });
  } catch (err) {
    next(err);
  }
}

async function updateSystemSettings(req, res, next) {
  try {
    const allowed = [
      'platformName',
      'organizationName',
      'websiteUrl',
      'defaultBrandingFooter',
      'pollingEnabled',
      'pollIntervalMinutes',
      'duplicatePerceptualHashMaxDistance',
      'duplicateCaptionSimilarityThreshold',
      'maxPublishRetries',
    ];
    const updates = { updatedBy: req.user._id };
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }

    const updated = await SystemSettings.findOneAndUpdate(
      { singletonKey: 'default' },
      { $set: updates },
      { upsert: true, new: true }
    ).lean();

    await recordActivity({
      actor: req.user,
      action: 'system_settings.updated',
      resourceType: 'SystemSettings',
      details: updates,
      req,
    });

    res.json({ success: true, settings: updated });
  } catch (err) {
    next(err);
  }
}

async function toggleEmergencyStop(req, res, next) {
  try {
    const { active, reason = '' } = req.body;
    const isActive = Boolean(active);

    const updated = await SystemSettings.findOneAndUpdate(
      { singletonKey: 'default' },
      {
        $set: {
          emergencyStopPublishing: isActive,
          emergencyStopReason: isActive ? String(reason || 'Activated by administrator') : '',
          emergencyStoppedBy: isActive ? req.user._id : null,
          emergencyStoppedAt: isActive ? new Date() : null,
          updatedBy: req.user._id,
        },
      },
      { upsert: true, new: true }
    )
      .populate('emergencyStoppedBy', 'name email role')
      .lean();

    await createAndEmitNotification({
      type: 'emergency_stop_toggled',
      title: isActive ? 'EMERGENCY PUBLISHING STOP ACTIVATED' : 'Emergency Publishing Stop Lifted',
      body: isActive
        ? `All WhatsApp publishing halted by ${req.user.name}. Reason: ${updated.emergencyStopReason}`
        : `Publishing resumed by ${req.user.name}.`,
      severity: isActive ? 'error' : 'info',
    });

    await recordActivity({
      actor: req.user,
      action: isActive ? 'system.emergency_stop_activated' : 'system.emergency_stop_deactivated',
      resourceType: 'SystemSettings',
      severity: 'critical',
      details: { active: isActive, reason: updated.emergencyStopReason },
      req,
    });

    res.json({ success: true, settings: updated });
  } catch (err) {
    next(err);
  }
}

// ================= NOTIFICATIONS & ACTIVITY LOGS =================

async function listNotifications(req, res, next) {
  try {
    const limit = Math.min(100, parseInt(req.query.limit || '30', 10));
    const notifications = await Notification.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    const userIdStr = String(req.user._id);
    const enriched = notifications.map((n) => ({
      ...n,
      isRead: (n.readBy || []).some((id) => String(id) === userIdStr),
    }));
    const unreadCount = enriched.filter((n) => !n.isRead).length;

    res.json({ success: true, notifications: enriched, unreadCount });
  } catch (err) {
    next(err);
  }
}

async function markNotificationRead(req, res, next) {
  try {
    await Notification.findByIdAndUpdate(req.params.id, {
      $addToSet: { readBy: req.user._id },
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

async function markAllNotificationsRead(req, res, next) {
  try {
    await Notification.updateMany(
      { readBy: { $ne: req.user._id } },
      { $addToSet: { readBy: req.user._id } }
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

async function listActivityLogs(req, res, next) {
  try {
    const { action, severity, page = 1, limit = 30 } = req.query;
    const query = {};
    if (action) query.action = new RegExp(String(action).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (severity) query.severity = severity;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, parseInt(limit, 10) || 30);

    const [logs, total] = await Promise.all([
      ActivityLog.find(query)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      ActivityLog.countDocuments(query),
    ]);

    res.json({
      success: true,
      logs,
      pagination: { page: pageNum, limit: limitNum, total, totalPages: Math.ceil(total / limitNum) },
    });
  } catch (err) {
    next(err);
  }
}

// ================= ANALYTICS & OVERVIEW DASHBOARD =================

async function getDashboardAnalytics(req, res, next) {
  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [
      totalNoticeSources,
      totalDestinationChannels,
      messagesDetectedToday,
      statusAgg,
      categoryAgg,
      dailyAgg,
      channelPubAgg,
      sysSettings,
      recentMessages,
    ] = await Promise.all([
      FeedSource.countDocuments(),
      DestinationChannel.countDocuments(),
      Message.countDocuments({ createdAt: { $gte: startOfToday } }),
      Message.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Message.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
      Message.aggregate([
        { $match: { createdAt: { $gte: sevenDaysAgo } } },
        {
          $group: {
            _id: {
              date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            },
            detected: { $sum: 1 },
            published: {
              $sum: { $cond: [{ $eq: ['$status', 'Published'] }, 1, 0] },
            },
            approved: {
              $sum: {
                $cond: [{ $in: ['$status', ['Approved', 'Scheduled', 'Published']] }, 1, 0],
              },
            },
            rejected: {
              $sum: { $cond: [{ $eq: ['$status', 'Rejected'] }, 1, 0] },
            },
            duplicates: {
              $sum: { $cond: [{ $eq: ['$status', 'Duplicate'] }, 1, 0] },
            },
          },
        },
        { $sort: { '_id.date': 1 } },
      ]),
      PublishingLog.aggregate([
        { $match: { status: 'published' } },
        {
          $group: {
            _id: '$destinationChannel',
            publishedCount: { $sum: 1 },
            automatedCount: {
              $sum: { $cond: [{ $eq: ['$mode', 'automated'] }, 1, 0] },
            },
            manualCount: {
              $sum: { $cond: [{ $eq: ['$mode', 'manual_fallback'] }, 1, 0] },
            },
          },
        },
        {
          $lookup: {
            from: 'destinationchannels',
            localField: '_id',
            foreignField: '_id',
            as: 'channel',
          },
        },
        { $unwind: { path: '$channel', preserveNullAndEmptyArrays: true } },
        {
          $project: {
            channelName: { $ifNull: ['$channel.name', 'Unknown Channel'] },
            category: { $ifNull: ['$channel.category', 'General Update'] },
            publishedCount: 1,
            automatedCount: 1,
            manualCount: 1,
          },
        },
      ]),
      SystemSettings.findOne({ singletonKey: 'default' }).lean(),
      Message.find()
        .populate('selectedDestination', 'name category')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
    ]);

    const statusCounts = {};
    for (const row of statusAgg) statusCounts[row._id] = row.count;

    const approvedTotal =
      (statusCounts.Approved || 0) +
      (statusCounts.Scheduled || 0) +
      (statusCounts.Publishing || 0) +
      (statusCounts.Published || 0);
    const rejectedTotal = statusCounts.Rejected || 0;
    const reviewedTotal = approvedTotal + rejectedTotal;

    const stats = {
      totalSourceChannels: totalNoticeSources,
      totalNoticeSources,
      totalDestinationChannels,
      messagesDetectedToday,
      pendingApprovals: statusCounts['Pending Approval'] || 0,
      draftMessages: statusCounts.Draft || 0,
      approvedMessages: statusCounts.Approved || 0,
      scheduledMessages: statusCounts.Scheduled || 0,
      publishedMessages: statusCounts.Published || 0,
      rejectedMessages: rejectedTotal,
      duplicateMessagesBlocked: statusCounts.Duplicate || 0,
      failedMessages: statusCounts.Failed || 0,
      publishingMode: 'Safe Semi-Automation',
      emergencyStopPublishing: Boolean(sysSettings?.emergencyStopPublishing),
      approvalRate:
        reviewedTotal > 0 ? Math.round((approvedTotal / reviewedTotal) * 100) : 0,
      rejectionRate:
        reviewedTotal > 0 ? Math.round((rejectedTotal / reviewedTotal) * 100) : 0,
    };

    // Build continuous 7-day series
    const dailyMap = new Map(dailyAgg.map((d) => [d._id.date, d]));
    const dailyActivity = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const key = dt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      dailyActivity.push({
        date: key,
        label: dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
        detected: row?.detected || 0,
        published: row?.published || 0,
        approved: row?.approved || 0,
        rejected: row?.rejected || 0,
        duplicates: row?.duplicates || 0,
      });
    }

    const categoryDistribution = categoryAgg.map((c) => ({
      name: c._id || 'General Update',
      value: c.count,
    }));

    const approvalBreakdown = [
      { name: 'Approved / Published', value: approvedTotal },
      { name: 'Rejected', value: rejectedTotal },
      { name: 'Pending Approval', value: stats.pendingApprovals },
      { name: 'Duplicate Blocked', value: stats.duplicateMessagesBlocked },
    ];

    res.json({
      success: true,
      stats,
      charts: {
        dailyActivity,
        categoryDistribution,
        channelPublishing: channelPubAgg,
        approvalBreakdown,
      },
      recentMessages,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listUsers,
  createUser,
  updateUser,
  deleteUser,
  getAISettings,
  updateAISettings,
  getSystemSettings,
  updateSystemSettings,
  toggleEmergencyStop,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  listActivityLogs,
  getDashboardAnalytics,
};
