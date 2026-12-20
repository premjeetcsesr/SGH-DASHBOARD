const { GoogleGenAI, Type } = require('@google/genai');
const pdfParse = require('pdf-parse');
const sharp = require('sharp');
const env = require('../config/env');
const AISettings = require('../models/AISettings');
const DestinationChannel = require('../models/DestinationChannel');
const { CATEGORIES } = require('../models/SourceChannel');
const { decrypt } = require('./cryptoService');
const { readStoredMediaBuffer } = require('../config/cloudinary');
const {
  detectPromptInjection,
  wrapUntrustedContent,
  extractUrls,
} = require('../utils/promptSanitizer');
const logger = require('../utils/logger');

const BTEUP_CHANNEL_URL = 'https://whatsapp.com/channel/0029VaeJ0RR9cDDh5Tef6H3a';
const AKTU_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb8Q7MR9mrGkkZi0Vl07';

const EDUCATIONAL_BOARDS = ['BTEUP', 'AKTU', 'BOTH', 'OTHER', 'UNKNOWN'];
const TARGET_AUDIENCES = [
  'Diploma Students',
  'B.Tech Students',
  'Engineering Students',
  'All Students',
  'Freshers',
  'Graduates',
  'Unknown',
];
const SUGGESTED_DESTINATIONS = ['BTEUP', 'AKTU', 'BOTH', 'MANUAL_REVIEW', 'NONE'];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const VERIFICATION_STATUSES = [
  'VERIFIED',
  'UNVERIFIED',
  'PARTIALLY_VERIFIED',
  'SUSPICIOUS',
];

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    category: { type: Type.STRING, enum: CATEGORIES },
    educationalBoard: { type: Type.STRING, enum: EDUCATIONAL_BOARDS },
    targetAudience: { type: Type.STRING, enum: TARGET_AUDIENCES },
    language: { type: Type.STRING },
    generatedCaption: { type: Type.STRING },
    destinationCaptions: {
      type: Type.OBJECT,
      properties: {
        BTEUP: { type: Type.STRING, nullable: true },
        AKTU: { type: Type.STRING, nullable: true },
      },
      required: ['BTEUP', 'AKTU'],
    },
    sourceOrganization: { type: Type.STRING, nullable: true },
    noticeNumber: { type: Type.STRING, nullable: true },
    importantDates: { type: Type.ARRAY, items: { type: Type.STRING } },
    applicationDeadline: { type: Type.STRING, nullable: true },
    applicationFee: { type: Type.STRING, nullable: true },
    eligibility: { type: Type.ARRAY, items: { type: Type.STRING } },
    eligibleBranches: { type: Type.ARRAY, items: { type: Type.STRING } },
    sourceLinks: { type: Type.ARRAY, items: { type: Type.STRING } },
    suggestedDestination: { type: Type.STRING, enum: SUGGESTED_DESTINATIONS },
    priority: { type: Type.STRING, enum: PRIORITIES },
    isExpired: { type: Type.BOOLEAN, nullable: true },
    isRelevant: { type: Type.BOOLEAN },
    verificationStatus: { type: Type.STRING, enum: VERIFICATION_STATUSES },
    requiresReview: { type: Type.BOOLEAN },
    adminApprovalRequired: { type: Type.BOOLEAN },
    approvalStatus: { type: Type.STRING },
    warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'title',
    'category',
    'educationalBoard',
    'targetAudience',
    'language',
    'generatedCaption',
    'destinationCaptions',
    'sourceOrganization',
    'noticeNumber',
    'importantDates',
    'applicationDeadline',
    'applicationFee',
    'eligibility',
    'eligibleBranches',
    'sourceLinks',
    'suggestedDestination',
    'priority',
    'isExpired',
    'isRelevant',
    'verificationStatus',
    'requiresReview',
    'adminApprovalRequired',
    'approvalStatus',
    'warnings',
  ],
};

function getCurrentAsiaKolkataContext() {
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
  const fullStr = now.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'short',
  });
  return { dateStr, fullStr };
}

async function optimizeImageForGemini(buffer, mimeType = 'image/jpeg') {
  if (!buffer || !Buffer.isBuffer(buffer)) return { buffer, mimeType };
  if (buffer.length <= 350 * 1024) {
    return { buffer, mimeType };
  }
  try {
    const optimized = await sharp(buffer)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    return { buffer: optimized, mimeType: 'image/jpeg' };
  } catch {
    return { buffer, mimeType };
  }
}

function withTimeout(promise, ms, label = 'Gemini API request') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
      err.status = 504;
      err.code = 'GEMINI_TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function callGeminiWithFallback({
  ai,
  userPrompt,
  multimodalParts,
  requestConfig,
  preferredModel,
}) {
  const fallbackChain = [
    ...new Set(
      [
        'gemini-3.5-flash-lite',
        preferredModel,
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.8-flash',
      ].filter(Boolean)
    ),
  ];

  let activeModel = fallbackChain[0];
  let lastError = null;

  for (const candidateModel of fallbackChain) {
    try {
      activeModel = candidateModel;
      const response = await withTimeout(
        ai.models.generateContent({
          model: candidateModel,
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }, ...multimodalParts],
            },
          ],
          config: requestConfig,
        }),
        22000,
        `Gemini (${candidateModel})`
      );

      const rawText = String(response?.text || '').trim();
      if (!rawText) throw new Error('Gemini returned an empty response');

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned);
      return { parsed, activeModel };
    } catch (err) {
      lastError = err;
      const errMsg = String(err?.message || '');
      const isRetryable =
        err?.status === 404 ||
        err?.status === 503 ||
        err?.status === 504 ||
        err?.status === 429 ||
        err?.code === 'GEMINI_TIMEOUT' ||
        err instanceof SyntaxError ||
        /NOT_FOUND|UNAVAILABLE|high demand|no longer available|404|503|timed out|Unterminated|Unexpected end|JSON/i.test(
          errMsg
        );

      if (!isRetryable) {
        throw err;
      }
      logger.warn(
        { candidateModel, err: errMsg.slice(0, 180) },
        'Gemini model busy/slow/truncated; switching to next fallback model'
      );
    }
  }

  throw lastError || new Error('All Gemini models failed or timed out');
}

async function callOpenAIWithFallback({
  apiKey,
  systemPrompt,
  userPrompt,
  imageParts = [],
  preferredModel = 'gpt-4o-mini',
  temperature = 0.2,
  maxOutputTokens = 2500,
}) {
  const baseUrl = String(env.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;

  const userContent = [{ type: 'text', text: userPrompt }];
  for (const img of imageParts) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
        detail: 'high',
      },
    });
  }

  const jsonReminder =
    '\n\nCRITICAL: Return ONLY a valid JSON object matching the exact schema in section 9 (with keys: title, category, educationalBoard, targetAudience, language, generatedCaption, destinationCaptions { BTEUP, AKTU }, sourceOrganization, noticeNumber, importantDates, applicationDeadline, applicationFee, eligibility, eligibleBranches, sourceLinks, suggestedDestination, priority, isExpired, isRelevant, verificationStatus, requiresReview, adminApprovalRequired, approvalStatus, warnings). No markdown fences or extra text.';

  const modelChain = [
    ...new Set([preferredModel, 'gpt-4o-mini', 'gpt-4o'].filter(Boolean)),
  ];

  let lastError = null;
  for (const candidateModel of modelChain) {
    try {
      const res = await withTimeout(
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: candidateModel,
            temperature,
            max_tokens: Math.min(maxOutputTokens || 2500, 4096),
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: `${systemPrompt}${jsonReminder}` },
              { role: 'user', content: userContent },
            ],
          }),
        }),
        30000,
        `OpenAI (${candidateModel})`
      );

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json?.error?.message || `OpenAI HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }

      const rawText = String(json?.choices?.[0]?.message?.content || '').trim();
      if (!rawText) throw new Error('OpenAI returned an empty response');

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned);
      return { parsed, activeModel: `openai:${candidateModel}` };
    } catch (err) {
      lastError = err;
      if (err?.status === 401) throw err;
      const msg = String(err?.message || '');
      const retryable =
        err?.status === 404 ||
        err?.status === 429 ||
        err?.status === 503 ||
        err?.status === 504 ||
        err?.code === 'GEMINI_TIMEOUT' ||
        err instanceof SyntaxError ||
        /model|rate|overloaded|timed out|JSON/i.test(msg);
      if (!retryable) throw err;
      logger.warn({ candidateModel, err: msg.slice(0, 180) }, 'OpenAI model fallback triggered');
    }
  }

  throw lastError || new Error('OpenAI ChatGPT caption generation failed');
}

async function resolveGeminiConfig(destinationChannelId = null) {
  const settings = await AISettings.findOne({ singletonKey: 'default' })
    .select('+encryptedGeminiApiKey +encryptedOpenaiApiKey')
    .lean();

  let apiKey = env.geminiApiKey;
  if (settings?.encryptedGeminiApiKey) {
    try {
      const decrypted = decrypt(settings.encryptedGeminiApiKey);
      if (decrypted) apiKey = decrypted;
    } catch (err) {
      logger.error({ err }, 'Failed to decrypt stored Gemini API key; falling back to env');
    }
  }

  let openaiApiKey = env.openaiApiKey;
  if (settings?.encryptedOpenaiApiKey) {
    try {
      const decrypted = decrypt(settings.encryptedOpenaiApiKey);
      if (decrypted) openaiApiKey = decrypted;
    } catch (err) {
      logger.error({ err }, 'Failed to decrypt stored OpenAI API key; falling back to env');
    }
  }

  let systemPrompt = settings?.defaultSystemPrompt || AISettings.DEFAULT_SYSTEM_PROMPT;
  let preferredLanguage = settings?.defaultLanguage || 'Hinglish';

  if (destinationChannelId) {
    const dest = await DestinationChannel.findById(destinationChannelId).lean();
    if (dest?.customPrompt) {
      systemPrompt = `${systemPrompt}\n\nChannel-Specific Instructions (${dest.name}):\n${dest.customPrompt}`;
    }
    if (dest?.preferredLanguage) {
      preferredLanguage = dest.preferredLanguage;
    }
    const override = (settings?.channelPrompts || []).find(
      (cp) => cp.isActive && String(cp.destinationChannel) === String(destinationChannelId)
    );
    if (override?.customPrompt) {
      systemPrompt = `${systemPrompt}\n\nChannel Prompt Override:\n${override.customPrompt}`;
      if (override.language) preferredLanguage = override.language;
    }
  }

  return {
    provider: settings?.provider || 'auto',
    openaiApiKey,
    openaiModel: settings?.openaiModel || env.openaiModel || 'gpt-4o-mini',
    apiKey,
    model: settings?.model || env.geminiModel || 'gemini-3.5-flash-lite',
    temperature: settings?.temperature ?? 0.2,
    maxOutputTokens: Math.max(settings?.maxOutputTokens ?? 4096, 4096),
    systemPrompt,
    preferredLanguage,
  };
}

async function runConfiguredAIProvider({
  config,
  providerOverride = null,
  modelOverride = null,
  userPrompt,
  multimodalParts = [],
  openaiImageParts = [],
}) {
  const chosenProvider = providerOverride || config.provider || 'auto';

  const shouldTryOpenAI =
    chosenProvider === 'openai' ||
    (chosenProvider === 'auto' && Boolean(config.openaiApiKey));

  if (shouldTryOpenAI) {
    if (!config.openaiApiKey) {
      const err = new Error(
        'ChatGPT (OpenAI) API key is not configured. Paste your sk-... key right on the AI Create Caption page or switch to Google Gemini.'
      );
      err.statusCode = 400;
      err.code = 'OPENAI_NOT_CONFIGURED';
      throw err;
    }
    try {
      return await callOpenAIWithFallback({
        apiKey: config.openaiApiKey,
        systemPrompt: config.systemPrompt,
        userPrompt,
        imageParts: openaiImageParts,
        preferredModel: modelOverride || config.openaiModel || 'gpt-4o-mini',
        temperature: config.temperature,
        maxOutputTokens: config.maxOutputTokens,
      });
    } catch (openaiErr) {
      // In 'auto' mode, if OpenAI has no credits/invalid key and Gemini is configured, fall back cleanly to Gemini!
      if (chosenProvider === 'auto' && config.apiKey) {
        logger.warn(
          { err: openaiErr.message },
          'OpenAI failed in auto mode; falling back to Google Gemini'
        );
      } else {
        throw openaiErr;
      }
    }
  }

  if (!config.apiKey) {
    const err = new Error(
      'No AI API key configured. Please enter your ChatGPT (OpenAI) API key or Gemini API key.'
    );
    err.statusCode = 503;
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }

  const ai = new GoogleGenAI({ apiKey: config.apiKey });
  const requestConfig = {
    systemInstruction: config.systemPrompt,
    temperature: config.temperature,
    maxOutputTokens: Math.max(config.maxOutputTokens || 4096, 4096),
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
  };

  return callGeminiWithFallback({
    ai,
    userPrompt,
    multimodalParts,
    requestConfig,
    preferredModel: modelOverride || config.model,
  });
}

/**
 * Ensures the destination channel link & Study Group Hub sign-off appear cleanly
 * (matching Section 6 format) without duplicating them if Gemini already included them.
 */
function appendChannelBrandingAndLink(caption = '', destination = null) {
  let out = String(caption || '').trim();
  if (!out || !destination) return out;

  const channelUrl = String(destination.channelUrl || '').trim();
  const hasChannelLink = channelUrl && out.includes(channelUrl);
  const hasSghFooter = /study\s*group\s*hub/i.test(out);

  const additions = [];
  if (channelUrl && !hasChannelLink) {
    additions.push(`📲 *ऐसी ही Latest Updates के लिए Join करें:*\n${channelUrl}`);
  }
  if (!hasSghFooter) {
    additions.push(
      String(destination.brandingFooter || '📚 *Study Group Hub*').trim()
    );
  }

  if (additions.length > 0) {
    out = `${out}\n\n${additions.join('\n\n')}`;
  }
  return out;
}

function validateAndNormalizeAIOutput(
  parsed,
  destinations = [],
  fallbackLinks = [],
  injectionInfo = { detected: false, matches: [] },
  explicitDestinationId = null
) {
  const category = CATEGORIES.includes(parsed?.category)
    ? parsed.category
    : 'General Update';

  const educationalBoard = EDUCATIONAL_BOARDS.includes(parsed?.educationalBoard)
    ? parsed.educationalBoard
    : 'UNKNOWN';

  const targetAudience = TARGET_AUDIENCES.includes(parsed?.targetAudience)
    ? parsed.targetAudience
    : 'Unknown';

  const priority = PRIORITIES.includes(parsed?.priority)
    ? parsed.priority
    : 'NORMAL';

  const verificationStatus = VERIFICATION_STATUSES.includes(parsed?.verificationStatus)
    ? parsed.verificationStatus
    : 'UNVERIFIED';

  const isRelevant =
    parsed?.isRelevant !== undefined ? Boolean(parsed.isRelevant) : category !== 'Irrelevant';

  let suggestedDestination = SUGGESTED_DESTINATIONS.includes(parsed?.suggestedDestination)
    ? parsed.suggestedDestination
    : 'MANUAL_REVIEW';

  if (!isRelevant || category === 'Irrelevant') {
    suggestedDestination = 'NONE';
  }

  const warnings = Array.isArray(parsed?.warnings)
    ? parsed.warnings.map((w) => String(w)).filter(Boolean)
    : [];

  let requiresReview = parsed?.requiresReview !== undefined ? Boolean(parsed.requiresReview) : true;

  if (injectionInfo.detected) {
    requiresReview = true;
    warnings.unshift(
      `Potential prompt-injection pattern detected in untrusted source content (${injectionInfo.matches.slice(0, 3).join(', ')}). Verify carefully before approval.`
    );
  }

  if (parsed?.isExpired === true) {
    requiresReview = true;
    if (!warnings.some((w) => /expired/i.test(w))) {
      warnings.push('Deadline appears expired based on Asia/Kolkata current date. Verify before publishing.');
    }
  }

  // Resolve DestinationChannel ObjectIds for BTEUP & AKTU
  const bteupDest =
    destinations.find((d) => d.category === 'BTEUP' || /bteup/i.test(d.name)) || null;
  const aktuDest =
    destinations.find((d) => d.category === 'AKTU' || /aktu/i.test(d.name)) || null;

  let matchedDestination = explicitDestinationId
    ? destinations.find((d) => String(d._id) === String(explicitDestinationId)) || null
    : null;

  if (!matchedDestination) {
    if (suggestedDestination === 'BTEUP') matchedDestination = bteupDest;
    else if (suggestedDestination === 'AKTU') matchedDestination = aktuDest;
    else if (suggestedDestination === 'BOTH') matchedDestination = bteupDest || aktuDest;
    else if (suggestedDestination === 'MANUAL_REVIEW') {
      matchedDestination =
        destinations.find((d) => d.category.toLowerCase() === category.toLowerCase()) || null;
    }
  }

  const mergedLinks = [
    ...new Set([
      ...(Array.isArray(parsed?.sourceLinks) ? parsed.sourceLinks.map(String) : []),
      ...fallbackLinks,
    ]),
  ].filter(Boolean);

  // Build destination-specific captions when BOTH or single destination is selected
  let rawBteupCap = parsed?.destinationCaptions?.BTEUP
    ? String(parsed.destinationCaptions.BTEUP).trim()
    : null;
  let rawAktuCap = parsed?.destinationCaptions?.AKTU
    ? String(parsed.destinationCaptions.AKTU).trim()
    : null;

  let mainCaption = !isRelevant ? '' : String(parsed?.generatedCaption || '').trim();

  if (isRelevant) {
    if (rawBteupCap && bteupDest) {
      rawBteupCap = appendChannelBrandingAndLink(rawBteupCap, bteupDest);
    }
    if (rawAktuCap && aktuDest) {
      rawAktuCap = appendChannelBrandingAndLink(rawAktuCap, aktuDest);
    }
    if (!mainCaption) {
      mainCaption = rawBteupCap || rawAktuCap || '';
    }
    if (mainCaption && matchedDestination && suggestedDestination !== 'NONE') {
      mainCaption = appendChannelBrandingAndLink(mainCaption, matchedDestination);
    }
  } else {
    rawBteupCap = null;
    rawAktuCap = null;
  }

  const importantDates = Array.isArray(parsed?.importantDates)
    ? parsed.importantDates.map(String).filter(Boolean)
    : [];
  const applicationDeadline = parsed?.applicationDeadline
    ? String(parsed.applicationDeadline).trim()
    : null;

  return {
    title: String(parsed?.title || 'Educational Notice Update').trim().slice(0, 200),
    category,
    educationalBoard,
    targetAudience,
    language: String(parsed?.language || 'Hinglish').trim(),
    generatedCaption: mainCaption,
    destinationCaptions: {
      BTEUP: rawBteupCap,
      AKTU: rawAktuCap,
    },
    sourceOrganization: parsed?.sourceOrganization ? String(parsed.sourceOrganization).trim() : null,
    noticeNumber: parsed?.noticeNumber ? String(parsed.noticeNumber).trim() : null,
    importantDates,
    deadlines: applicationDeadline ? [applicationDeadline] : [],
    applicationDeadline,
    applicationFee: parsed?.applicationFee ? String(parsed.applicationFee).trim() : null,
    eligibility: Array.isArray(parsed?.eligibility)
      ? parsed.eligibility.map(String).filter(Boolean)
      : [],
    eligibleBranches: Array.isArray(parsed?.eligibleBranches)
      ? parsed.eligibleBranches.map(String).filter(Boolean)
      : [],
    sourceLinks: mergedLinks,
    suggestedDestination,
    matchedDestinationId: matchedDestination?._id || null,
    matchedDestinationUrl: matchedDestination?.channelUrl || '',
    priority,
    isExpired: typeof parsed?.isExpired === 'boolean' ? parsed.isExpired : null,
    isRelevant,
    verificationStatus,
    requiresReview,
    adminApprovalRequired: true, // Hard-enforced invariant
    approvalStatus: 'PENDING_APPROVAL', // Hard-enforced invariant
    warnings,
    promptInjectionDetected: injectionInfo.detected,
  };
}

function buildContextHeader({ language, destinations, explicitDest, extraInstructions }) {
  const { dateStr, fullStr } = getCurrentAsiaKolkataContext();
  const destLines = destinations
    .map((d) => `- ${d.name} (${d.category}): ${d.channelUrl}`)
    .join('\n');

  return [
    `Current Backend Date & Time (Asia/Kolkata): ${fullStr} (ISO Date: ${dateStr})`,
    `Preferred Output Language: ${language}`,
    explicitDest
      ? `Admin Selected Destination Channel: ${explicitDest.name} (${explicitDest.channelUrl})`
      : `Configured Study Group Hub Channels:\n${destLines || `- BTEUP / Diploma: ${BTEUP_CHANNEL_URL}\n- AKTU / B.Tech: ${AKTU_CHANNEL_URL}`}`,
    'Branch & Degree Tagging Rule: If B.Tech / B.E. is eligible, clearly write "B.Tech" in Eligibility and headline/details and set targetAudience="B.Tech Students" (or "Engineering Students" if both B.Tech & Diploma). Explicitly list mentioned branches (Civil, Mechanical, CSE, Electrical, ECE, etc.) in eligibleBranches without inventing unmentioned branches.',
    extraInstructions ? `Additional Admin Instructions: ${extraInstructions}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Generates structured student-friendly notice analysis for an existing Message document.
 */
async function analyzeMessageWithGemini(messageDoc, options = {}) {
  const destinations = await DestinationChannel.find({ publishingEnabled: true }).lean();
  const targetDestId = options.destinationChannelId || messageDoc.selectedDestination || null;
  const config = await resolveGeminiConfig(targetDestId);

  const combinedText = [messageDoc.originalText, messageDoc.originalCaption]
    .filter(Boolean)
    .join('\n')
    .trim();

  const multimodalParts = [];
  const openaiImageParts = [];
  let extractedPdfText = '';

  for (const attachment of messageDoc.attachments || []) {
    try {
      const buffer = await readStoredMediaBuffer(attachment);
      if (!buffer) continue;

      if (attachment.mimeType === 'application/pdf' || attachment.type === 'pdf') {
        try {
          const pdfData = await pdfParse(buffer);
          if (pdfData?.text) extractedPdfText += `\n${pdfData.text.trim()}`;
        } catch (pdfErr) {
          logger.warn({ err: pdfErr.message }, 'pdf-parse failed; passing raw PDF bytes to Gemini');
        }
        if (buffer.length <= 10 * 1024 * 1024) {
          multimodalParts.push({
            inlineData: { mimeType: 'application/pdf', data: buffer.toString('base64') },
          });
        }
      } else if (attachment.mimeType?.startsWith('image/') || attachment.type === 'image') {
        if (buffer.length <= 12 * 1024 * 1024) {
          const opt = await optimizeImageForGemini(buffer, attachment.mimeType || 'image/jpeg');
          const b64 = opt.buffer.toString('base64');
          multimodalParts.push({
            inlineData: { mimeType: opt.mimeType, data: b64 },
          });
          openaiImageParts.push({ mimeType: opt.mimeType, base64: b64 });
        }
      }
    } catch (mediaErr) {
      logger.warn(
        { err: mediaErr.message, attachment: attachment.originalFilename },
        'Could not load attachment for AI analysis'
      );
    }
  }

  const injectionInfo = detectPromptInjection(`${combinedText}\n${extractedPdfText}`);
  const extractedLinks = [
    ...new Set([
      ...(messageDoc.extractedLinks || []),
      ...extractUrls(`${combinedText}\n${extractedPdfText}`),
    ]),
  ];

  const explicitDest = options.destinationChannelId
    ? destinations.find((d) => String(d._id) === String(options.destinationChannelId)) || null
    : null;

  const userPrompt = [
    buildContextHeader({
      language: options.language || config.preferredLanguage || 'Hinglish',
      destinations,
      explicitDest,
      extraInstructions: options.extraInstructions || '',
    }),
    wrapUntrustedContent({
      sourceChannelName: messageDoc.sourceChannelName,
      sourceChannelUrl: messageDoc.sourceChannelUrl,
      originalTimestamp: messageDoc.originalTimestamp
        ? new Date(messageDoc.originalTimestamp).toISOString()
        : '',
      text: combinedText,
      pdfText: extractedPdfText,
      extractedLinks,
    }),
  ].join('\n\n');

  const { parsed, activeModel } = await runConfiguredAIProvider({
    config,
    providerOverride: options.provider || null,
    modelOverride: options.modelOverride || null,
    userPrompt,
    multimodalParts,
    openaiImageParts,
  });

  const normalized = validateAndNormalizeAIOutput(
    parsed,
    destinations,
    extractedLinks,
    injectionInfo,
    options.destinationChannelId || null
  );

  return {
    ...normalized,
    modelUsed: activeModel,
    processedAt: new Date(),
  };
}

/**
 * Generates an AI caption directly from external pasted text + uploaded images/PDFs
 * for the AI Create Caption Studio. Supports both ChatGPT (OpenAI) and Google Gemini.
 */
async function generateCaptionFromExternalInput({
  text = '',
  mediaFiles = [],
  destinationChannelId = null,
  language = 'Hinglish',
  extraInstructions = '',
  sourceName = 'AI Caption Studio',
  provider = null,
  modelOverride = null,
}) {
  const destinations = await DestinationChannel.find({ publishingEnabled: true }).lean();
  const config = await resolveGeminiConfig(destinationChannelId);

  const multimodalParts = [];
  const openaiImageParts = [];
  let extractedPdfText = '';

  for (const file of mediaFiles) {
    if (!file?.buffer) continue;
    if (file.mimeType === 'application/pdf') {
      try {
        const pdfData = await pdfParse(file.buffer);
        if (pdfData?.text) extractedPdfText += `\n${pdfData.text.trim()}`;
      } catch (pdfErr) {
        logger.warn({ err: pdfErr.message }, 'pdf-parse failed in studio; passing inline PDF to Gemini');
      }
      if (file.buffer.length <= 10 * 1024 * 1024) {
        multimodalParts.push({
          inlineData: { mimeType: 'application/pdf', data: file.buffer.toString('base64') },
        });
      }
    } else if (file.mimeType?.startsWith('image/') && file.buffer.length <= 12 * 1024 * 1024) {
      const opt = await optimizeImageForGemini(file.buffer, file.mimeType);
      const b64 = opt.buffer.toString('base64');
      multimodalParts.push({
        inlineData: { mimeType: opt.mimeType, data: b64 },
      });
      openaiImageParts.push({ mimeType: opt.mimeType, base64: b64 });
    }
  }

  const combinedText = String(text || '').trim();
  const injectionInfo = detectPromptInjection(`${combinedText}\n${extractedPdfText}`);
  const extractedLinks = extractUrls(`${combinedText}\n${extractedPdfText}`);

  const explicitDest = destinationChannelId
    ? destinations.find((d) => String(d._id) === String(destinationChannelId)) || null
    : null;

  const userPrompt = [
    buildContextHeader({
      language: language || config.preferredLanguage || 'Hinglish',
      destinations,
      explicitDest,
      extraInstructions,
    }),
    wrapUntrustedContent({
      sourceChannelName: sourceName,
      originalTimestamp: new Date().toISOString(),
      text: combinedText,
      pdfText: extractedPdfText,
      extractedLinks,
    }),
  ].join('\n\n');

  const { parsed, activeModel } = await runConfiguredAIProvider({
    config,
    providerOverride: provider,
    modelOverride,
    userPrompt,
    multimodalParts,
    openaiImageParts,
  });

  const normalized = validateAndNormalizeAIOutput(
    parsed,
    destinations,
    extractedLinks,
    injectionInfo,
    destinationChannelId
  );

  return {
    ...normalized,
    modelUsed: activeModel,
    processedAt: new Date(),
  };
}

module.exports = {
  analyzeMessageWithGemini,
  generateCaptionFromExternalInput,
  appendChannelBrandingAndLink,
  validateAndNormalizeAIOutput,
  resolveGeminiConfig,
  RESPONSE_SCHEMA,
};
