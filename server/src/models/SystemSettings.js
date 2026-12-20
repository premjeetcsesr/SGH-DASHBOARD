const mongoose = require('mongoose');

const systemSettingsSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      unique: true,
      default: 'default',
    },
    platformName: {
      type: String,
      default: 'SGH Auto Publisher',
    },
    organizationName: {
      type: String,
      default: 'Study Group Hub',
    },
    websiteUrl: {
      type: String,
      default: 'https://www.studygrouphub.in',
    },
    defaultBrandingFooter: {
      type: String,
      default: '📚 Study Group Hub | https://www.studygrouphub.in',
    },
    emergencyStopPublishing: {
      type: Boolean,
      default: false,
      index: true,
    },
    emergencyStopReason: {
      type: String,
      default: '',
    },
    emergencyStoppedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    emergencyStoppedAt: {
      type: Date,
      default: null,
    },
    pollingEnabled: {
      type: Boolean,
      default: true,
    },
    pollIntervalMinutes: {
      type: Number,
      default: 2,
      min: 1,
      max: 60,
    },
    duplicatePerceptualHashMaxDistance: {
      type: Number,
      default: 8,
      min: 0,
      max: 32,
    },
    duplicateCaptionSimilarityThreshold: {
      type: Number,
      default: 0.78,
      min: 0.5,
      max: 0.99,
    },
    maxPublishRetries: {
      type: Number,
      default: 3,
      min: 1,
      max: 10,
    },
    requireManualApprovalAlways: {
      type: Boolean,
      default: true,
      immutable: true, // Hard-enforced platform invariant: never allow bypassing admin approval
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SystemSettings', systemSettingsSchema);
