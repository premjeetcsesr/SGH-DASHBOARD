const SourceChannel = require('../models/SourceChannel');
const DestinationChannel = require('../models/DestinationChannel');
const Message = require('../models/Message');
const { storeMediaBuffer } = require('../config/cloudinary');
const { computePerceptualHash } = require('../utils/perceptualHash');
const { extractUrls, extractOfficialNoticeNumbers } = require('../utils/promptSanitizer');
const { hashMessageContent } = require('./cryptoService');
const { detectDuplicate } = require('./duplicateService');
const { analyzeMessageWithGemini } = require('./geminiService');
const {
  createAndEmitNotification,
  emitMessageUpdated,
} = require('./notificationService');
const { recordActivity } = require('./auditService');
const logger = require('../utils/logger');

function matchesKeywordFilters(text = '', filters = { include: [], exclude: [] }) {
  const lower = String(text || '').toLowerCase();
  const include = (filters?.include || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
  const exclude = (filters?.exclude || []).map((k) => k.toLowerCase().trim()).filter(Boolean);

  if (exclude.some((kw) => lower.includes(kw))) {
    return { allowed: false, reason: 'Matched excluded keyword filter' };
  }
  if (include.length > 0 && !include.some((kw) => lower.includes(kw))) {
    return { allowed: false, reason: 'Did not match required include keyword filter' };
  }
  return { allowed: true };
}

function classifyAttachmentType(mimeType = '') {
  const lower = mimeType.toLowerCase();
  if (lower.startsWith('image/')) return 'image';
  if (lower === 'application/pdf') return 'pdf';
  if (lower.startsWith('video/')) return 'video';
  if (lower.startsWith('application/')) return 'document';
  return 'other';
}

/**
 * Core ingestion pipeline for any newly detected source channel message.
 * Steps:
 *   1. Persist original message + attachments (Cloudinary or secure local) + dHash.
 *   2. Run multi-signal duplicate detection (sourceId, SHA-256, dHash, notice number, similarity, cross-channel).
 *   3. If duplicate -> mark status = 'Duplicate', block auto-queue progression, notify admins.
 *   4. Otherwise -> queue/run Gemini AI processing -> status = 'Pending Approval', notify admins.
 *   NEVER auto-publishes!
 */
async function ingestDetectedMessage({
  sourceChannel = null,
  sourceChannelName,
  sourceChannelExternalId = '',
  sourceChannelUrl = '',
  sourceMessageId,
  originalTimestamp = new Date(),
  originalText = '',
  originalCaption = '',
  mediaFiles = [], // [{ buffer, mimeType, originalFilename }]
  queueAIProcessor = null,
}) {
  // Check keyword filters if tied to a SourceChannel
  const combinedText = [originalText, originalCaption].filter(Boolean).join('\n').trim();
  if (sourceChannel?.keywordFilters) {
    const filterResult = matchesKeywordFilters(combinedText, sourceChannel.keywordFilters);
    if (!filterResult.allowed) {
      logger.debug(
        { sourceMessageId, reason: filterResult.reason },
        'Message skipped due to source keyword filter'
      );
      return { skipped: true, reason: filterResult.reason };
    }
  }

  // Store media & compute perceptual hashes
  const attachments = [];
  const perceptualHashes = [];
  for (const file of mediaFiles) {
    if (!file?.buffer) continue;
    const stored = await storeMediaBuffer({
      buffer: file.buffer,
      mimeType: file.mimeType || 'application/octet-stream',
      originalFilename: file.originalFilename || '',
    });
    const attType = classifyAttachmentType(stored.mimeType);
    let pHash = '';
    if (attType === 'image') {
      pHash = await computePerceptualHash(file.buffer);
      if (pHash) perceptualHashes.push(pHash);
    }
    attachments.push({
      type: attType,
      mimeType: stored.mimeType,
      url: stored.url,
      localPath: stored.localPath || '',
      publicId: stored.publicId,
      storage: stored.storage,
      originalFilename: stored.originalFilename,
      bytes: stored.bytes,
      perceptualHash: pHash,
    });
  }

  const extractedLinks = extractUrls(combinedText);
  const noticeNumbers = extractOfficialNoticeNumbers(combinedText);

  // Run duplicate detection before creating final queue item
  const dupResult = await detectDuplicate({
    sourceChannelExternalId,
    sourceMessageId,
    text: originalText,
    caption: originalCaption,
    perceptualHashes,
    noticeNumbers,
  });

  // Skip exact sourceMessageId re-ingest silently during polling
  if (dupResult.isDuplicate && dupResult.matchType === 'source_message_id') {
    return { skipped: true, reason: 'Already ingested sourceMessageId', existingId: dupResult.matchedMessageId };
  }

  const defaultDestination =
    sourceChannel?.defaultDestinationChannel ||
    (await DestinationChannel.findOne({ category: sourceChannel?.category || 'General Update' }).select('_id'))?._id ||
    null;

  const initialStatus = dupResult.isDuplicate ? 'Duplicate' : 'Detected';

  const message = await Message.create({
    sourceChannel: sourceChannel?._id || null,
    sourceChannelName: sourceChannelName || sourceChannel?.name || 'Unknown Source',
    sourceChannelExternalId,
    sourceChannelUrl: sourceChannelUrl || sourceChannel?.channelUrl || '',
    sourceMessageId,
    originalTimestamp,
    originalText,
    originalCaption,
    extractedLinks,
    attachments,
    attribution: {
      sourceName: sourceChannel?.attributionLabel || sourceChannelName || sourceChannel?.name || '',
      sourceUrl: sourceChannelUrl || sourceChannel?.channelUrl || '',
      preserved: true,
    },
    textHash: dupResult.textHash,
    noticeNumbers: dupResult.noticeNumbers,
    duplicateInfo: dupResult.isDuplicate
      ? {
          isDuplicate: true,
          matchType: dupResult.matchType,
          matchedMessageId: dupResult.matchedMessageId,
          similarityScore: dupResult.similarityScore,
          reason: dupResult.reason,
          reviewResolution: 'pending',
        }
      : {
          isDuplicate: false,
          matchType: 'none',
          reviewResolution: 'pending',
        },
    category: sourceChannel?.category || 'General Update',
    selectedDestination: defaultDestination,
    finalCaption: combinedText,
    contentVersion: 1,
    contentHash: hashMessageContent({
      caption: combinedText,
      mediaUrls: attachments.map((a) => a.url),
      destinationChannelId: defaultDestination,
    }),
    status: initialStatus,
  });

  if (sourceChannel?._id) {
    await SourceChannel.findByIdAndUpdate(sourceChannel._id, {
      $inc: { totalDetectedCount: 1 },
      $set: {
        lastMessageDetectedAt: new Date(),
        lastFetchedMessageId: sourceMessageId,
      },
    });
  }

  emitMessageUpdated(message);

  if (dupResult.isDuplicate) {
    await createAndEmitNotification({
      type: 'duplicate_detected',
      title: 'Duplicate Notice Blocked',
      body: `Message from ${message.sourceChannelName} flagged as duplicate (${dupResult.matchType}). Admin review required.`,
      severity: 'warning',
      relatedMessage: message._id,
      relatedChannelId: sourceChannelExternalId,
      metadata: { matchType: dupResult.matchType, similarityScore: dupResult.similarityScore },
    });
    await recordActivity({
      action: 'message.duplicate_detected',
      resourceType: 'Message',
      resourceId: message._id,
      severity: 'warning',
      details: { matchType: dupResult.matchType, reason: dupResult.reason },
    });
    return { message, isDuplicate: true };
  }

  await createAndEmitNotification({
    type: 'message_detected',
    title: 'New Educational Notice Detected',
    body: `Detected a new notice from ${message.sourceChannelName}. Queued for Gemini AI captioning.`,
    severity: 'info',
    relatedMessage: message._id,
    relatedChannelId: sourceChannelExternalId,
  });

  if (typeof queueAIProcessor === 'function') {
    await queueAIProcessor(message._id);
  } else {
    await processMessageWithAI(message._id);
  }

  const refreshed = await Message.findById(message._id);
  return { message: refreshed, isDuplicate: false };
}

/**
 * Transitions a Detected (or regenerated) message through AI Processing -> Pending Approval.
 * Enforces that EVERY processed message enters Pending Approval (never Approved/Published).
 */
async function processMessageWithAI(messageId, options = {}) {
  const message = await Message.findById(messageId).select('+attachments.localPath');
  if (!message) {
    throw new Error(`Message ${messageId} not found`);
  }

  // Block AI queue progression for unreviewed duplicates unless admin explicitly cleared it
  if (
    message.status === 'Duplicate' &&
    message.duplicateInfo?.reviewResolution !== 'marked_not_duplicate'
  ) {
    throw new Error('Cannot process an unreviewed duplicate message until admin clears it.');
  }

  message.status = 'AI Processing';
  await message.save();
  emitMessageUpdated(message);

  try {
    const aiOutput = await analyzeMessageWithGemini(message, options);

    const newCaption =
      aiOutput.isRelevant === false
        ? ''
        : aiOutput.generatedCaption || message.finalCaption || message.originalText;
    const newDestination = aiOutput.matchedDestinationId || message.selectedDestination;

    message.aiResult = {
      title: aiOutput.title,
      category: aiOutput.category,
      educationalBoard: aiOutput.educationalBoard,
      targetAudience: aiOutput.targetAudience,
      language: aiOutput.language,
      generatedCaption: aiOutput.generatedCaption,
      destinationCaptions: aiOutput.destinationCaptions || { BTEUP: null, AKTU: null },
      sourceOrganization: aiOutput.sourceOrganization || null,
      noticeNumber: aiOutput.noticeNumber || null,
      importantDates: aiOutput.importantDates,
      deadlines: aiOutput.deadlines,
      applicationDeadline: aiOutput.applicationDeadline || null,
      applicationFee: aiOutput.applicationFee || null,
      eligibility: aiOutput.eligibility || [],
      eligibleBranches: aiOutput.eligibleBranches || [],
      sourceLinks: aiOutput.sourceLinks,
      suggestedDestination: aiOutput.suggestedDestination,
      priority: aiOutput.priority || 'NORMAL',
      isExpired: aiOutput.isExpired ?? null,
      isRelevant: aiOutput.isRelevant !== false,
      verificationStatus: aiOutput.verificationStatus || 'UNVERIFIED',
      requiresReview: aiOutput.requiresReview,
      adminApprovalRequired: true,
      approvalStatus: 'PENDING_APPROVAL',
      warnings: aiOutput.warnings,
      modelUsed: aiOutput.modelUsed,
      processedAt: aiOutput.processedAt,
      promptInjectionDetected: aiOutput.promptInjectionDetected,
      rawError: '',
    };

    if (aiOutput.noticeNumber && !(message.noticeNumbers || []).includes(aiOutput.noticeNumber.toUpperCase())) {
      message.noticeNumbers = [...(message.noticeNumbers || []), aiOutput.noticeNumber.toUpperCase()];
    }

    message.category = aiOutput.category;
    message.finalCaption = newCaption;
    if (newDestination) {
      message.selectedDestination = newDestination;
    }
    message.contentVersion = (message.contentVersion || 1) + (options.isRegeneration ? 1 : 0);
    message.contentHash = hashMessageContent({
      caption: message.finalCaption,
      mediaUrls: (message.attachments || []).map((a) => a.url),
      destinationChannelId: message.selectedDestination,
    });

    // MANDATORY RULE: Always enter Pending Approval; clear any prior approval on regeneration
    message.status = 'Pending Approval';
    message.activeApproval = null;
    message.approvedBy = null;
    message.approvedAt = null;
    message.approvedContentVersion = null;
    message.approvedContentHash = '';

    await message.save();
    emitMessageUpdated(message);

    await createAndEmitNotification({
      type: 'approval_required',
      title: `Approval Required: ${aiOutput.title}`,
      body: `AI processed a ${aiOutput.category} notice from ${message.sourceChannelName}. Review and approve before publishing.`,
      severity: aiOutput.requiresReview ? 'warning' : 'info',
      relatedMessage: message._id,
    });

    return message;
  } catch (err) {
    logger.error({ err, messageId }, 'Gemini AI processing failed');
    message.aiResult = {
      ...(message.aiResult || {}),
      requiresReview: true,
      warnings: [
        ...(message.aiResult?.warnings || []),
        `AI processing failed: ${err.message}. Manual caption editing required before approval.`,
      ],
      rawError: err.message,
      processedAt: new Date(),
    };
    // Still route to Pending Approval so an admin can manually review/edit or retry AI
    message.status = 'Pending Approval';
    await message.save();
    emitMessageUpdated(message);

    await createAndEmitNotification({
      type: 'ai_processed',
      title: 'AI Processing Warning',
      body: `Gemini could not process notice from ${message.sourceChannelName}: ${err.message}. Ready for manual review.`,
      severity: 'warning',
      relatedMessage: message._id,
    });

    return message;
  }
}

module.exports = {
  ingestDetectedMessage,
  processMessageWithAI,
  matchesKeywordFilters,
};
