const Message = require('../models/Message');
const Approval = require('../models/Approval');
const DestinationChannel = require('../models/DestinationChannel');
const PublishingLog = require('../models/PublishingLog');
const ScheduledPost = require('../models/ScheduledPost');
const SystemSettings = require('../models/SystemSettings');
const { AppError } = require('../middleware/errorHandler');
const { hashMessageContent } = require('./cryptoService');
const {
  createAndEmitNotification,
  emitMessageUpdated,
} = require('./notificationService');
const { recordActivity } = require('./auditService');

/**
 * Verifies EVERY mandatory approval & safety invariant at the backend/worker boundary.
 * Throws AppError if ANY check fails so NO unapproved, edited, rejected, duplicate,
 * or emergency-stopped message can EVER be marked/published.
 */
async function assertPublishPreconditions({
  messageId,
  expectedApprovalId = null,
  expectedIdempotencyKey = null,
  allowManualRetryAfterReview = false,
}) {
  // 1. Emergency Publishing Stop check
  const sysSettings = await SystemSettings.findOne({ singletonKey: 'default' }).lean();
  if (sysSettings?.emergencyStopPublishing) {
    throw new AppError(
      `Publishing is globally halted by Emergency Stop (${sysSettings.emergencyStopReason || 'Admin emergency stop active'}).`,
      423,
      'EMERGENCY_STOP_ACTIVE'
    );
  }

  // 2. Load message
  const message = await Message.findById(messageId);
  if (!message) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }

  // 3. Reject already-published or currently-publishing messages (idempotency guard)
  if (message.status === 'Published') {
    throw new AppError(
      'Message has already been published. Duplicate publishing blocked.',
      409,
      'ALREADY_PUBLISHED'
    );
  }
  if (message.status === 'Publishing') {
    throw new AppError(
      'Message is currently being processed by another request.',
      409,
      'PUBLISH_IN_PROGRESS'
    );
  }

  // 4. Status MUST be Approved, Scheduled, or retryable Failed
  const allowedStatuses = ['Approved', 'Scheduled', 'Failed'];
  if (!allowedStatuses.includes(message.status)) {
    throw new AppError(
      `Publishing blocked: message status is "${message.status}". Explicit admin approval is mandatory before publishing.`,
      403,
      'UNAPPROVED_MESSAGE_BLOCKED'
    );
  }

  // 5. Block uncertain-outcome retries until manual review clears flag
  if (
    message.status === 'Failed' &&
    message.requiresManualReviewBeforeRetry &&
    !allowManualRetryAfterReview
  ) {
    throw new AppError(
      'Previous publishing result was uncertain. Manual verification is required before retrying.',
      409,
      'MANUAL_REVIEW_REQUIRED_BEFORE_RETRY'
    );
  }

  // 6. Verify immutable Approval record exists & is valid
  const approvalId = expectedApprovalId || message.activeApproval;
  if (!approvalId) {
    throw new AppError(
      'Publishing blocked: no active Approval record exists for this message.',
      403,
      'MISSING_APPROVAL_RECORD'
    );
  }

  const approval = await Approval.findById(approvalId);
  if (
    !approval ||
    !approval.isValid ||
    approval.decision !== 'approved' ||
    String(approval.message) !== String(message._id) ||
    String(message.activeApproval) !== String(approval._id)
  ) {
    throw new AppError(
      'Publishing blocked: Approval record is missing, invalidated, or mismatched.',
      403,
      'INVALID_APPROVAL_RECORD'
    );
  }

  // 7. Approver role MUST be super_admin or admin
  if (!['super_admin', 'admin'].includes(approval.approverRole)) {
    throw new AppError(
      'Publishing blocked: Approval was not granted by an authorized Admin or Super Admin.',
      403,
      'INVALID_APPROVER_ROLE'
    );
  }

  // 8. Verify exact content version, content hash, and destination match the approved snapshot
  const currentHash = hashMessageContent({
    caption: message.finalCaption,
    mediaUrls: (message.attachments || []).map((a) => a.url),
    destinationChannelId: message.selectedDestination,
  });

  if (
    message.contentVersion !== approval.approvedContentVersion ||
    currentHash !== approval.approvedContentHash ||
    String(message.selectedDestination) !== String(approval.approvedDestination)
  ) {
    await Approval.findByIdAndUpdate(approval._id, {
      $set: {
        isValid: false,
        decision: 'invalidated',
        invalidatedAt: new Date(),
        invalidationReason: 'Content or destination drifted from approved snapshot.',
      },
    });
    await Message.findByIdAndUpdate(message._id, {
      $set: {
        status: 'Pending Approval',
        activeApproval: null,
        approvedBy: null,
        approvedAt: null,
      },
    });
    throw new AppError(
      'Publishing blocked: message content or destination changed after approval. Re-approval is required.',
      409,
      'APPROVAL_CONTENT_MISMATCH'
    );
  }

  const idempotencyKey = expectedIdempotencyKey || approval.idempotencyKey;
  if (!idempotencyKey) {
    throw new AppError('Missing publishing idempotency key', 400, 'MISSING_IDEMPOTENCY_KEY');
  }

  // 9. Idempotency log check
  const alreadyPublishedLog = await PublishingLog.findOne({
    idempotencyKey,
    status: 'published',
  }).lean();
  if (alreadyPublishedLog) {
    throw new AppError(
      'Idempotency guard: this approved content version has already been published.',
      409,
      'IDEMPOTENCY_DUPLICATE_BLOCKED'
    );
  }

  // 10. Destination channel check
  const destination = await DestinationChannel.findById(approval.approvedDestination);
  if (!destination) {
    throw new AppError('Approved destination channel no longer exists.', 404, 'DESTINATION_NOT_FOUND');
  }
  if (!destination.publishingEnabled) {
    throw new AppError(
      `Publishing is currently disabled for destination channel "${destination.name}".`,
      409,
      'DESTINATION_PUBLISHING_DISABLED'
    );
  }

  return { message, approval, destination, idempotencyKey };
}

/**
 * Ban-Safe Semi-Automation Publishing Service.
 * No unofficial WhatsApp bot/Puppeteer login is ever used.
 * Strictly enforces Admin Approval, Content-Hash integrity, Idempotency, and Emergency Stop,
 * then records the manual channel publication with complete audit & analytics trail.
 */
async function publishApprovedMessage({
  messageId,
  approvalId = null,
  idempotencyKey: passedKey = null,
  initiatedBy = null,
  manualNotes = '',
  allowManualRetryAfterReview = false,
  req = null,
}) {
  const startTime = Date.now();
  const { message, approval, destination, idempotencyKey } =
    await assertPublishPreconditions({
      messageId,
      expectedApprovalId: approvalId,
      expectedIdempotencyKey: passedKey,
      allowManualRetryAfterReview,
    });

  // Atomic lock: Approved/Scheduled/Failed -> Publishing
  const locked = await Message.findOneAndUpdate(
    {
      _id: message._id,
      status: { $in: ['Approved', 'Scheduled', 'Failed'] },
      activeApproval: approval._id,
      contentVersion: approval.approvedContentVersion,
    },
    {
      $set: {
        status: 'Publishing',
        publishIdempotencyKey: idempotencyKey,
      },
    },
    { new: true }
  );

  if (!locked) {
    throw new AppError(
      'Could not acquire atomic publishing lock. Message state changed concurrently.',
      409,
      'PUBLISH_LOCK_FAILED'
    );
  }
  emitMessageUpdated(locked);

  const attemptNumber = (message.publishRetryCount || 0) + 1;
  const durationMs = Date.now() - startTime;

  const logEntry = await PublishingLog.create({
    message: message._id,
    approval: approval._id,
    destinationChannel: destination._id,
    initiatedBy: initiatedBy?._id || approval.approvedBy,
    attemptNumber,
    idempotencyKey,
    mode: 'manual_fallback',
    status: 'published',
    contentVersion: approval.approvedContentVersion,
    contentHash: approval.approvedContentHash,
    captionSnapshot: approval.approvedCaptionSnapshot,
    durationMs,
    metadata: {
      manualNotes: manualNotes || 'Safe Semi-Automation (Copy Caption + Manual Channel Paste)',
    },
  });

  const publishedMsg = await Message.findByIdAndUpdate(
    message._id,
    {
      $set: {
        status: 'Published',
        publishedAt: new Date(),
        publishedBy: initiatedBy?._id || approval.approvedBy,
        publishingMode: 'manual_fallback',
        lastPublishError: '',
        requiresManualReviewBeforeRetry: false,
      },
    },
    { new: true }
  );

  await DestinationChannel.findByIdAndUpdate(destination._id, {
    $inc: { totalPublishedCount: 1 },
    $set: { lastPublishedAt: new Date() },
  });

  await ScheduledPost.updateMany(
    { message: message._id, status: { $in: ['scheduled', 'processing'] } },
    { $set: { status: 'published', executedAt: new Date() } }
  );

  emitMessageUpdated(publishedMsg);

  await createAndEmitNotification({
    type: 'message_published',
    title: 'Notice Published (Safe Semi-Auto)',
    body: `Approved notice published to ${destination.name}.`,
    severity: 'success',
    relatedMessage: message._id,
  });

  await recordActivity({
    actor: initiatedBy,
    action: 'message.published_safe_manual',
    resourceType: 'Message',
    resourceId: message._id,
    details: {
      destination: destination.name,
      approvalId: approval._id,
      contentVersion: approval.approvedContentVersion,
      idempotencyKey,
    },
    req,
  });

  return {
    success: true,
    mode: 'manual_fallback',
    message: publishedMsg,
    publishingLog: logEntry,
    destinationUrl: destination.channelUrl,
    captionToCopy: approval.approvedCaptionSnapshot,
  };
}

module.exports = {
  assertPublishPreconditions,
  publishApprovedMessage,
};
