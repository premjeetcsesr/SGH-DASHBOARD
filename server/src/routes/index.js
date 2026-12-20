const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const mongoose = require('mongoose');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const { isRedisAvailable } = require('../config/redis');
const SystemSettings = require('../models/SystemSettings');
const { CATEGORIES } = require('../models/SourceChannel');

const authCtrl = require('../controllers/authController');
const channelCtrl = require('../controllers/channelController');
const msgCtrl = require('../controllers/messageController');
const adminCtrl = require('../controllers/adminController');
const feedCtrl = require('../controllers/feedSourceController');
const chatCtrl = require('../controllers/chatController');
const { FEED_SOURCE_TYPES } = require('../models/FeedSource');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB max per attachment
    files: 4,
  },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'application/pdf',
    ];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Unsupported file type. Allowed: JPEG, PNG, WEBP, GIF, PDF.'));
  },
});

// ================= HEALTH CHECKS =================

router.get('/health', async (req, res) => {
  const mongoState = mongoose.connection.readyState; // 1 = connected
  let emergencyStop = false;
  if (mongoState === 1) {
    const sys = await SystemSettings.findOne({ singletonKey: 'default' })
      .select('emergencyStopPublishing')
      .lean();
    emergencyStop = Boolean(sys?.emergencyStopPublishing);
  }
  res.json({
    success: true,
    status: mongoState === 1 ? 'ok' : 'degraded',
    service: 'SGH Auto Publisher',
    uptimeSeconds: Math.round(process.uptime()),
    mongodb: mongoState === 1 ? 'connected' : 'disconnected',
    redis: isRedisAvailable() ? 'connected' : 'fallback_in_process',
    publishingMode: 'safe_semi_automation',
    emergencyStopPublishing: emergencyStop,
    timestamp: new Date().toISOString(),
  });
});

// ================= AUTH =================

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8),
});

router.post('/auth/login', authLimiter, validate(loginSchema), authCtrl.login);
router.get('/auth/me', authenticate, authCtrl.getMe);
router.post(
  '/auth/change-password',
  authenticate,
  validate(changePasswordSchema),
  authCtrl.changePassword
);

// ================= DESTINATION CHANNELS =================

const destinationChannelSchema = z.object({
  name: z.string().min(2).max(160),
  channelId: z.string().optional(),
  channelUrl: z.string().url(),
  category: z.enum(CATEGORIES).optional(),
  description: z.string().optional(),
  customPrompt: z.string().optional(),
  brandingHeader: z.string().optional(),
  brandingFooter: z.string().optional(),
  preferredLanguage: z.enum(['Hinglish', 'Hindi', 'English']).optional(),
  publishingEnabled: z.boolean().optional(),
  scheduleConfig: z
    .object({
      quietHoursEnabled: z.boolean().optional(),
      quietStartHour: z.number().min(0).max(23).optional(),
      quietEndHour: z.number().min(0).max(23).optional(),
      defaultDelayMinutes: z.number().min(0).max(1440).optional(),
    })
    .optional(),
});

router.get('/destination-channels', authenticate, channelCtrl.listDestinationChannels);
router.post(
  '/destination-channels',
  authenticate,
  requireRoles('super_admin'),
  validate(destinationChannelSchema),
  channelCtrl.createDestinationChannel
);
router.patch(
  '/destination-channels/:id',
  authenticate,
  requireRoles('super_admin'),
  channelCtrl.updateDestinationChannel
);
router.delete(
  '/destination-channels/:id',
  authenticate,
  requireRoles('super_admin'),
  channelCtrl.deleteDestinationChannel
);
router.get(
  '/destination-channels/:id/history',
  authenticate,
  channelCtrl.getDestinationPublishingHistory
);

// ================= MULTI-SOURCE NOTICE COLLECTOR (GOOGLE ALERTS / GMAIL / WEBSITES / BROWSER CLIPPER) =================

const feedSourceCreateSchema = z.object({
  name: z.string().min(2).max(160),
  type: z.enum(FEED_SOURCE_TYPES),
  url: z.string().optional(),
  description: z.string().optional(),
  category: z.enum(CATEGORIES).optional(),
  defaultDestinationChannel: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
  keywordFilters: z
    .object({
      include: z.array(z.string()).optional(),
      exclude: z.array(z.string()).optional(),
    })
    .optional(),
  websiteConfig: z
    .object({
      linkSelector: z.string().optional(),
      downloadLinkedPdf: z.boolean().optional(),
      maxItemsPerScan: z.number().min(1).max(30).optional(),
    })
    .optional(),
  gmailConfig: z
    .object({
      email: z.string().email().optional(),
      appPassword: z.string().optional(),
      imapHost: z.string().optional(),
      imapPort: z.number().optional(),
      mailbox: z.string().optional(),
      fromFilter: z.string().optional(),
      subjectKeywords: z.array(z.string()).optional(),
      maxEmailsPerScan: z.number().min(1).max(30).optional(),
    })
    .optional(),
});

router.get('/feed-sources', authenticate, feedCtrl.listFeedSources);
router.post(
  '/feed-sources',
  authenticate,
  requireRoles('super_admin', 'admin'),
  validate(feedSourceCreateSchema),
  feedCtrl.createFeedSource
);
router.patch(
  '/feed-sources/:id',
  authenticate,
  requireRoles('super_admin', 'admin'),
  feedCtrl.updateFeedSource
);
router.delete(
  '/feed-sources/:id',
  authenticate,
  requireRoles('super_admin', 'admin'),
  feedCtrl.deleteFeedSource
);
router.post(
  '/feed-sources/:id/scan',
  authenticate,
  requireRoles('super_admin', 'admin'),
  feedCtrl.scanSingleFeedSource
);
router.post(
  '/feed-sources/scan-all',
  authenticate,
  requireRoles('super_admin', 'admin'),
  feedCtrl.scanAllSourcesHandler
);
router.post(
  '/feed-sources/clip-url',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  validate(
    z.object({
      url: z.string().url(),
      title: z.string().max(240).optional(),
      notes: z.string().max(2000).optional(),
      category: z.enum(CATEGORIES).optional(),
      destinationChannelId: z.string().nullable().optional(),
      sourceName: z.string().max(160).optional(),
    })
  ),
  feedCtrl.clipUrlHandler
);

// ================= MESSAGES & APPROVAL WORKFLOW =================

router.get('/messages', authenticate, msgCtrl.listMessages);
router.post(
  '/messages/ingest',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  upload.array('attachments', 4),
  msgCtrl.ingestManualNotice
);
router.post(
  '/messages/ai-create-caption',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  upload.array('attachments', 4),
  msgCtrl.aiCreateCaptionStudio
);
router.get('/messages/:id', authenticate, msgCtrl.getMessageById);
router.delete(
  '/messages/:id',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  msgCtrl.deleteMessage
);

// Edit caption / save as draft (Super Admin, Admin, Moderator)
router.patch(
  '/messages/:id',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  validate(
    z.object({
      finalCaption: z.string().max(4096).optional(),
      selectedDestination: z.string().nullable().optional(),
      category: z.enum(CATEGORIES).optional(),
      saveAsDraft: z.boolean().optional(),
    })
  ),
  msgCtrl.editMessage
);

// Submit Draft -> Pending Approval (Moderators can submit drafts, NEVER approve/publish)
router.post(
  '/messages/:id/submit-draft',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  msgCtrl.submitDraft
);

// Regenerate AI Caption (Super Admin, Admin, Moderator)
router.post(
  '/messages/:id/regenerate-ai',
  authenticate,
  requireRoles('super_admin', 'admin', 'moderator'),
  msgCtrl.regenerateAICaption
);

// Approve ONLY (Super Admin & Admin ONLY — Moderators strictly forbidden!)
router.post(
  '/messages/:id/approve',
  authenticate,
  requireRoles('super_admin', 'admin'),
  msgCtrl.approveOnly
);

// Approve & Publish immediately (Super Admin & Admin ONLY)
router.post(
  '/messages/:id/approve-and-publish',
  authenticate,
  requireRoles('super_admin', 'admin'),
  msgCtrl.approveAndPublish
);

// Publish an already-approved message (automated or manual_fallback)
router.post(
  '/messages/:id/publish',
  authenticate,
  requireRoles('super_admin', 'admin'),
  msgCtrl.publishMessage
);

// Reject message (Super Admin & Admin ONLY)
router.post(
  '/messages/:id/reject',
  authenticate,
  requireRoles('super_admin', 'admin'),
  validate(z.object({ reason: z.string().max(1000).optional() })),
  msgCtrl.rejectMessageHandler
);

// Schedule post (Super Admin & Admin ONLY)
router.post(
  '/messages/:id/schedule',
  authenticate,
  requireRoles('super_admin', 'admin'),
  validate(
    z.object({
      scheduledFor: z.string().min(5),
      destinationChannelId: z.string().optional(),
      notes: z.string().max(500).optional(),
    })
  ),
  msgCtrl.scheduleMessageHandler
);

// Resolve duplicate review (Super Admin & Admin ONLY)
router.post(
  '/messages/:id/resolve-duplicate',
  authenticate,
  requireRoles('super_admin', 'admin'),
  validate(
    z.object({
      resolution: z.enum(['confirmed_duplicate', 'marked_not_duplicate']),
      runAI: z.boolean().optional(),
    })
  ),
  msgCtrl.resolveDuplicateHandler
);

// Scheduled Posts list & cancel
router.get('/scheduled-posts', authenticate, msgCtrl.listScheduledPosts);
router.post(
  '/scheduled-posts/:id/cancel',
  authenticate,
  requireRoles('super_admin', 'admin'),
  msgCtrl.cancelScheduledPost
);

// Secure authenticated media access
router.get('/media/:filename', authenticate, msgCtrl.serveSecureMedia);

// ================= ADMIN USERS (SUPER ADMIN ONLY) =================

router.get(
  '/users',
  authenticate,
  requireRoles('super_admin'),
  adminCtrl.listUsers
);
router.post(
  '/users',
  authenticate,
  requireRoles('super_admin'),
  validate(
    z.object({
      name: z.string().min(2).max(120),
      email: z.string().email(),
      password: z.string().min(8),
      role: z.enum(['super_admin', 'admin', 'moderator']),
      assignedDestinationChannels: z.array(z.string()).optional(),
    })
  ),
  adminCtrl.createUser
);
router.patch(
  '/users/:id',
  authenticate,
  requireRoles('super_admin'),
  adminCtrl.updateUser
);
router.delete(
  '/users/:id',
  authenticate,
  requireRoles('super_admin'),
  adminCtrl.deleteUser
);

// ================= AI SETTINGS =================

router.get(
  '/ai-settings',
  authenticate,
  requireRoles('super_admin', 'admin'),
  adminCtrl.getAISettings
);
router.patch(
  '/ai-settings',
  authenticate,
  requireRoles('super_admin'),
  adminCtrl.updateAISettings
);

// ================= SYSTEM SETTINGS & EMERGENCY STOP =================

router.get('/system-settings', authenticate, adminCtrl.getSystemSettings);
router.patch(
  '/system-settings',
  authenticate,
  requireRoles('super_admin'),
  adminCtrl.updateSystemSettings
);
router.post(
  '/system-settings/emergency-stop',
  authenticate,
  requireRoles('super_admin', 'admin'),
  validate(
    z.object({
      active: z.boolean(),
      reason: z.string().max(500).optional(),
    })
  ),
  adminCtrl.toggleEmergencyStop
);

// ================= NOTIFICATIONS, LOGS & ANALYTICS =================

router.get('/notifications', authenticate, adminCtrl.listNotifications);
router.post('/notifications/:id/read', authenticate, adminCtrl.markNotificationRead);
router.post('/notifications/read-all', authenticate, adminCtrl.markAllNotificationsRead);

router.get(
  '/activity-logs',
  authenticate,
  requireRoles('super_admin', 'admin'),
  adminCtrl.listActivityLogs
);

router.get('/analytics/overview', authenticate, adminCtrl.getDashboardAnalytics);

// ================= LIVE ADMIN TEAM CHAT & ONLINE PRESENCE =================

router.get('/chat/team', authenticate, chatCtrl.listTeamPresence);
router.get('/chat/messages', authenticate, chatCtrl.listChatMessages);
router.post(
  '/chat/messages',
  authenticate,
  validate(
    z.object({
      text: z.string().min(1).max(2000),
      peerUserId: z.string().nullable().optional(),
    })
  ),
  chatCtrl.sendChatMessage
);
router.delete('/chat/messages/:id', authenticate, chatCtrl.deleteChatMessage);

module.exports = router;
