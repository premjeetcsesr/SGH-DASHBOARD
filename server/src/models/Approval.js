const mongoose = require('mongoose');

const approvalSchema = new mongoose.Schema(
  {
    message: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      required: true,
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    approverRole: {
      type: String,
      enum: ['super_admin', 'admin'],
      required: true,
    },
    decision: {
      type: String,
      enum: ['approved', 'rejected', 'invalidated'],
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
    approvedCaptionSnapshot: {
      type: String,
      required: true,
    },
    approvedDestination: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DestinationChannel',
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    isValid: {
      type: Boolean,
      default: true,
      index: true,
    },
    invalidatedAt: {
      type: Date,
      default: null,
    },
    invalidatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    invalidationReason: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

approvalSchema.index({ message: 1, isValid: 1, createdAt: -1 });

module.exports = mongoose.model('Approval', approvalSchema);
