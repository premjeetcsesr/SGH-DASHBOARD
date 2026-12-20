const { execFile } = require('child_process');
const { promisify } = require('util');
const RSSParser = require('rss-parser');
const cheerio = require('cheerio');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { v4: uuidv4 } = require('uuid');
const FeedSource = require('../models/FeedSource');
const DestinationChannel = require('../models/DestinationChannel');
const { decrypt, sha256 } = require('./cryptoService');
const {
  ingestDetectedMessage,
  matchesKeywordFilters,
} = require('./channelMonitorService');
const { recordActivity } = require('./auditService');
const logger = require('../utils/logger');

const execFileAsync = promisify(execFile);

const rssParser = new RSSParser({
  timeout: 15000,
  headers: {
    'User-Agent': 'SGH-Auto-Publisher/1.0 (+https://www.studygrouphub.in)',
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
  },
});

const DEFAULT_EDUCATIONAL_LINK_REGEX =
  /(notice|circular|exam|result|bteup|aktu|diploma|polytechnic|jeecup|upjee|scholarship|internship|apprentice|vacancy|recruitment|job|admit|schedule|time\s*table|application\s*form|admission|practical|back\s*paper|merit|counselling|counseling|revaluation|scrutiny|\.pdf)/i;

const STATIC_NAV_JUNK_URL_REGEX =
  /\/(contact-us|contact|about-us|about|privacy-policy|privacy|terms|disclaimer|sitemap|faq|feedback|help|login|register|gallery|home|index|seat-matrix|information-bulletin|activity-board|e-services|accessibility|copyright|hyperlinking|web-information-manager)\/?$/i;

const STATIC_NAV_JUNK_TEXT_REGEX =
  /^(home|about us|contact us|contact|login|sign in|register|seat matrix|information bulletin|activity board|sitemap|privacy policy|disclaimer|feedback|faq|help|gallery|read more|click here|view all|skip to main content|screen reader)$/i;

/**
 * Unwraps Google Alerts redirect links like https://www.google.com/url?...&url=https://bteup.ac.in/...
 */
function unwrapGoogleAlertUrl(rawUrl = '') {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('google.') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('url') || parsed.searchParams.get('q');
      if (target) return target;
    }
  } catch {
    // Keep original URL
  }
  return String(rawUrl || '').trim();
}

function stripHtml(html = '') {
  if (!html) return '';
  const $ = cheerio.load(String(html));
  $('script, style, noscript').remove();
  return $.text().replace(/\s+/g, ' ').trim();
}

function resolveAbsoluteUrl(href = '', baseUrl = '') {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return '';
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 SGH-Auto-Publisher/1.0',
        Accept: 'text/html,application/xhtml+xml,application/xml,application/pdf,*/*;q=0.8',
        ...(options.headers || {}),
      },
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextOrBufferViaOsCurl(url, asBuffer = false, timeoutSec = 20) {
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const args = [
    '-fsSL',
    '--max-time',
    String(timeoutSec),
    '-A',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    url,
  ];
  const { stdout } = await execFileAsync(curlBin, args, {
    encoding: asBuffer ? 'buffer' : 'utf8',
    maxBuffer: 14 * 1024 * 1024,
  });
  return stdout;
}

async function fetchPageHtml(url, timeoutMs = 20000) {
  try {
    const res = await fetchWithTimeout(url, {}, timeoutMs);
    if (!res.ok) {
      throw new Error(`Website returned HTTP ${res.status} (${res.statusText})`);
    }
    return await res.text();
  } catch (err) {
    const causeMsg = `${err?.message || ''} ${err?.cause?.code || ''} ${err?.cause?.message || ''}`;
    const isLegacyGovTls =
      /ERR_SSL_UNSAFE_LEGACY_RENEGOTIATION_DISABLED|UNABLE_TO_VERIFY_LEAF_SIGNATURE|fetch failed/i.test(
        causeMsg
      );
    if (isLegacyGovTls) {
      logger.info({ url }, 'Falling back to OS curl (full OS TLS/AIA verification) for legacy portal');
      return fetchTextOrBufferViaOsCurl(url, false, Math.ceil(timeoutMs / 1000));
    }
    throw err;
  }
}

async function tryDownloadAttachmentFromUrl(url, maxBytes = 10 * 1024 * 1024) {
  if (!url) return null;
  const isPdfUrl = /\.pdf(\?|$)/i.test(url);
  const isImgUrl = /\.(jpg|jpeg|png|webp)(\?|$)/i.test(url);
  const pathname = new URL(url).pathname;
  const baseName = decodeURIComponent(pathname.split('/').pop() || (isPdfUrl ? 'notice.pdf' : 'notice.jpg')).slice(0, 120);

  try {
    const res = await fetchWithTimeout(url, {}, 15000);
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const isPdf = contentType === 'application/pdf' || isPdfUrl;
    const isImg = contentType.startsWith('image/') || isImgUrl;
    if (!isPdf && !isImg) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > maxBytes) return null;

    return {
      buffer: Buffer.from(arrayBuf),
      mimeType: isPdf ? 'application/pdf' : contentType || 'image/jpeg',
      originalFilename: baseName,
    };
  } catch (err) {
    // Fallback to OS curl for Indian .gov.in/.ac.in portals with legacy TLS/missing AIA intermediates
    if (isPdfUrl || isImgUrl) {
      try {
        const buf = await fetchTextOrBufferViaOsCurl(url, true, 20);
        if (buf && buf.length > 0 && buf.length <= maxBytes) {
          return {
            buffer: buf,
            mimeType: isPdfUrl ? 'application/pdf' : 'image/jpeg',
            originalFilename: baseName,
          };
        }
      } catch (curlErr) {
        logger.debug({ url, err: curlErr.message }, 'OS curl attachment fallback skipped');
      }
    }
    logger.debug({ url, err: err.message }, 'Optional linked PDF/image download skipped');
    return null;
  }
}

async function resolveDefaultDestination(feedSource) {
  if (feedSource.defaultDestinationChannel) return feedSource.defaultDestinationChannel;
  const cat = feedSource.category || 'BTEUP';
  const match =
    (await DestinationChannel.findOne({ category: cat }).select('_id').lean()) ||
    (await DestinationChannel.findOne({ category: 'BTEUP' }).select('_id').lean()) ||
    (await DestinationChannel.findOne().select('_id').lean());
  return match?._id || null;
}

/**
 * 1. GOOGLE ALERTS RSS / ATOM COLLECTOR
 */
async function scanGoogleAlertRss(feedSource, { queueAIProcessor = null } = {}) {
  if (!feedSource.url) {
    throw new Error('Google Alerts RSS URL is required');
  }

  const feed = await rssParser.parseURL(feedSource.url);
  const items = (feed.items || []).slice(0, feedSource.websiteConfig?.maxItemsPerScan || 10);
  const destId = await resolveDefaultDestination(feedSource);

  let collected = 0;
  let duplicates = 0;
  let skipped = 0;

  for (const item of items) {
    const cleanUrl = unwrapGoogleAlertUrl(item.link || item.guid || '');
    const title = stripHtml(item.title || '');
    const snippet = stripHtml(item.contentSnippet || item.content || item.summary || '');
    const combinedText = [
      title,
      snippet && snippet !== title ? snippet : '',
      cleanUrl ? `Official Link: ${cleanUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    if (!combinedText.trim()) {
      skipped += 1;
      continue;
    }

    if (feedSource.keywordFilters) {
      const check = matchesKeywordFilters(combinedText, feedSource.keywordFilters);
      if (!check.allowed) {
        skipped += 1;
        continue;
      }
    }

    const sourceMessageId = `rss_${sha256(`${feedSource._id}:${item.guid || cleanUrl || title}`).slice(0, 24)}`;

    const mediaFiles = [];
    if (cleanUrl && /\.pdf(\?|$)/i.test(cleanUrl)) {
      const pdf = await tryDownloadAttachmentFromUrl(cleanUrl);
      if (pdf) mediaFiles.push(pdf);
    }

    const res = await ingestDetectedMessage({
      sourceChannel: {
        _id: null,
        name: feedSource.name,
        category: feedSource.category,
        defaultDestinationChannel: destId,
        channelUrl: cleanUrl || feedSource.url,
        attributionLabel: `${feedSource.name} (Google Alerts)`,
      },
      sourceChannelName: `${feedSource.name} [Google Alerts]`,
      sourceChannelExternalId: `feed:${feedSource._id}`,
      sourceChannelUrl: cleanUrl || feedSource.url,
      sourceMessageId,
      originalTimestamp: item.isoDate || item.pubDate ? new Date(item.isoDate || item.pubDate) : new Date(),
      originalText: combinedText,
      mediaFiles,
      queueAIProcessor,
    });

    if (res.skipped) skipped += 1;
    else if (res.isDuplicate) duplicates += 1;
    else collected += 1;
  }

  return { scannedItems: items.length, collected, duplicates, skipped };
}

/**
 * 2. OFFICIAL WEBSITE NOTICE WATCHER (BTEUP, AKTU, JEECUP, Diploma Jobs, etc.)
 */
async function scanOfficialWebsite(feedSource, { queueAIProcessor = null } = {}) {
  if (!feedSource.url) {
    throw new Error('Website URL is required');
  }

  const html = await fetchPageHtml(feedSource.url, 20000);
  const $ = cheerio.load(html);
  const customSelector = feedSource.websiteConfig?.linkSelector?.trim() || '';
  const selector = customSelector || 'a[href]';
  const maxItems = feedSource.websiteConfig?.maxItemsPerScan || 8;
  const downloadPdf = feedSource.websiteConfig?.downloadLinkedPdf !== false;
  const destId = await resolveDefaultDestination(feedSource);

  // When using default link discovery, remove header/nav/footer menus so static links don't pollute Pending Approvals
  if (!customSelector) {
    $('header, nav, footer, .navbar, .nav, .menu, #menu, .footer, .header, .breadcrumb, .breadcrumbs').remove();
  }

  const normalizedBaseUrl = feedSource.url.replace(/\/+$/, '').toLowerCase();
  const candidates = [];
  const seenUrls = new Set();

  $(selector).each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || href.startsWith('#') || /^javascript:/i.test(href) || /^mailto:/i.test(href) || /^tel:/i.test(href)) {
      return;
    }

    const absUrl = resolveAbsoluteUrl(href, feedSource.url);
    if (!absUrl || seenUrls.has(absUrl)) return;
    if (absUrl.replace(/\/+$/, '').toLowerCase() === normalizedBaseUrl) return;
    if (STATIC_NAV_JUNK_URL_REGEX.test(absUrl)) return;

    const isPdfLink = /\.pdf(\?|$)/i.test(absUrl);
    let text = $(el).text().replace(/\s+/g, ' ').trim();
    // On govt portals (e.g., scholarship.up.gov.in), PDF links often wrap an icon inside an <li> or <td>
    if (text.length < 8 && isPdfLink) {
      const parentText = $(el).closest('li, tr, p, div').text().replace(/\s+/g, ' ').trim();
      const fileLabel = decodeURIComponent(new URL(absUrl).pathname.split('/').pop() || '');
      text = parentText.length >= 10 && parentText.length <= 260 ? parentText : fileLabel;
    }

    if (!isPdfLink && text.length < 18) return;
    if (text.length < 4) return;
    if (STATIC_NAV_JUNK_TEXT_REGEX.test(text)) return;

    // Skip old static user manuals / archived 2016-2023 rulebooks on scholarship portal unless explicitly searched
    if (/user help manual|niyamawali\s*20(1\d|2[0-3])/i.test(`${text} ${absUrl}`)) {
      return;
    }

    // Require notice/educational/job relevance unless custom selector was provided
    if (!customSelector && !DEFAULT_EDUCATIONAL_LINK_REGEX.test(`${text} ${absUrl}`)) {
      return;
    }

    seenUrls.add(absUrl);
    candidates.push({ title: text, url: absUrl });
  });

  const selected = candidates.slice(0, maxItems);
  let collected = 0;
  let duplicates = 0;
  let skipped = 0;

  for (const item of selected) {
    const combinedText = `${item.title}\n\nOfficial Notice Link: ${item.url}\nSource Website: ${feedSource.name}`;

    if (feedSource.keywordFilters) {
      const check = matchesKeywordFilters(combinedText, feedSource.keywordFilters);
      if (!check.allowed) {
        skipped += 1;
        continue;
      }
    }

    const sourceMessageId = `web_${sha256(`${feedSource._id}:${item.url}:${item.title}`).slice(0, 24)}`;

    const mediaFiles = [];
    if (downloadPdf && /\.(pdf|jpg|jpeg|png|webp)(\?|$)/i.test(item.url)) {
      const file = await tryDownloadAttachmentFromUrl(item.url);
      if (file) mediaFiles.push(file);
    }

    const ing = await ingestDetectedMessage({
      sourceChannel: {
        _id: null,
        name: feedSource.name,
        category: feedSource.category,
        defaultDestinationChannel: destId,
        channelUrl: item.url,
        attributionLabel: feedSource.name,
      },
      sourceChannelName: `${feedSource.name} [Official Website]`,
      sourceChannelExternalId: `feed:${feedSource._id}`,
      sourceChannelUrl: item.url,
      sourceMessageId,
      originalTimestamp: new Date(),
      originalText: combinedText,
      mediaFiles,
      queueAIProcessor,
    });

    if (ing.skipped) skipped += 1;
    else if (ing.isDuplicate) duplicates += 1;
    else collected += 1;
  }

  return { scannedItems: selected.length, totalMatchedLinks: candidates.length, collected, duplicates, skipped };
}

/**
 * 3. GMAIL IMAP AUTO-READER (Reads Google Alerts emails, official notices, & PDF/Image attachments)
 */
async function scanGmailInbox(feedSource, { queueAIProcessor = null } = {}) {
  const cfg = feedSource.gmailConfig || {};
  if (!cfg.email || !cfg.encryptedAppPassword) {
    throw new Error('Gmail email and App Password are required.');
  }

  const appPassword = decrypt(cfg.encryptedAppPassword);
  if (!appPassword) {
    throw new Error('Could not decrypt Gmail App Password.');
  }

  const client = new ImapFlow({
    host: cfg.imapHost || 'imap.gmail.com',
    port: cfg.imapPort || 993,
    secure: true,
    auth: {
      user: cfg.email,
      pass: appPassword,
    },
    logger: false,
  });

  const destId = await resolveDefaultDestination(feedSource);
  let scannedItems = 0;
  let collected = 0;
  let duplicates = 0;
  let skipped = 0;

  await client.connect();
  const lock = await client.getMailboxLock(cfg.mailbox || 'INBOX');
  try {
    // Search recent messages (last 3 days)
    const sinceDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const searchQuery = { since: sinceDate };
    if (cfg.fromFilter) searchQuery.from = cfg.fromFilter;

    const uids = await client.search(searchQuery, { uid: true });
    const recentUids = uids.slice(-(cfg.maxEmailsPerScan || 10)).reverse();

    for (const uid of recentUids) {
      const fetched = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
      if (!fetched?.source) continue;

      const parsed = await simpleParser(fetched.source);
      scannedItems += 1;

      const subject = parsed.subject || '(No Subject)';
      const fromText = parsed.from?.text || '';
      const plainBody = parsed.text || stripHtml(parsed.html || '');

      // Optional subject keyword filter
      const subjKeywords = (cfg.subjectKeywords || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
      if (
        subjKeywords.length > 0 &&
        !subjKeywords.some(
          (kw) =>
            subject.toLowerCase().includes(kw) ||
            plainBody.toLowerCase().includes(kw) ||
            fromText.toLowerCase().includes(kw)
        )
      ) {
        skipped += 1;
        continue;
      }

      const combinedText = [
        `Subject: ${subject}`,
        fromText ? `From: ${fromText}` : '',
        plainBody.slice(0, 6000),
      ]
        .filter(Boolean)
        .join('\n\n');

      if (feedSource.keywordFilters) {
        const check = matchesKeywordFilters(combinedText, feedSource.keywordFilters);
        if (!check.allowed) {
          skipped += 1;
          continue;
        }
      }

      // Extract attached PDFs / notice images
      const mediaFiles = [];
      for (const att of parsed.attachments || []) {
        const mime = (att.contentType || '').toLowerCase();
        if (
          (mime === 'application/pdf' || mime.startsWith('image/')) &&
          att.content &&
          att.content.length <= 12 * 1024 * 1024
        ) {
          mediaFiles.push({
            buffer: att.content,
            mimeType: mime,
            originalFilename: att.filename || 'email-notice',
          });
        }
      }

      const sourceMessageId = `gmail_${sha256(`${feedSource._id}:${parsed.messageId || uid}`).slice(0, 24)}`;

      const ing = await ingestDetectedMessage({
        sourceChannel: {
          _id: null,
          name: feedSource.name,
          category: feedSource.category,
          defaultDestinationChannel: destId,
          channelUrl: '',
          attributionLabel: `${feedSource.name} (Gmail)`,
        },
        sourceChannelName: `${feedSource.name} [Gmail]`,
        sourceChannelExternalId: `feed:${feedSource._id}`,
        sourceChannelUrl: '',
        sourceMessageId,
        originalTimestamp: parsed.date || new Date(),
        originalText: combinedText,
        mediaFiles,
        queueAIProcessor,
      });

      if (ing.skipped) skipped += 1;
      else if (ing.isDuplicate) duplicates += 1;
      else collected += 1;
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }

  return { scannedItems, collected, duplicates, skipped };
}

/**
 * 4. BROWSER URL / PDF CLIPPER (Paste any URL from Google/Chrome -> auto-extract page or PDF -> Gemini AI)
 */
async function clipFromBrowserUrl({
  url,
  title = '',
  notes = '',
  category = 'BTEUP',
  destinationChannelId = null,
  sourceName = 'Google / Browser Clipper',
  user = null,
  req = null,
}) {
  const cleanUrl = unwrapGoogleAlertUrl(url);
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Please enter a valid http/https URL.');
  }

  const mediaFiles = [];
  let pageTitle = title.trim();
  let extractedText = '';

  const res = await fetchWithTimeout(cleanUrl, {}, 20000);
  if (!res.ok) {
    throw new Error(`Could not fetch URL (HTTP ${res.status})`);
  }

  const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType === 'application/pdf' || contentType.startsWith('image/')) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 14 * 1024 * 1024) {
      throw new Error('Linked file is larger than 14MB limit.');
    }
    const baseName = decodeURIComponent(new URL(cleanUrl).pathname.split('/').pop() || 'notice.pdf');
    mediaFiles.push({
      buffer: buf,
      mimeType: contentType,
      originalFilename: baseName,
    });
    if (!pageTitle) pageTitle = baseName;
  } else {
    const html = await res.text();
    const $ = cheerio.load(html);
    if (!pageTitle) {
      pageTitle = $('title').first().text().trim() || $('h1').first().text().trim() || cleanUrl;
    }
    $('script, style, nav, footer, header, noscript, iframe').remove();
    extractedText = $('main, article, .content, #content, body')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 6000);
  }

  const destId =
    destinationChannelId ||
    (await DestinationChannel.findOne({ category }).select('_id').lean())?._id ||
    (await DestinationChannel.findOne().select('_id').lean())?._id ||
    null;

  const combinedText = [
    pageTitle ? `Title: ${pageTitle}` : '',
    notes ? `Admin Notes: ${notes}` : '',
    extractedText,
    `Official URL: ${cleanUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const result = await ingestDetectedMessage({
    sourceChannel: {
      _id: null,
      name: sourceName,
      category,
      defaultDestinationChannel: destId,
      channelUrl: cleanUrl,
      attributionLabel: sourceName,
    },
    sourceChannelName: `${sourceName} [Web/PDF]`,
    sourceChannelExternalId: 'browser-clipper',
    sourceChannelUrl: cleanUrl,
    sourceMessageId: `clip_${Date.now()}_${uuidv4().slice(0, 8)}`,
    originalTimestamp: new Date(),
    originalText: combinedText,
    mediaFiles,
    queueAIProcessor: null, // Process synchronously with Gemini so admin sees caption right away!
  });

  await recordActivity({
    actor: user,
    action: 'feed.browser_url_clipped',
    resourceType: 'Message',
    resourceId: result.message?._id || '',
    details: { url: cleanUrl, isDuplicate: Boolean(result.isDuplicate) },
    req,
  });

  return result;
}

/**
 * Runs a single FeedSource by ID and persists scan stats & lastError.
 */
async function scanFeedSourceById(feedSourceId, { queueAIProcessor = null, actor = null, req = null } = {}) {
  const source = await FeedSource.findById(feedSourceId).select('+gmailConfig.encryptedAppPassword');
  if (!source) {
    const err = new Error('Feed source not found');
    err.statusCode = 404;
    throw err;
  }

  try {
    let summary;
    if (source.type === 'google_alert_rss') {
      summary = await scanGoogleAlertRss(source, { queueAIProcessor });
    } else if (source.type === 'official_website') {
      summary = await scanOfficialWebsite(source, { queueAIProcessor });
    } else if (source.type === 'gmail_imap') {
      summary = await scanGmailInbox(source, { queueAIProcessor });
    } else {
      throw new Error(`Unsupported feed source type: ${source.type}`);
    }

    await FeedSource.findByIdAndUpdate(source._id, {
      $set: {
        lastScannedAt: new Date(),
        lastError: '',
        ...(summary.collected > 0 ? { lastCollectedAt: new Date() } : {}),
      },
      $inc: { totalCollectedCount: summary.collected || 0 },
    });

    await recordActivity({
      actor,
      action: 'feed_source.scanned',
      resourceType: 'FeedSource',
      resourceId: source._id,
      details: { name: source.name, type: source.type, ...summary },
      req,
    });

    return { source: source.toSafeJSON(), summary };
  } catch (err) {
    logger.error({ err: err.message, sourceId: source._id, name: source.name }, 'Feed source scan failed');
    await FeedSource.findByIdAndUpdate(source._id, {
      $set: {
        lastScannedAt: new Date(),
        lastError: err.message || 'Scan failed',
      },
    });
    throw err;
  }
}

/**
 * Scans all enabled Google Alerts RSS, Official Websites, and Gmail IMAP sources.
 */
async function scanAllFeedSources({ queueAIProcessor = null, actor = null, req = null } = {}) {
  const sources = await FeedSource.find({ enabled: true }).select('_id name type');
  const results = [];
  let totalCollected = 0;
  let totalDuplicates = 0;

  for (const s of sources) {
    try {
      const res = await scanFeedSourceById(s._id, { queueAIProcessor, actor, req });
      totalCollected += res.summary.collected || 0;
      totalDuplicates += res.summary.duplicates || 0;
      results.push({ id: s._id, name: s.name, type: s.type, ok: true, summary: res.summary });
    } catch (err) {
      results.push({ id: s._id, name: s.name, type: s.type, ok: false, error: err.message });
    }
  }

  return {
    scannedSources: sources.length,
    totalCollected,
    totalDuplicates,
    results,
  };
}

module.exports = {
  scanGoogleAlertRss,
  scanOfficialWebsite,
  scanGmailInbox,
  clipFromBrowserUrl,
  scanFeedSourceById,
  scanAllFeedSources,
  unwrapGoogleAlertUrl,
};
