const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const Message = require('../models/Message');
const Approval = require('../models/Approval');
const PublishingLog = require('../models/PublishingLog');
const ScheduledPost = require('../models/ScheduledPost');
const SourceChannel = require('../models/SourceChannel');
const env = require('../config/env');
const { AppError } = require('../middleware/errorHandler');
const { canPublishToChannel } = require('../middleware/auth');
const {
  ingestDetectedMessage,
  processMessageWithAI,
} = require('../services/channelMonitorService');
const {
  generateCaptionFromExternalInput,
  appendChannelBrandingAndLink,
} = require('../services/geminiService');
const { storeMediaBuffer } = require('../config/cloudinary');
const { computePerceptualHash } = require('../utils/perceptualHash');
const { hashMessageContent, sha256, normalizeTextForHash } = require('../services/cryptoService');
const { extractUrls, extractOfficialNoticeNumbers } = require('../utils/promptSanitizer');
const DestinationChannel = require('../models/DestinationChannel');
const { emitMessageUpdated } = require('../services/notificationService');
const {
  editMessageContent,
  submitDraftForApproval,
  approveMessage,
  rejectMessage,
  scheduleMessage,
  resolveDuplicateReview,
} = require('../services/approvalService');
const { publishApprovedMessage } = require('../services/publishingService');
const { enqueueAIProcessing } = require('../services/queueService');
const { recordActivity } = require('../services/auditService');

async function listMessages(req, res, next) {
  try {
    const {
      status,
      category,
      sourceChannel,
      destinationChannel,
      search,
      page = 1,
      limit = 20,
    } = req.query;

    const query = {};
    if (status) {
      const statuses = String(status).split(',').map((s) => s.trim()).filter(Boolean);
      query.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
    }
    if (category) query.category = category;
    if (sourceChannel) query.sourceChannel = sourceChannel;
    if (destinationChannel) query.selectedDestination = destinationChannel;
    if (search) {
      const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { originalText: regex },
        { originalCaption: regex },
        { finalCaption: regex },
        { sourceChannelName: regex },
        { 'aiResult.title': regex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      Message.find(query)
        .populate('sourceChannel', 'name category channelUrl profileImage')
        .populate('selectedDestination', 'name category channelUrl permissionVerified canAutomatePublish')
        .populate('approvedBy', 'name email role')
        .populate('publishedBy', 'name email role')
        .populate('rejectedBy', 'name email role')
        .populate('duplicateInfo.matchedMessageId', 'sourceChannelName originalText aiResult.title createdAt status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Message.countDocuments(query),
    ]);

    res.json({
      success: true,
      messages: items,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getMessageById(req, res, next) {
  try {
    const message = await Message.findById(req.params.id)
      .populate('sourceChannel', 'name category channelUrl profileImage')
      .populate('selectedDestination', 'name category channelUrl permissionVerified canAutomatePublish brandingFooter')
      .populate('approvedBy', 'name email role')
      .populate('publishedBy', 'name email role')
      .populate('rejectedBy', 'name email role')
      .populate('lastEditedBy', 'name email role')
      .populate('duplicateInfo.matchedMessageId', 'sourceChannelName originalText finalCaption aiResult.title createdAt status')
      .lean();

    if (!message) {
      throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
    }

    const [approvals, publishingLogs, scheduledPosts] = await Promise.all([
      Approval.find({ message: message._id })
        .populate('approvedBy', 'name email role')
        .populate('approvedDestination', 'name category')
        .sort({ createdAt: -1 })
        .lean(),
      PublishingLog.find({ message: message._id })
        .populate('initiatedBy', 'name email role')
        .populate('destinationChannel', 'name category')
        .sort({ createdAt: -1 })
        .lean(),
      ScheduledPost.find({ message: message._id })
        .populate('destinationChannel', 'name category')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    res.json({
      success: true,
      message,
      approvals,
      publishingLogs,
      scheduledPosts,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Allows admins/moderators to ingest a notice manually (e.g. forwarded notice text/image/PDF)
 * into the real ingestion -> duplicate detection -> Gemini AI -> Pending Approval pipeline.
 */
async function ingestManualNotice(req, res, next) {
  try {
    const {
      sourceChannelId,
      sourceChannelName,
      sourceChannelUrl,
      originalText,
      originalCaption,
      originalTimestamp,
      runAiSync,
    } = req.body;

    let sourceChannel = null;
    if (sourceChannelId) {
      sourceChannel = await SourceChannel.findById(sourceChannelId);
    }

    const mediaFiles = (req.files || []).map((f) => ({
      buffer: f.buffer,
      mimeType: f.mimetype,
      originalFilename: f.originalname,
    }));

    const result = await ingestDetectedMessage({
      sourceChannel,
      sourceChannelName: sourceChannelName || sourceChannel?.name || 'Manual Submission',
      sourceChannelExternalId: sourceChannel?.channelId || 'manual',
      sourceChannelUrl: sourceChannelUrl || sourceChannel?.channelUrl || '',
      sourceMessageId: `manual_${Date.now()}_${uuidv4().slice(0, 8)}`,
      originalTimestamp: originalTimestamp ? new Date(originalTimestamp) : new Date(),
      originalText: originalText || '',
      originalCaption: originalCaption || '',
      mediaFiles,
      queueAIProcessor: runAiSync ? null : enqueueAIProcessing,
    });

    await recordActivity({
      actor: req.user,
      action: 'message.manual_ingested',
      resourceType: 'Message',
      resourceId: result.message?._id || '',
      details: { isDuplicate: Boolean(result.isDuplicate) },
      req,
    });

    res.status(201).json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

async function editMessage(req, res, next) {
  try {
    const { finalCaption, selectedDestination, category, saveAsDraft } = req.body;
    const result = await editMessageContent({
      messageId: req.params.id,
      user: req.user,
      finalCaption,
      selectedDestination,
      category,
      saveAsDraft: Boolean(saveAsDraft),
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function submitDraft(req, res, next) {
  try {
    const message = await submitDraftForApproval({
      messageId: req.params.id,
      user: req.user,
      req,
    });
    res.json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

async function regenerateAICaption(req, res, next) {
  try {
    const { destinationChannelId, language, extraInstructions, provider, modelOverride } =
      req.body || {};
    const message = await processMessageWithAI(req.params.id, {
      destinationChannelId,
      language,
      extraInstructions,
      provider: provider || null,
      modelOverride: modelOverride || null,
      isRegeneration: true,
    });

    await recordActivity({
      actor: req.user,
      action: 'message.ai_regenerated',
      resourceType: 'Message',
      resourceId: message._id,
      details: { language, destinationChannelId },
      req,
    });

    res.json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

/**
 * AI Create Caption Studio endpoint:
 * Accepts external notice text + optional images/PDFs, generates a Gemini AI caption
 * with the selected destination channel link automatically appended, and optionally saves
 * directly as a Draft or Pending Approval notice in MongoDB.
 */
async function aiCreateCaptionStudio(req, res, next) {
  try {
    const {
      originalText = '',
      sourceName = 'AI Caption Studio',
      destinationChannelId = '',
      language = 'Hinglish',
      extraInstructions = '',
      saveMode = 'draft', // 'preview' | 'draft' | 'pending_approval'
      provider = '', // '' | 'openai' | 'gemini'
      modelOverride = '',
    } = req.body || {};

    const mediaFiles = (req.files || []).map((f) => ({
      buffer: f.buffer,
      mimeType: f.mimetype,
      originalFilename: f.originalname,
    }));

    if (!String(originalText).trim() && mediaFiles.length === 0) {
      throw new AppError(
        'Please paste notice text or upload an image/PDF notice first.',
        400,
        'INPUT_REQUIRED'
      );
    }

    const aiOutput = await generateCaptionFromExternalInput({
      text: originalText,
      mediaFiles,
      destinationChannelId: destinationChannelId || null,
      language,
      extraInstructions,
      sourceName,
      provider: provider || null,
      modelOverride: modelOverride || null,
    });

    // If preview-only mode, return immediately without creating a DB message
    if (saveMode === 'preview') {
      return res.json({
        success: true,
        aiResult: aiOutput,
        message: null,
      });
    }

    // Store attachments so Draft / Pending Approval keeps original media for download
    const attachments = [];
    for (const file of mediaFiles) {
      const stored = await storeMediaBuffer({
        buffer: file.buffer,
        mimeType: file.mimeType,
        originalFilename: file.originalFilename,
      });
      const isImg = stored.mimeType?.startsWith('image/');
      const isPdf = stored.mimeType === 'application/pdf';
      const pHash = isImg ? await computePerceptualHash(file.buffer) : '';
      attachments.push({
        type: isImg ? 'image' : isPdf ? 'pdf' : 'document',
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

    const chosenDestId = destinationChannelId || aiOutput.matchedDestinationId || null;
    const status = saveMode === 'pending_approval' ? 'Pending Approval' : 'Draft';
    const normalizedText = normalizeTextForHash(originalText);

    const savedMessage = await Message.create({
      sourceChannelName: sourceName || 'AI Caption Studio',
      sourceChannelExternalId: 'ai-caption-studio',
      sourceMessageId: `studio_${Date.now()}_${uuidv4().slice(0, 8)}`,
      originalTimestamp: new Date(),
      originalText: String(originalText || '').trim(),
      extractedLinks: extractUrls(originalText),
      attachments,
      attribution: {
        sourceName: sourceName || 'AI Caption Studio',
        preserved: true,
      },
      textHash: normalizedText.length >= 12 ? sha256(normalizedText) : '',
      noticeNumbers: extractOfficialNoticeNumbers(originalText),
      aiResult: {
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
      },
      category: aiOutput.category,
      finalCaption: aiOutput.generatedCaption,
      selectedDestination: chosenDestId,
      contentVersion: 1,
      contentHash: hashMessageContent({
        caption: aiOutput.generatedCaption,
        mediaUrls: attachments.map((a) => a.url),
        destinationChannelId: chosenDestId,
      }),
      lastEditedBy: req.user._id,
      lastEditedAt: new Date(),
      status,
    });

    const populated = await Message.findById(savedMessage._id)
      .populate('selectedDestination', 'name category channelUrl brandingFooter')
      .lean();

    emitMessageUpdated(savedMessage);

    await recordActivity({
      actor: req.user,
      action: 'message.ai_caption_studio_created',
      resourceType: 'Message',
      resourceId: savedMessage._id,
      details: { saveMode, category: aiOutput.category, modelUsed: aiOutput.modelUsed },
      req,
    });

    res.status(201).json({
      success: true,
      aiResult: aiOutput,
      message: populated,
    });
  } catch (err) {
    next(err);
  }
}

async function approveOnly(req, res, next) {
  try {
    const {
      destinationChannelId,
      notes,
      autoGenerateCaption = false,
      ensureChannelLink = true,
      language = 'Hinglish',
    } = req.body || {};

    let existing = await Message.findById(req.params.id);
    if (!existing) {
      throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
    }

    // If requested (or AI caption wasn't generated yet), auto-generate via Gemini AI with channel link!
    if (autoGenerateCaption || (!existing.aiResult?.generatedCaption && !existing.finalCaption)) {
      existing = await processMessageWithAI(req.params.id, {
        destinationChannelId: destinationChannelId || existing.selectedDestination,
        language,
        isRegeneration: false,
      });
    } else if (ensureChannelLink) {
      const targetDestId = destinationChannelId || existing.selectedDestination;
      if (targetDestId) {
        const dest = await DestinationChannel.findById(targetDestId).lean();
        if (dest) {
          const enriched = appendChannelBrandingAndLink(existing.finalCaption, dest);
          if (enriched !== existing.finalCaption) {
            existing.finalCaption = enriched;
            existing.selectedDestination = dest._id;
            existing.contentHash = hashMessageContent({
              caption: enriched,
              mediaUrls: (existing.attachments || []).map((a) => a.url),
              destinationChannelId: dest._id,
            });
            await existing.save();
          }
        }
      }
    }

    const result = await approveMessage({
      messageId: req.params.id,
      user: req.user,
      destinationChannelId,
      notes,
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function approveAndPublish(req, res, next) {
  try {
    const { destinationChannelId, notes, mode = 'automated' } = req.body || {};
    const { approval } = await approveMessage({
      messageId: req.params.id,
      user: req.user,
      destinationChannelId,
      notes,
      req,
    });

    const publishResult = await publishApprovedMessage({
      messageId: req.params.id,
      approvalId: approval._id,
      idempotencyKey: approval.idempotencyKey,
      initiatedBy: req.user,
      mode,
      req,
    });

    res.json({
      success: true,
      approval,
      ...publishResult,
    });
  } catch (err) {
    next(err);
  }
}

async function publishMessage(req, res, next) {
  try {
    if (!['super_admin', 'admin'].includes(req.user.role)) {
      throw new AppError('Moderators cannot publish messages.', 403, 'PUBLISH_FORBIDDEN');
    }

    const existing = await Message.findById(req.params.id);
    if (!existing) {
      throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
    }
    if (existing.selectedDestination && !canPublishToChannel(req.user, existing.selectedDestination)) {
      throw new AppError(
        'You are not assigned to publish to this destination channel.',
        403,
        'CHANNEL_ACCESS_DENIED'
      );
    }

    const {
      mode = 'automated',
      manualNotes = '',
      allowManualRetryAfterReview = false,
    } = req.body || {};

    const result = await publishApprovedMessage({
      messageId: req.params.id,
      initiatedBy: req.user,
      mode,
      manualNotes,
      allowManualRetryAfterReview: Boolean(allowManualRetryAfterReview),
      req,
    });

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function rejectMessageHandler(req, res, next) {
  try {
    const { reason } = req.body || {};
    const message = await rejectMessage({
      messageId: req.params.id,
      user: req.user,
      reason,
      req,
    });
    res.json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

async function scheduleMessageHandler(req, res, next) {
  try {
    const { scheduledFor, destinationChannelId, notes } = req.body;
    const result = await scheduleMessage({
      messageId: req.params.id,
      user: req.user,
      scheduledFor,
      destinationChannelId,
      notes,
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function resolveDuplicateHandler(req, res, next) {
  try {
    const { resolution, runAI } = req.body;
    let message = await resolveDuplicateReview({
      messageId: req.params.id,
      user: req.user,
      resolution,
      req,
    });
    if (resolution === 'marked_not_duplicate' && runAI) {
      message = await processMessageWithAI(message._id);
    }
    res.json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

async function listScheduledPosts(req, res, next) {
  try {
    const posts = await ScheduledPost.find()
      .populate('message', 'aiResult.title finalCaption category status attachments')
      .populate('destinationChannel', 'name category channelUrl')
      .populate('createdBy', 'name email role')
      .sort({ scheduledFor: 1 })
      .limit(100)
      .lean();
    res.json({ success: true, scheduledPosts: posts });
  } catch (err) {
    next(err);
  }
}

async function cancelScheduledPost(req, res, next) {
  try {
    const post = await ScheduledPost.findById(req.params.id);
    if (!post) {
      throw new AppError('Scheduled post not found', 404, 'SCHEDULE_NOT_FOUND');
    }
    if (post.status !== 'scheduled') {
      throw new AppError(`Cannot cancel a post in status "${post.status}".`, 409, 'INVALID_STATE');
    }
    post.status = 'cancelled';
    post.cancelledBy = req.user._id;
    await post.save();

    await Message.findByIdAndUpdate(post.message, {
      $set: { status: 'Approved', scheduledFor: null },
    });

    await recordActivity({
      actor: req.user,
      action: 'schedule.cancelled',
      resourceType: 'ScheduledPost',
      resourceId: post._id,
      req,
    });

    res.json({ success: true, scheduledPost: post });
  } catch (err) {
    next(err);
  }
}

/**
 * Authenticated secure media download/preview endpoint (prevents unauthenticated exposure of local uploads).
 */
async function deleteMessage(req, res, next) {
  try {
    const message = await Message.findById(req.params.id).select('+attachments.localPath');
    if (!message) {
      throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
    }

    // Protect published audit records from non-super_admin deletion; allow Draft/Pending/Rejected/Duplicate deletion for Admin & Super Admin
    if (message.status === 'Published' && req.user.role !== 'super_admin') {
      throw new AppError(
        'Only a Super Admin can delete an already published notice.',
        403,
        'DELETE_PUBLISHED_FORBIDDEN'
      );
    }
    if (message.status !== 'Draft' && !['super_admin', 'admin'].includes(req.user.role)) {
      throw new AppError(
        'Only Admin or Super Admin can delete non-draft messages.',
        403,
        'DELETE_FORBIDDEN'
      );
    }

    // Clean up local uploaded attachment files if any
    for (const att of message.attachments || []) {
      if (att.storage === 'local' && att.localPath && fs.existsSync(att.localPath)) {
        fs.promises.unlink(att.localPath).catch(() => {});
      }
    }

    await ScheduledPost.deleteMany({ message: message._id });
    await Message.findByIdAndDelete(message._id);

    emitMessageUpdated({ _id: message._id, status: 'Deleted', category: message.category });

    await recordActivity({
      actor: req.user,
      action: 'message.deleted',
      resourceType: 'Message',
      resourceId: message._id,
      severity: 'warning',
      details: {
        title: message.aiResult?.title || '',
        previousStatus: message.status,
        sourceChannelName: message.sourceChannelName,
      },
      req,
    });

    res.json({ success: true, message: 'Notice deleted successfully.' });
  } catch (err) {
    next(err);
  }
}

async function serveSecureMedia(req, res, next) {
  try {
    const safeName = path.basename(req.params.filename || '');
    const fullPath = path.join(env.uploadsDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new AppError('Media file not found', 404, 'MEDIA_NOT_FOUND');
    }
    if (req.query.download === '1') {
      return res.download(fullPath, safeName);
    }
    return res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listMessages,
  getMessageById,
  ingestManualNotice,
  aiCreateCaptionStudio,
  editMessage,
  submitDraft,
  regenerateAICaption,
  approveOnly,
  approveAndPublish,
  publishMessage,
  rejectMessageHandler,
  scheduleMessageHandler,
  resolveDuplicateHandler,
  listScheduledPosts,
  cancelScheduledPost,
  deleteMessage,
  serveSecureMedia,
};
