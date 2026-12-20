const mongoose = require('mongoose');

const publishingLogSchema = new mongoose.Schema(
  {
    message: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      required: true,
      index: true,
    },
    approval: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Approval',
      required: true,
      index: true,
    },
    destinationChannel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DestinationChannel',
      required: true,
      index: true,
    },
    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    attemptNumber: {
      type: Number,
      required: true,
      default: 1,
    },
    idempotencyKey: {
      type: String,
      required: true,
      index: true,
    },
    mode: {
      type: String,
      enum: ['automated', 'manual_fallback'],
      default: 'automated',
    },
    status: {
      type: String,
      enum: ['started', 'published', 'failed', 'uncertain', 'blocked'],
      required: true,
      index: true,
    },
    contentVersion: {
      type: Number,
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
    },
    captionSnapshot: {
      type: String,
      required: true,
    },
    whatsappMessageId: {
      type: String,
      default: '',
    },
    errorMessage: {
      type: String,
      default: '',
    },
    requiresManualReview: {
      type: Boolean,
      default: false,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

publishingLogSchema.index({ idempotencyKey: 1, status: 1 });
publishingLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('PublishingLog', publishingLogSchema);
