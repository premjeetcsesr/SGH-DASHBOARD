const sharp = require('sharp');
const { startTestDB, clearTestDB, stopTestDB } = require('./helpers/testDb');
const { ensureDefaultsSeeded } = require('../src/services/seedService');
const Message = require('../src/models/Message');
const { detectDuplicate, calculateTextSimilarity } = require('../src/services/duplicateService');
const { computePerceptualHash, hammingDistance } = require('../src/utils/perceptualHash');
const { sha256, normalizeTextForHash } = require('../src/services/cryptoService');

describe('Duplicate Detection System (Multi-Signal)', () => {
  beforeAll(async () => {
    await startTestDB();
  });

  afterAll(async () => {
    await stopTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
    await ensureDefaultsSeeded();
  });

  it('detects exact sourceMessageId duplicates', async () => {
    await Message.create({
      sourceChannelName: 'BTEUP Updates',
      sourceChannelExternalId: 'ch_1@newsletter',
      sourceMessageId: 'wa_unique_101',
      originalText: 'BTEUP Diploma exam timetable announced.',
      status: 'Pending Approval',
    });

    const dup = await detectDuplicate({
      sourceChannelExternalId: 'ch_1@newsletter',
      sourceMessageId: 'wa_unique_101',
      text: 'BTEUP Diploma exam timetable announced.',
    });

    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchType).toBe('source_message_id');
  });

  it('detects SHA-256 normalized text duplicates across different channels', async () => {
    const raw = 'AKTU Odd Semester 2026 Examination Form submission starts from 18 December 2026.';
    await Message.create({
      sourceChannelName: 'AKTU Source A',
      sourceChannelExternalId: 'ch_a@newsletter',
      sourceMessageId: 'msg_a_1',
      originalText: raw,
      textHash: sha256(normalizeTextForHash(raw)),
      status: 'Published',
    });

    const dup = await detectDuplicate({
      sourceChannelExternalId: 'ch_b@newsletter',
      sourceMessageId: 'msg_b_9',
      text: '  aktu   odd semester 2026 examination form submission starts from 18 december 2026.  ',
    });

    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchType).toBe('cross_channel');
    expect(dup.similarityScore).toBe(1);
  });

  it('detects official university notice number duplicates even when rewritten', async () => {
    await Message.create({
      sourceChannelName: 'BTEUP Board Feed',
      sourceChannelExternalId: 'ch_1@newsletter',
      sourceMessageId: 'msg_notice_1',
      originalText: 'Official circular BTEUP/2026/4581 regarding practical exam dates.',
      noticeNumbers: ['BTEUP/2026/4581'],
      status: 'Pending Approval',
    });

    const dup = await detectDuplicate({
      sourceChannelExternalId: 'ch_2@newsletter',
      sourceMessageId: 'msg_notice_2',
      text: 'Sabhi diploma students dhyan dein, Patrank BTEUP/2026/4581 ke anusar practical exams agle hafte honge.',
    });

    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchType).toBe('notice_number');
  });

  it('detects perceptually identical notice images using 64-bit dHash even after resizing/recompression', async () => {
    // Create a patterned synthetic notice image
    const svg = `<svg width="400" height="300" xmlns="http://www.w3.org/2000/svg">
      <rect width="400" height="300" fill="#ffffff"/>
      <rect x="20" y="20" width="360" height="60" fill="#1d5ee8"/>
      <rect x="20" y="100" width="220" height="30" fill="#0f172a"/>
      <rect x="20" y="150" width="320" height="90" fill="#e2e8f0"/>
      <circle cx="330" cy="230" r="35" fill="#10b981"/>
    </svg>`;

    const pngBuf = await sharp(Buffer.from(svg)).png().toBuffer();
    const jpegResizedBuf = await sharp(Buffer.from(svg))
      .resize(280, 210)
      .jpeg({ quality: 75 })
      .toBuffer();

    const hashA = await computePerceptualHash(pngBuf);
    const hashB = await computePerceptualHash(jpegResizedBuf);

    expect(hashA).toHaveLength(16);
    expect(hammingDistance(hashA, hashB)).toBeLessThanOrEqual(8);

    await Message.create({
      sourceChannelName: 'Scholarship Alerts',
      sourceChannelExternalId: 'ch_1@newsletter',
      sourceMessageId: 'img_1',
      attachments: [{ type: 'image', mimeType: 'image/png', url: '/api/media/a.png', perceptualHash: hashA }],
      status: 'Pending Approval',
    });

    const dup = await detectDuplicate({
      sourceChannelExternalId: 'ch_2@newsletter',
      sourceMessageId: 'img_2',
      text: '',
      perceptualHashes: [hashB],
    });

    expect(dup.isDuplicate).toBe(true);
    expect(['image_phash', 'cross_channel']).toContain(dup.matchType);
  });

  it('computes high similarity for near-identical captions and low similarity for unrelated notices', () => {
    const high = calculateTextSimilarity(
      'UP Scholarship 2026 renewal last date extended to 31 December 2026 apply on scholarship.up.gov.in',
      'UP Scholarship 2026 renewal last date extended till 31 December 2026 apply at scholarship.up.gov.in'
    );
    const low = calculateTextSimilarity(
      'AKTU B.Tech 3rd semester practical schedule released for Lucknow zone',
      'AICTE National Internship Portal opens summer cohort applications'
    );

    expect(high).toBeGreaterThanOrEqual(0.7);
    expect(low).toBeLessThan(0.25);
  });
});
