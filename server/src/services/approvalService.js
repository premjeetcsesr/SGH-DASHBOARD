const { v4: uuidv4 } = require('uuid');
const Message = require('../models/Message');
const Approval = require('../models/Approval');
const ScheduledPost = require('../models/ScheduledPost');
const DestinationChannel = require('../models/DestinationChannel');
const { CATEGORIES } = require('../models/SourceChannel');
const { AppError } = require('../middleware/errorHandler');
const { canPublishToChannel } = require('../middleware/auth');
const { hashMessageContent } = require('./cryptoService');
const {
  createAndEmitNotification,
  emitMessageUpdated,
} = require('./notificationService');
const { recordActivity } = require('./auditService');

/**
 * Invalidates all currently valid Approval records and cancels pending ScheduledPosts
 * for a message whenever its content or destination is edited.
 */
async function invalidateExistingApprovals({ messageId, user, reason }) {
  const now = new Date();
  const res = await Approval.updateMany(
    { message: messageId, isValid: true },
    {
      $set: {
        isValid: false,
        decision: 'invalidated',
        invalidatedAt: now,
        invalidatedBy: user?._id || null,
        invalidationReason: reason,
      },
    }
  );

  await ScheduledPost.updateMany(
    { message: messageId, status: 'scheduled' },
    {
      $set: {
        status: 'invalidated',
        cancelledBy: user?._id || null,
        failureReason: reason,
      },
    }
  );

  return res.modifiedCount || 0;
}

/**
 * Edits caption, category, or destination channel of a message.
 * CRITICAL INVARIANT: Editing an Approved or Scheduled message ALWAYS invalidates
 * its previous approval and transitions it back to Pending Approval (or Draft),
 * forcing a fresh explicit admin approval before publishing.
 */
async function editMessageContent({
  messageId,
  user,
  finalCaption,
  selectedDestination,
  category,
  saveAsDraft = false,
  req = null,
}) {
  const message = await Message.findById(messageId);
  if (!message) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }
  if (message.status === 'Published' || message.status === 'Publishing') {
    throw new AppError(
      'Cannot edit a message that is currently publishing or already published.',
      409,
      'MESSAGE_IMMUTABLE'
    );
  }

  const nextCaption =
    typeof finalCaption === 'string' ? finalCaption.trim() : message.finalCaption;
  const nextDestination = selectedDestination || message.selectedDestination;
  const nextCategory =
    category && CATEGORIES.includes(category) ? category : message.category;

  if (selectedDestination) {
    const destExists = await DestinationChannel.exists({ _id: selectedDestination });
    if (!destExists) {
      throw new AppError('Selected destination channel not found', 404, 'DESTINATION_NOT_FOUND');
    }
  }

  const hadApproval = Boolean(
    message.activeApproval ||
      message.approvedBy ||
      ['Approved', 'Scheduled'].includes(message.status)
  );

  let invalidatedCount = 0;
  if (hadApproval) {
    invalidatedCount = await invalidateExistingApprovals({
      messageId: message._id,
      user,
      reason: 'Message content or destination was edited after approval; re-approval required.',
    });
  }

  const nextVersion = (message.contentVersion || 1) + 1;
  const nextHash = hashMessageContent({
    caption: nextCaption,
    mediaUrls: (message.attachments || []).map((a) => a.url),
    destinationChannelId: nextDestination,
  });

  message.finalCaption = nextCaption;
  message.selectedDestination = nextDestination;
  message.category = nextCategory;
  message.contentVersion = nextVersion;
  message.contentHash = nextHash;
  message.lastEditedBy = user._id;
  message.lastEditedAt = new Date();

  // Clear approval fields so unapproved edited content can NEVER be published
  message.activeApproval = null;
  message.approvedBy = null;
  message.approvedAt = null;
  message.approvedContentVersion = null;
  message.approvedContentHash = '';
  message.scheduledFor = null;
  message.requiresManualReviewBeforeRetry = false;

  if (saveAsDraft) {
    message.status = 'Draft';
  } else if (message.status !== 'Duplicate') {
    message.status = 'Pending Approval';
  }

  await message.save();
  emitMessageUpdated(message);

  await recordActivity({
    actor: user,
    action: hadApproval ? 'message.edited_approval_invalidated' : 'message.edited',
    resourceType: 'Message',
    resourceId: message._id,
    severity: hadApproval ? 'warning' : 'info',
    details: {
      newContentVersion: nextVersion,
      invalidatedApprovals: invalidatedCount,
      newStatus: message.status,
    },
    req,
  });

  return {
    message,
    approvalInvalidated: hadApproval,
    invalidatedCount,
  };
}

/**
 * Allows a Moderator or Admin to move a Draft message into Pending Approval.
 * NEVER grants approval or publishes.
 */
async function submitDraftForApproval({ messageId, user, req = null }) {
  const updated = await Message.findOneAndUpdate(
    { _id: messageId, status: 'Draft' },
    { $set: { status: 'Pending Approval' } },
    { new: true }
  );
  if (!updated) {
    throw new AppError(
      'Message not found or is not currently in Draft status.',
      409,
      'INVALID_STATUS_TRANSITION'
    );
  }

  emitMessageUpdated(updated);
  await createAndEmitNotification({
    type: 'approval_required',
    title: 'Draft Submitted for Approval',
    body: `${user.name} submitted a draft notice for admin approval.`,
    severity: 'info',
    relatedMessage: updated._id,
  });
  await recordActivity({
    actor: user,
    action: 'message.submitted_for_approval',
    resourceType: 'Message',
    resourceId: updated._id,
    req,
  });
  return updated;
}

/**
 * Atomically approves a message for a specific destination channel & content version.
 * Enforces RBAC (only super_admin and authorized admin; NEVER moderator),
 * blocks unreviewed duplicates, creates an immutable Approval record, and binds
 * an idempotency key to the exact approved content hash.
 */
async function approveMessage({
  messageId,
  user,
  destinationChannelId = null,
  notes = '',
  req = null,
}) {
  if (!user || !['super_admin', 'admin'].includes(user.role)) {
    throw new AppError(
      'Forbidden: Only Super Admin or Admin users can approve messages.',
      403,
      'APPROVAL_FORBIDDEN'
    );
  }

  const existing = await Message.findById(messageId);
  if (!existing) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }

  if (existing.status === 'Duplicate') {
    throw new AppError(
      'This message is flagged as a Duplicate. Resolve duplicate review first before approving.',
      409,
      'DUPLICATE_REVIEW_REQUIRED'
    );
  }

  if (!['Pending Approval', 'Draft', 'Failed', 'Rejected'].includes(existing.status)) {
    throw new AppError(
      `Message in status "${existing.status}" cannot be approved directly.`,
      409,
      'INVALID_APPROVAL_STATE'
    );
  }

  const targetDestinationId = destinationChannelId || existing.selectedDestination;
  if (!targetDestinationId) {
    throw new AppError(
      'A destination channel must be selected before approving.',
      400,
      'DESTINATION_REQUIRED'
    );
  }

  if (!canPublishToChannel(user, targetDestinationId)) {
    throw new AppError(
      'You are not authorized to approve or publish messages for this destination channel.',
      403,
      'CHANNEL_ACCESS_DENIED'
    );
  }

  const destination = await DestinationChannel.findById(targetDestinationId);
  if (!destination) {
    throw new AppError('Destination channel not found', 404, 'DESTINATION_NOT_FOUND');
  }

  const captionToApprove = String(existing.finalCaption || '').trim();
  if (!captionToApprove && (!existing.attachments || existing.attachments.length === 0)) {
    throw new AppError(
      'Cannot approve an empty message without caption or media.',
      400,
      'EMPTY_CONTENT'
    );
  }

  // Recompute deterministic content hash for the exact approved version + destination
  const approvedVersion = existing.contentVersion || 1;
  const approvedHash = hashMessageContent({
    caption: captionToApprove,
    mediaUrls: (existing.attachments || []).map((a) => a.url),
    destinationChannelId: destination._id,
  });

  // Invalidate any stale approvals first
  await invalidateExistingApprovals({
    messageId: existing._id,
    user,
    reason: 'Superseded by a newer approval.',
  });

  const idempotencyKey = `sgh_pub_${existing._id}_v${approvedVersion}_${uuidv4().slice(0, 12)}`;

  const approval = await Approval.create({
    message: existing._id,
    approvedBy: user._id,
    approverRole: user.role,
    decision: 'approved',
    approvedContentVersion: approvedVersion,
    approvedContentHash: approvedHash,
    approvedCaptionSnapshot: captionToApprove,
    approvedDestination: destination._id,
    idempotencyKey,
    isValid: true,
    notes: String(notes || '').trim(),
  });

  // Atomic transition checking contentVersion hasn't raced with an edit
  const updatedMessage = await Message.findOneAndUpdate(
    {
      _id: existing._id,
      contentVersion: approvedVersion,
      status: { $in: ['Pending Approval', 'Draft', 'Failed', 'Rejected'] },
    },
    {
      $set: {
        status: 'Approved',
        selectedDestination: destination._id,
        contentHash: approvedHash,
        activeApproval: approval._id,
        approvedBy: user._id,
        approvedAt: new Date(),
        approvedContentVersion: approvedVersion,
        approvedContentHash: approvedHash,
        publishIdempotencyKey: idempotencyKey,
        requiresManualReviewBeforeRetry: false,
      },
    },
    { new: true }
  ).populate('selectedDestination', 'name category channelUrl permissionVerified canAutomatePublish');

  if (!updatedMessage) {
    // Rollback created approval if concurrent edit happened
    await Approval.findByIdAndUpdate(approval._id, {
      $set: {
        isValid: false,
        decision: 'invalidated',
        invalidationReason: 'Concurrent content edit detected during approval.',
      },
    });
    throw new AppError(
      'Message was modified concurrently. Refresh and review again before approving.',
      409,
      'CONCURRENT_MODIFICATION'
    );
  }

  emitMessageUpdated(updatedMessage);

  await recordActivity({
    actor: user,
    action: 'message.approved',
    resourceType: 'Message',
    resourceId: updatedMessage._id,
    details: {
      approvalId: approval._id,
      approvedContentVersion: approvedVersion,
      destinationChannel: destination.name,
      idempotencyKey,
    },
    req,
  });

  return { message: updatedMessage, approval, destination };
}

/**
 * Rejects a message. Only Super Admin or Admin.
 */
async function rejectMessage({ messageId, user, reason = '', req = null }) {
  if (!user || !['super_admin', 'admin'].includes(user.role)) {
    throw new AppError(
      'Forbidden: Only Super Admin or Admin users can reject messages.',
      403,
      'REJECT_FORBIDDEN'
    );
  }

  const message = await Message.findById(messageId);
  if (!message) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }
  if (message.status === 'Published' || message.status === 'Publishing') {
    throw new AppError('Cannot reject an already published message.', 409, 'MESSAGE_IMMUTABLE');
  }

  await invalidateExistingApprovals({
    messageId: message._id,
    user,
    reason: `Message rejected: ${reason || 'No reason provided'}`,
  });

  message.status = 'Rejected';
  message.rejectedBy = user._id;
  message.rejectedAt = new Date();
  message.rejectionReason = String(reason || '').trim();
  message.activeApproval = null;
  message.approvedBy = null;
  message.approvedAt = null;
  message.approvedContentVersion = null;
  message.approvedContentHash = '';
  message.scheduledFor = null;

  await message.save();
  emitMessageUpdated(message);

  await recordActivity({
    actor: user,
    action: 'message.rejected',
    resourceType: 'Message',
    resourceId: message._id,
    details: { reason: message.rejectionReason },
    req,
  });

  return message;
}

/**
 * Schedules an ALREADY APPROVED (or approves + schedules) message for future publishing.
 */
async function scheduleMessage({
  messageId,
  user,
  scheduledFor,
  destinationChannelId = null,
  notes = '',
  req = null,
}) {
  if (!user || !['super_admin', 'admin'].includes(user.role)) {
    throw new AppError(
      'Forbidden: Only Super Admin or Admin users can schedule posts.',
      403,
      'SCHEDULE_FORBIDDEN'
    );
  }

  const targetTime = new Date(scheduledFor);
  if (Number.isNaN(targetTime.getTime()) || targetTime.getTime() <= Date.now() - 5000) {
    throw new AppError('Scheduled time must be a valid future date/time.', 400, 'INVALID_SCHEDULE_TIME');
  }

  let message = await Message.findById(messageId);
  if (!message) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }

  // Ensure explicit approval exists (approve now if currently Pending Approval/Draft)
  let approval;
  if (message.status !== 'Approved' || !message.activeApproval) {
    const res = await approveMessage({
      messageId,
      user,
      destinationChannelId,
      notes: notes || 'Approved for scheduled publishing',
      req,
    });
    message = res.message;
    approval = res.approval;
  } else {
    approval = await Approval.findById(message.activeApproval);
    if (!approval || !approval.isValid) {
      const res = await approveMessage({
        messageId,
        user,
        destinationChannelId,
        notes,
        req,
      });
      message = res.message;
      approval = res.approval;
    }
  }

  const scheduledPost = await ScheduledPost.create({
    message: message._id,
    approval: approval._id,
    destinationChannel: approval.approvedDestination,
    scheduledFor: targetTime,
    approvedContentVersion: approval.approvedContentVersion,
    approvedContentHash: approval.approvedContentHash,
    idempotencyKey: approval.idempotencyKey,
    status: 'scheduled',
    createdBy: user._id,
  });

  message.status = 'Scheduled';
  message.scheduledFor = targetTime;
  await message.save();
  emitMessageUpdated(message);

  await recordActivity({
    actor: user,
    action: 'message.scheduled',
    resourceType: 'ScheduledPost',
    resourceId: scheduledPost._id,
    details: {
      messageId: message._id,
      scheduledFor: targetTime.toISOString(),
      approvalId: approval._id,
    },
    req,
  });

  return { message, scheduledPost, approval };
}

/**
 * Resolves a Duplicate-flagged message after admin review.
 */
async function resolveDuplicateReview({ messageId, user, resolution, req = null }) {
  if (!user || !['super_admin', 'admin'].includes(user.role)) {
    throw new AppError('Only Admin or Super Admin can resolve duplicates.', 403, 'FORBIDDEN');
  }

  const message = await Message.findById(messageId);
  if (!message) {
    throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
  }

  message.duplicateInfo = {
    ...(message.duplicateInfo?.toObject ? message.duplicateInfo.toObject() : message.duplicateInfo || {}),
    reviewedBy: user._id,
    reviewedAt: new Date(),
    reviewResolution: resolution,
  };

  if (resolution === 'marked_not_duplicate') {
    message.duplicateInfo.isDuplicate = false;
    message.status = 'Pending Approval';
  } else {
    message.status = 'Duplicate';
  }

  await message.save();
  emitMessageUpdated(message);

  await recordActivity({
    actor: user,
    action: `duplicate.${resolution}`,
    resourceType: 'Message',
    resourceId: message._id,
    details: { resolution },
    req,
  });

  return message;
}

module.exports = {
  editMessageContent,
  submitDraftForApproval,
  approveMessage,
  rejectMessage,
  scheduleMessage,
  resolveDuplicateReview,
  invalidateExistingApprovals,
};
