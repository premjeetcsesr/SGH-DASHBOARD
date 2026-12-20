const mongoose = require('mongoose');
const { CATEGORIES } = require('./SourceChannel');

const MESSAGE_STATUSES = [
  'Detected',
  'AI Processing',
  'Pending Approval',
  'Draft',
  'Approved',
  'Scheduled',
  'Publishing',
  'Published',
  'Rejected',
  'Failed',
  'Duplicate',
];

const attachmentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['image', 'pdf', 'video', 'document', 'other'],
      default: 'other',
    },
    mimeType: { type: String, default: '' },
    url: { type: String, default: '' },
    localPath: { type: String, default: '', select: false },
    publicId: { type: String, default: '' },
    storage: { type: String, enum: ['cloudinary', 'local', 'external'], default: 'local' },
    originalFilename: { type: String, default: '' },
    bytes: { type: Number, default: 0 },
    perceptualHash: { type: String, default: '', index: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    // Source & ingestion metadata
    sourceChannel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SourceChannel',
      default: null,
      index: true,
    },
    sourceChannelName: {
      type: String,
      required: true,
      trim: true,
    },
    sourceChannelExternalId: {
      type: String,
      default: '',
      index: true,
    },
    sourceChannelUrl: {
      type: String,
      default: '',
    },
    sourceMessageId: {
      type: String,
      required: true,
      index: true,
    },
    originalTimestamp: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    originalText: {
      type: String,
      default: '',
    },
    originalCaption: {
      type: String,
      default: '',
    },
    extractedLinks: [{ type: String }],
    attachments: [attachmentSchema],
    attribution: {
      sourceName: { type: String, default: '' },
      sourceUrl: { type: String, default: '' },
      preserved: { type: Boolean, default: true },
    },

    // Deduplication fingerprints
    textHash: {
      type: String,
      default: '',
      index: true,
    },
    noticeNumbers: [{ type: String, index: true }],
    duplicateInfo: {
      isDuplicate: { type: Boolean, default: false, index: true },
      matchType: {
        type: String,
        enum: [
          'none',
          'source_message_id',
          'text_sha256',
          'image_phash',
          'caption_similarity',
          'notice_number',
          'cross_channel',
        ],
        default: 'none',
      },
      matchedMessageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Message',
        default: null,
      },
      similarityScore: { type: Number, default: 0 },
      reason: { type: String, default: '' },
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      reviewedAt: { type: Date, default: null },
      reviewResolution: {
        type: String,
        enum: ['pending', 'confirmed_duplicate', 'marked_not_duplicate'],
        default: 'pending',
      },
    },

    // Gemini AI analysis output (Full SGH Master Schema)
    aiResult: {
      title: { type: String, default: '' },
      category: {
        type: String,
        enum: CATEGORIES,
        default: 'General Update',
      },
      educationalBoard: {
        type: String,
        enum: ['BTEUP', 'AKTU', 'BOTH', 'OTHER', 'UNKNOWN'],
        default: 'UNKNOWN',
      },
      targetAudience: { type: String, default: 'Unknown' },
      language: { type: String, default: 'Hinglish' },
      generatedCaption: { type: String, default: '' },
      destinationCaptions: {
        BTEUP: { type: String, default: null },
        AKTU: { type: String, default: null },
      },
      sourceOrganization: { type: String, default: null },
      noticeNumber: { type: String, default: null },
      importantDates: [{ type: String }],
      deadlines: [{ type: String }],
      applicationDeadline: { type: String, default: null },
      applicationFee: { type: String, default: null },
      eligibility: [{ type: String }],
      eligibleBranches: [{ type: String }],
      sourceLinks: [{ type: String }],
      suggestedDestination: { type: String, default: 'MANUAL_REVIEW' },
      priority: {
        type: String,
        enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'],
        default: 'NORMAL',
      },
      isExpired: { type: Boolean, default: null },
      isRelevant: { type: Boolean, default: true },
      verificationStatus: {
        type: String,
        enum: ['VERIFIED', 'UNVERIFIED', 'PARTIALLY_VERIFIED', 'SUSPICIOUS'],
        default: 'UNVERIFIED',
      },
      requiresReview: { type: Boolean, default: true },
      adminApprovalRequired: { type: Boolean, default: true },
      approvalStatus: { type: String, default: 'PENDING_APPROVAL' },
      warnings: [{ type: String }],
      modelUsed: { type: String, default: '' },
      processedAt: { type: Date, default: null },
      promptInjectionDetected: { type: Boolean, default: false },
      rawError: { type: String, default: '' },
    },

    // Editorial & Versioning state
    category: {
      type: String,
      enum: CATEGORIES,
      default: 'General Update',
      index: true,
    },
    finalCaption: {
      type: String,
      default: '',
    },
    selectedDestination: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DestinationChannel',
      default: null,
      index: true,
    },
    contentVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    contentHash: {
      type: String,
      default: '',
    },
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastEditedAt: {
      type: Date,
      default: null,
    },

    // Lifecycle status
    status: {
      type: String,
      enum: MESSAGE_STATUSES,
      default: 'Detected',
      index: true,
    },

    // Approval tracking (enforced on backend & worker)
    activeApproval: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Approval',
      default: null,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvedContentVersion: {
      type: Number,
      default: null,
    },
    approvedContentHash: {
      type: String,
      default: '',
    },

    // Rejection tracking
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: '',
    },

    // Publishing & idempotency
    publishIdempotencyKey: {
      type: String,
      default: '',
      index: true,
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    publishedWhatsAppMessageId: {
      type: String,
      default: '',
    },
    publishingMode: {
      type: String,
      enum: ['none', 'automated', 'manual_fallback'],
      default: 'none',
    },
    publishRetryCount: {
      type: Number,
      default: 0,
    },
    requiresManualReviewBeforeRetry: {
      type: Boolean,
      default: false,
    },
    lastPublishError: {
      type: String,
      default: '',
    },
    scheduledFor: {
      type: Date,
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

messageSchema.index({ sourceChannelExternalId: 1, sourceMessageId: 1 });
messageSchema.index({ status: 1, createdAt: -1 });
messageSchema.index({ category: 1, status: 1 });

module.exports = mongoose.model('Message', messageSchema);
module.exports.MESSAGE_STATUSES = MESSAGE_STATUSES;
