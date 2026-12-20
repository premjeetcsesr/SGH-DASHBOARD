const mongoose = require('mongoose');
const { CATEGORIES } = require('./SourceChannel');

const destinationChannelSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    channelId: {
      type: String,
      trim: true,
      index: true,
      default: '',
    },
    inviteCode: {
      type: String,
      trim: true,
      index: true,
      default: '',
    },
    channelUrl: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: CATEGORIES,
      default: 'General Update',
      index: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    profileImage: {
      type: String,
      default: '',
    },
    customPrompt: {
      type: String,
      default: '',
    },
    brandingHeader: {
      type: String,
      default: '',
    },
    brandingFooter: {
      type: String,
      default: '— Shared via Study Group Hub (https://www.studygrouphub.in)',
    },
    preferredLanguage: {
      type: String,
      enum: ['Hinglish', 'Hindi', 'English'],
      default: 'Hinglish',
    },
    publishingEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    permissionVerified: {
      type: Boolean,
      default: false,
    },
    permissionRole: {
      type: String,
      enum: ['owner', 'admin', 'subscriber', 'unknown'],
      default: 'unknown',
    },
    canAutomatePublish: {
      type: Boolean,
      default: false,
    },
    lastPermissionCheckAt: {
      type: Date,
      default: null,
    },
    scheduleConfig: {
      quietHoursEnabled: { type: Boolean, default: false },
      quietStartHour: { type: Number, default: 23, min: 0, max: 23 },
      quietEndHour: { type: Number, default: 6, min: 0, max: 23 },
      defaultDelayMinutes: { type: Number, default: 0, min: 0, max: 1440 },
    },
    totalPublishedCount: {
      type: Number,
      default: 0,
    },
    lastPublishedAt: {
      type: Date,
      default: null,
    },
    isDefaultSeed: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

destinationChannelSchema.index(
  { channelUrl: 1 },
  { unique: true }
);

module.exports = mongoose.model('DestinationChannel', destinationChannelSchema);
