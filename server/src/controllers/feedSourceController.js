const FeedSource = require('../models/FeedSource');
const { AppError } = require('../middleware/errorHandler');
const { encrypt } = require('../services/cryptoService');
const {
  scanFeedSourceById,
  scanAllFeedSources,
  clipFromBrowserUrl,
} = require('../services/noticeCollectorService');
const { enqueueAIProcessing } = require('../services/queueService');
const { recordActivity } = require('../services/auditService');

async function listFeedSources(req, res, next) {
  try {
    const sources = await FeedSource.find()
      .populate('defaultDestinationChannel', 'name category channelUrl')
      .sort({ isDefaultSeed: -1, createdAt: -1 });
    res.json({
      success: true,
      sources: sources.map((s) => s.toSafeJSON()),
    });
  } catch (err) {
    next(err);
  }
}

async function createFeedSource(req, res, next) {
  try {
    const {
      name,
      type,
      url = '',
      description = '',
      category = 'BTEUP',
      defaultDestinationChannel = null,
      enabled = true,
      keywordFilters = { include: [], exclude: [] },
      websiteConfig = {},
      gmailConfig = {},
    } = req.body;

    if (type !== 'gmail_imap' && !url) {
      throw new AppError('URL is required for Google Alerts RSS or Official Website sources.', 400, 'URL_REQUIRED');
    }

    const gmailDoc = {
      email: gmailConfig.email || '',
      imapHost: gmailConfig.imapHost || 'imap.gmail.com',
      imapPort: gmailConfig.imapPort || 993,
      mailbox: gmailConfig.mailbox || 'INBOX',
      fromFilter: gmailConfig.fromFilter || '',
      subjectKeywords: gmailConfig.subjectKeywords || [],
      maxEmailsPerScan: gmailConfig.maxEmailsPerScan || 10,
      hasAppPassword: false,
      encryptedAppPassword: '',
    };

    if (type === 'gmail_imap') {
      if (!gmailConfig.email || !gmailConfig.appPassword) {
        throw new AppError('Gmail email and App Password are required.', 400, 'GMAIL_CREDENTIALS_REQUIRED');
      }
      gmailDoc.encryptedAppPassword = encrypt(String(gmailConfig.appPassword).replace(/\s+/g, ''));
      gmailDoc.hasAppPassword = true;
    }

    const source = await FeedSource.create({
      name: name.trim(),
      type,
      url: url.trim(),
      description: description.trim(),
      category,
      defaultDestinationChannel: defaultDestinationChannel || null,
      enabled: Boolean(enabled),
      keywordFilters: {
        include: keywordFilters?.include || [],
        exclude: keywordFilters?.exclude || [],
      },
      websiteConfig: {
        linkSelector: websiteConfig?.linkSelector || '',
        downloadLinkedPdf: websiteConfig?.downloadLinkedPdf !== false,
        maxItemsPerScan: websiteConfig?.maxItemsPerScan || 8,
      },
      gmailConfig: gmailDoc,
      createdBy: req.user._id,
    });

    await recordActivity({
      actor: req.user,
      action: 'feed_source.created',
      resourceType: 'FeedSource',
      resourceId: source._id,
      details: { name: source.name, type: source.type, category: source.category },
      req,
    });

    res.status(201).json({ success: true, source: source.toSafeJSON() });
  } catch (err) {
    next(err);
  }
}

async function updateFeedSource(req, res, next) {
  try {
    const source = await FeedSource.findById(req.params.id).select('+gmailConfig.encryptedAppPassword');
    if (!source) {
      throw new AppError('Feed source not found', 404, 'FEED_SOURCE_NOT_FOUND');
    }

    const simpleFields = [
      'name',
      'url',
      'description',
      'category',
      'defaultDestinationChannel',
      'enabled',
      'keywordFilters',
    ];
    for (const key of simpleFields) {
      if (req.body[key] !== undefined) source[key] = req.body[key];
    }

    if (req.body.websiteConfig) {
      source.websiteConfig = {
        ...(source.websiteConfig?.toObject ? source.websiteConfig.toObject() : source.websiteConfig || {}),
        ...req.body.websiteConfig,
      };
    }

    if (req.body.gmailConfig) {
      const gc = req.body.gmailConfig;
      if (gc.email !== undefined) source.gmailConfig.email = gc.email;
      if (gc.fromFilter !== undefined) source.gmailConfig.fromFilter = gc.fromFilter;
      if (gc.subjectKeywords !== undefined) source.gmailConfig.subjectKeywords = gc.subjectKeywords;
      if (gc.mailbox !== undefined) source.gmailConfig.mailbox = gc.mailbox;
      if (gc.maxEmailsPerScan !== undefined) source.gmailConfig.maxEmailsPerScan = gc.maxEmailsPerScan;
      if (gc.appPassword && String(gc.appPassword).trim().length >= 8) {
        source.gmailConfig.encryptedAppPassword = encrypt(String(gc.appPassword).replace(/\s+/g, ''));
        source.gmailConfig.hasAppPassword = true;
      }
    }

    await source.save();

    await recordActivity({
      actor: req.user,
      action: 'feed_source.updated',
      resourceType: 'FeedSource',
      resourceId: source._id,
      details: { name: source.name, enabled: source.enabled },
      req,
    });

    res.json({ success: true, source: source.toSafeJSON() });
  } catch (err) {
    next(err);
  }
}

async function deleteFeedSource(req, res, next) {
  try {
    const deleted = await FeedSource.findByIdAndDelete(req.params.id);
    if (!deleted) {
      throw new AppError('Feed source not found', 404, 'FEED_SOURCE_NOT_FOUND');
    }
    await recordActivity({
      actor: req.user,
      action: 'feed_source.deleted',
      resourceType: 'FeedSource',
      resourceId: deleted._id,
      severity: 'warning',
      details: { name: deleted.name, type: deleted.type },
      req,
    });
    res.json({ success: true, message: 'Feed source deleted.' });
  } catch (err) {
    next(err);
  }
}

async function scanSingleFeedSource(req, res, next) {
  try {
    const result = await scanFeedSourceById(req.params.id, {
      queueAIProcessor: enqueueAIProcessing,
      actor: req.user,
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function scanAllSourcesHandler(req, res, next) {
  try {
    const summary = await scanAllFeedSources({
      queueAIProcessor: enqueueAIProcessing,
      actor: req.user,
      req,
    });
    res.json({ success: true, ...summary });
  } catch (err) {
    next(err);
  }
}

async function clipUrlHandler(req, res, next) {
  try {
    const { url, title, notes, category, destinationChannelId, sourceName } = req.body;
    const result = await clipFromBrowserUrl({
      url,
      title,
      notes,
      category,
      destinationChannelId: destinationChannelId || null,
      sourceName: sourceName || 'Google / Browser Clipper',
      user: req.user,
      req,
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listFeedSources,
  createFeedSource,
  updateFeedSource,
  deleteFeedSource,
  scanSingleFeedSource,
  scanAllSourcesHandler,
  clipUrlHandler,
};
