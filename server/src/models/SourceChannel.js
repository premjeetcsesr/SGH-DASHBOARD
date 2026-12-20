const mongoose = require('mongoose');

const CATEGORIES = [
  'BTEUP',
  'AKTU',
  'Scholarship',
  'Admission',
  'Examination',
  'Result',
  'Admit Card',
  'Internship',
  'Job',
  'Diploma Job',
  'Placement',
  'Recruitment',
  'Apprenticeship',
  'Government Scheme',
  'Technical Update',
  'Artificial Intelligence',
  'Free Course',
  'Certification',
  'Hackathon',
  'General Update',
  'Irrelevant',
];

const sourceChannelSchema = new mongoose.Schema(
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
      trim: true,
      default: '',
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
    monitoringEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    category: {
      type: String,
      enum: CATEGORIES,
      default: 'General Update',
      index: true,
    },
    defaultDestinationChannel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DestinationChannel',
      default: null,
    },
    keywordFilters: {
      include: [{ type: String, trim: true }],
      exclude: [{ type: String, trim: true }],
    },
    isAuthorizedSource: {
      type: Boolean,
      default: true,
    },
    attributionLabel: {
      type: String,
      trim: true,
      default: '',
    },
    lastFetchedMessageId: {
      type: String,
      default: '',
    },
    lastPolledAt: {
      type: Date,
      default: null,
    },
    lastMessageDetectedAt: {
      type: Date,
      default: null,
    },
    totalDetectedCount: {
      type: Number,
      default: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

sourceChannelSchema.index(
  { channelId: 1 },
  { unique: true, partialFilterExpression: { channelId: { $gt: '' } } }
);

module.exports = mongoose.model('SourceChannel', sourceChannelSchema);
module.exports.CATEGORIES = CATEGORIES;
