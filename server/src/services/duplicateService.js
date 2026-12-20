const Message = require('../models/Message');
const SystemSettings = require('../models/SystemSettings');
const { sha256, normalizeTextForHash } = require('./cryptoService');
const { hammingDistance } = require('../utils/perceptualHash');
const { extractOfficialNoticeNumbers } = require('../utils/promptSanitizer');

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'a', 'an', 'by', 'at', 'with',
  'from', 'this', 'that', 'be', 'as', 'ke', 'ki', 'ka', 'ko', 'se', 'me', 'mein', 'hai', 'hain',
  'aur', 'par', 'study', 'group', 'hub', 'update', 'notice',
]);

function tokenize(text = '') {
  const normalized = normalizeTextForHash(text)
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
    .trim();
  if (!normalized) return [];
  return normalized
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function buildBigrams(tokens) {
  const bigrams = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

/**
 * Hybrid token + bigram Jaccard/Dice similarity in [0, 1].
 */
function calculateTextSimilarity(textA = '', textB = '') {
  const tokensA = tokenize(textA);
  const tokensB = tokenize(textB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const setA = new Set([...tokensA, ...buildBigrams(tokensA)]);
  const setB = new Set([...tokensB, ...buildBigrams(tokensB)]);

  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return 0;
  return Number((intersection / union).toFixed(4));
}

/**
 * Checks a candidate incoming message against existing database records using:
 *   1. Exact sourceMessageId + sourceChannelExternalId
 *   2. SHA-256 normalized text hash (same channel or cross-channel)
 *   3. Official notice/circular reference number matching
 *   4. Perceptual image hash (dHash) Hamming distance <= threshold
 *   5. Similar caption / text detection across recent messages (cross-channel aware)
 */
async function detectDuplicate({
  excludeMessageId = null,
  sourceChannelExternalId = '',
  sourceMessageId = '',
  text = '',
  caption = '',
  perceptualHashes = [],
  noticeNumbers = null,
}) {
  const settings = await SystemSettings.findOne({ singletonKey: 'default' }).lean();
  const maxHashDistance = settings?.duplicatePerceptualHashMaxDistance ?? 8;
  const similarityThreshold = settings?.duplicateCaptionSimilarityThreshold ?? 0.78;

  const combinedText = [text, caption].filter(Boolean).join('\n').trim();
  const normalized = normalizeTextForHash(combinedText);
  const textHash = normalized.length >= 12 ? sha256(normalized) : '';
  const extractedNotices =
    Array.isArray(noticeNumbers) && noticeNumbers.length > 0
      ? noticeNumbers
      : extractOfficialNoticeNumbers(combinedText);

  const baseExclude = excludeMessageId ? { _id: { $ne: excludeMessageId } } : {};

  // 1. Source message ID match
  if (sourceMessageId) {
    const query = {
      ...baseExclude,
      sourceMessageId,
      ...(sourceChannelExternalId ? { sourceChannelExternalId } : {}),
    };
    const bySourceId = await Message.findOne(query).lean();
    if (bySourceId) {
      return {
        isDuplicate: true,
        matchType: 'source_message_id',
        matchedMessageId: bySourceId._id,
        similarityScore: 1,
        textHash,
        noticeNumbers: extractedNotices,
        reason: `Exact source message ID (${sourceMessageId}) already ingested.`,
      };
    }
  }

  // 2. SHA-256 normalized text hash match (same or cross-channel)
  if (textHash) {
    const byHash = await Message.findOne({
      ...baseExclude,
      textHash,
      status: { $ne: 'Rejected' },
    }).lean();
    if (byHash) {
      const isCrossChannel =
        sourceChannelExternalId &&
        byHash.sourceChannelExternalId &&
        byHash.sourceChannelExternalId !== sourceChannelExternalId;
      return {
        isDuplicate: true,
        matchType: isCrossChannel ? 'cross_channel' : 'text_sha256',
        matchedMessageId: byHash._id,
        similarityScore: 1,
        textHash,
        noticeNumbers: extractedNotices,
        reason: isCrossChannel
          ? `Identical notice content already detected from another source channel (${byHash.sourceChannelName}).`
          : 'Exact SHA-256 normalized text match with an existing notice.',
      };
    }
  }

  // 3. Official notice/circular reference number match
  if (extractedNotices.length > 0) {
    const byNoticeNumber = await Message.findOne({
      ...baseExclude,
      noticeNumbers: { $in: extractedNotices },
      status: { $ne: 'Rejected' },
    }).lean();
    if (byNoticeNumber) {
      const overlap = extractedNotices.filter((n) =>
        (byNoticeNumber.noticeNumbers || []).includes(n)
      );
      return {
        isDuplicate: true,
        matchType: 'notice_number',
        matchedMessageId: byNoticeNumber._id,
        similarityScore: 0.98,
        textHash,
        noticeNumbers: extractedNotices,
        reason: `Official notice number match (${overlap.join(', ')}) with existing message from ${byNoticeNumber.sourceChannelName}.`,
      };
    }
  }

  // Look back across the last 30 days for image perceptual hash & caption similarity
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const recentMessages = await Message.find({
    ...baseExclude,
    createdAt: { $gte: thirtyDaysAgo },
    status: { $ne: 'Rejected' },
  })
    .select(
      '_id sourceChannelExternalId sourceChannelName originalText originalCaption finalCaption attachments.perceptualHash'
    )
    .sort({ createdAt: -1 })
    .limit(250)
    .lean();

  // 4. Image perceptual hash (dHash) matching
  const validHashes = perceptualHashes.filter(Boolean);
  if (validHashes.length > 0) {
    for (const candidate of recentMessages) {
      const existingHashes = (candidate.attachments || [])
        .map((a) => a.perceptualHash)
        .filter(Boolean);
      for (const h1 of validHashes) {
        for (const h2 of existingHashes) {
          const dist = hammingDistance(h1, h2);
          if (dist <= maxHashDistance) {
            const score = Number((1 - dist / 64).toFixed(4));
            const isCrossChannel =
              sourceChannelExternalId &&
              candidate.sourceChannelExternalId &&
              candidate.sourceChannelExternalId !== sourceChannelExternalId;
            return {
              isDuplicate: true,
              matchType: isCrossChannel ? 'cross_channel' : 'image_phash',
              matchedMessageId: candidate._id,
              similarityScore: score,
              textHash,
              noticeNumbers: extractedNotices,
              reason: `Perceptually identical notice image (dHash Hamming distance=${dist}/${maxHashDistance}) already seen in ${candidate.sourceChannelName}.`,
            };
          }
        }
      }
    }
  }

  // 5. Caption / text semantic token similarity (cross-channel aware)
  if (normalized.length >= 25) {
    let bestMatch = null;
    let bestScore = 0;
    for (const candidate of recentMessages) {
      const candidateBody = [
        candidate.originalText,
        candidate.originalCaption,
        candidate.finalCaption,
      ]
        .filter(Boolean)
        .join('\n');
      const score = calculateTextSimilarity(combinedText, candidateBody);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = candidate;
      }
    }

    if (bestMatch && bestScore >= similarityThreshold) {
      const isCrossChannel =
        sourceChannelExternalId &&
        bestMatch.sourceChannelExternalId &&
        bestMatch.sourceChannelExternalId !== sourceChannelExternalId;
      return {
        isDuplicate: true,
        matchType: isCrossChannel ? 'cross_channel' : 'caption_similarity',
        matchedMessageId: bestMatch._id,
        similarityScore: bestScore,
        textHash,
        noticeNumbers: extractedNotices,
        reason: `High text/caption similarity (${Math.round(bestScore * 100)}%) with existing notice from ${bestMatch.sourceChannelName}.`,
      };
    }
  }

  return {
    isDuplicate: false,
    matchType: 'none',
    matchedMessageId: null,
    similarityScore: 0,
    textHash,
    noticeNumbers: extractedNotices,
    reason: '',
  };
}

module.exports = {
  detectDuplicate,
  calculateTextSimilarity,
};
