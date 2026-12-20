const mongoose = require('mongoose');
const { CATEGORIES } = require('./SourceChannel');

const FEED_SOURCE_TYPES = [
  'google_alert_rss',
  'official_website',
  'gmail_imap',
];

const feedSourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    type: {
      type: String,
      enum: FEED_SOURCE_TYPES,
      required: true,
      index: true,
    },
    url: {
      type: String,
      trim: true,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      enum: CATEGORIES,
      default: 'BTEUP',
      index: true,
    },
    defaultDestinationChannel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DestinationChannel',
      default: null,
    },
    enabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    keywordFilters: {
      include: [{ type: String, trim: true }],
      exclude: [{ type: String, trim: true }],
    },
    websiteConfig: {
      linkSelector: { type: String, default: '' },
      downloadLinkedPdf: { type: Boolean, default: true },
      maxItemsPerScan: { type: Number, default: 8, min: 1, max: 30 },
    },
    gmailConfig: {
      email: { type: String, trim: true, lowercase: true, default: '' },
      encryptedAppPassword: { type: String, default: '', select: false },
      hasAppPassword: { type: Boolean, default: false },
      imapHost: { type: String, default: 'imap.gmail.com' },
      imapPort: { type: Number, default: 993 },
      mailbox: { type: String, default: 'INBOX' },
      fromFilter: { type: String, trim: true, default: '' },
      subjectKeywords: [{ type: String, trim: true }],
      maxEmailsPerScan: { type: Number, default: 10, min: 1, max: 30 },
    },
    lastScannedAt: { type: Date, default: null },
    lastCollectedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    totalCollectedCount: { type: Number, default: 0 },
    isDefaultSeed: { type: Boolean, default: false },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

feedSourceSchema.methods.toSafeJSON = function toSafeJSON() {
  const obj = this.toObject({ virtuals: true });
  if (obj.gmailConfig) {
    delete obj.gmailConfig.encryptedAppPassword;
  }
  return obj;
};

module.exports = mongoose.model('FeedSource', feedSourceSchema);
module.exports.FEED_SOURCE_TYPES = FEED_SOURCE_TYPES;
