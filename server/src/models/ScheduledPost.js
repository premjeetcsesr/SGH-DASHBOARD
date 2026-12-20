const mongoose = require('mongoose');

const scheduledPostSchema = new mongoose.Schema(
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
    scheduledFor: {
      type: Date,
      required: true,
      index: true,
    },
    approvedContentVersion: {
      type: Number,
      required: true,
    },
    approvedContentHash: {
      type: String,
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['scheduled', 'processing', 'published', 'cancelled', 'failed', 'invalidated'],
      default: 'scheduled',
      index: true,
    },
    queueJobId: {
      type: String,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    executedAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

scheduledPostSchema.index({ status: 1, scheduledFor: 1 });

module.exports = mongoose.model('ScheduledPost', scheduledPostSchema);
