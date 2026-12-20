const request = require('supertest');
const { startTestDB, clearTestDB, stopTestDB } = require('./helpers/testDb');
const { createApp } = require('../src/app');
const { ensureDefaultsSeeded } = require('../src/services/seedService');
const User = require('../src/models/User');
const DestinationChannel = require('../src/models/DestinationChannel');
const Message = require('../src/models/Message');
const Approval = require('../src/models/Approval');
const PublishingLog = require('../src/models/PublishingLog');
const SystemSettings = require('../src/models/SystemSettings');
const { signAccessToken } = require('../src/middleware/auth');
const { approveMessage, editMessageContent } = require('../src/services/approvalService');
const { publishApprovedMessage } = require('../src/services/publishingService');
const { hashMessageContent } = require('../src/services/cryptoService');

describe('Mandatory Admin Approval & Publishing Enforcement', () => {
  let app;
  let superAdmin;
  let bteupAdmin;
  let moderator;
  let superToken;
  let adminToken;
  let modToken;
  let bteupDest;
  let aktuDest;

  beforeAll(async () => {
    await startTestDB();
    app = createApp();
  });

  afterAll(async () => {
    await stopTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
    await ensureDefaultsSeeded();

    bteupDest = await DestinationChannel.findOne({ category: 'BTEUP' });
    aktuDest = await DestinationChannel.findOne({ category: 'AKTU' });

    superAdmin = await User.findOne({ role: 'super_admin' });
    const pwHash = await User.hashPassword('TestPass@123');

    bteupAdmin = await User.create({
      name: 'BTEUP Channel Admin',
      email: 'bteup.admin@studygrouphub.in',
      passwordHash: pwHash,
      role: 'admin',
      assignedDestinationChannels: [bteupDest._id],
    });

    moderator = await User.create({
      name: 'Content Moderator',
      email: 'mod@studygrouphub.in',
      passwordHash: pwHash,
      role: 'moderator',
    });

    superToken = signAccessToken(superAdmin);
    adminToken = signAccessToken(bteupAdmin);
    modToken = signAccessToken(moderator);
  });

  async function createNotice(overrides = {}) {
    const caption = overrides.finalCaption || '📢 BTEUP Odd Semester Exam Form Last Date: 25 Dec 2026.';
    const destId = overrides.selectedDestination !== undefined ? overrides.selectedDestination : bteupDest._id;
    return Message.create({
      sourceChannelName: 'BTEUP Official',
      sourceChannelExternalId: '120363000001@newsletter',
      sourceMessageId: `msg_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      originalTimestamp: new Date(),
      originalText: caption,
      finalCaption: caption,
      category: 'BTEUP',
      selectedDestination: destId,
      contentVersion: 1,
      contentHash: hashMessageContent({ caption, mediaUrls: [], destinationChannelId: destId }),
      status: 'Pending Approval',
      ...overrides,
    });
  }

  it('BLOCKS publishing an unapproved Pending Approval message via both REST API and worker service', async () => {
    const msg = await createNotice({ status: 'Pending Approval' });

    // 1. Attempt via REST API directly
    const res = await request(app)
      .post(`/api/messages/${msg._id}/publish`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ mode: 'automated' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('UNAPPROVED_MESSAGE_BLOCKED');

    // 2. Attempt directly at worker/service level (bypassing HTTP)
    await expect(
      publishApprovedMessage({
        messageId: msg._id,
        mode: 'automated',
        publisherAdapter: { publishToChannel: async () => ({ whatsappMessageId: 'should_never_run' }) },
      })
    ).rejects.toMatchObject({ code: 'UNAPPROVED_MESSAGE_BLOCKED' });

    const reloaded = await Message.findById(msg._id);
    expect(reloaded.status).toBe('Pending Approval');
    expect(reloaded.publishedAt).toBeNull();
  });

  it('BLOCKS publishing Detected, Draft, Rejected, and Duplicate messages', async () => {
    for (const status of ['Detected', 'Draft', 'Rejected', 'Duplicate']) {
      const msg = await createNotice({ status });
      await expect(
        publishApprovedMessage({
          messageId: msg._id,
          mode: 'automated',
          publisherAdapter: { publishToChannel: async () => ({ whatsappMessageId: 'x' }) },
        })
      ).rejects.toMatchObject({ code: 'UNAPPROVED_MESSAGE_BLOCKED' });
    }
  });

  it('FORBIDS Moderators from approving, rejecting, scheduling, or publishing, while allowing draft edits', async () => {
    const msg = await createNotice({ status: 'Pending Approval' });

    // Moderator CAN edit & save as draft
    const editRes = await request(app)
      .patch(`/api/messages/${msg._id}`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ finalCaption: 'Moderator refined Hinglish caption', saveAsDraft: true });
    expect(editRes.status).toBe(200);
    expect(editRes.body.message.status).toBe('Draft');

    // Moderator CAN submit draft back to Pending Approval
    const submitRes = await request(app)
      .post(`/api/messages/${msg._id}/submit-draft`)
      .set('Authorization', `Bearer ${modToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.message.status).toBe('Pending Approval');

    // Moderator CANNOT approve, approve-and-publish, publish, reject, or schedule
    const approveRes = await request(app)
      .post(`/api/messages/${msg._id}/approve`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ destinationChannelId: String(bteupDest._id) });
    expect(approveRes.status).toBe(403);

    const pubRes = await request(app)
      .post(`/api/messages/${msg._id}/publish`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ mode: 'manual_fallback' });
    expect(pubRes.status).toBe(403);

    const rejectRes = await request(app)
      .post(`/api/messages/${msg._id}/reject`)
      .set('Authorization', `Bearer ${modToken}`)
      .send({ reason: 'test' });
    expect(rejectRes.status).toBe(403);
  });

  it('INVALIDATES previous approval when an approved message is edited and requires re-approval', async () => {
    const msg = await createNotice({ status: 'Pending Approval' });

    // Admin approves v1
    const { approval } = await approveMessage({
      messageId: msg._id,
      user: bteupAdmin,
      destinationChannelId: bteupDest._id,
    });
    expect(approval.isValid).toBe(true);
    expect(approval.approvedContentVersion).toBe(1);

    // Edit content after approval -> must invalidate approval & reset to Pending Approval
    const editResult = await editMessageContent({
      messageId: msg._id,
      user: bteupAdmin,
      finalCaption: 'Edited caption after approval — deadline changed to 28 Dec 2026',
    });

    expect(editResult.approvalInvalidated).toBe(true);
    expect(editResult.message.status).toBe('Pending Approval');
    expect(editResult.message.contentVersion).toBe(2);
    expect(editResult.message.activeApproval).toBeNull();

    const oldApproval = await Approval.findById(approval._id);
    expect(oldApproval.isValid).toBe(false);
    expect(oldApproval.decision).toBe('invalidated');

    // Trying to publish using the old approvalId MUST FAIL
    await expect(
      publishApprovedMessage({
        messageId: msg._id,
        approvalId: approval._id,
        mode: 'automated',
        publisherAdapter: { publishToChannel: async () => ({ whatsappMessageId: 'nope' }) },
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('BLOCKS publishing if database content drifted from approved hash (tamper protection)', async () => {
    const msg = await createNotice({ status: 'Pending Approval' });
    const { approval } = await approveMessage({
      messageId: msg._id,
      user: superAdmin,
      destinationChannelId: bteupDest._id,
    });

    // Simulate direct DB mutation bypassing editMessageContent
    await Message.findByIdAndUpdate(msg._id, {
      $set: { finalCaption: 'TAMPERED CAPTION AFTER APPROVAL' },
    });

    await expect(
      publishApprovedMessage({
        messageId: msg._id,
        approvalId: approval._id,
        mode: 'automated',
        publisherAdapter: { publishToChannel: async () => ({ whatsappMessageId: 'nope' }) },
      })
    ).rejects.toMatchObject({ code: 'APPROVAL_CONTENT_MISMATCH' });

    const invalidated = await Approval.findById(approval._id);
    expect(invalidated.isValid).toBe(false);
  });

  it('ENFORCES channel-scoped Admin permissions (BTEUP Admin cannot approve for AKTU channel)', async () => {
    const msg = await createNotice({ status: 'Pending Approval', selectedDestination: aktuDest._id });

    const res = await request(app)
      .post(`/api/messages/${msg._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationChannelId: String(aktuDest._id) });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CHANNEL_ACCESS_DENIED');
  });

  it('HALTS publishing immediately when Emergency Publishing Stop is active', async () => {
    const msg = await createNotice({ status: 'Pending Approval' });
    const { approval } = await approveMessage({
      messageId: msg._id,
      user: superAdmin,
      destinationChannelId: bteupDest._id,
    });

    await SystemSettings.findOneAndUpdate(
      { singletonKey: 'default' },
      { $set: { emergencyStopPublishing: true, emergencyStopReason: 'Incident drill' } }
    );

    await expect(
      publishApprovedMessage({
        messageId: msg._id,
        approvalId: approval._id,
        mode: 'automated',
        publisherAdapter: { publishToChannel: async () => ({ whatsappMessageId: 'nope' }) },
      })
    ).rejects.toMatchObject({ statusCode: 423, code: 'EMERGENCY_STOP_ACTIVE' });
  });

  it('PUBLISHES approved content exactly once with idempotency protection and blocks uncertain retries', async () => {
    // 1. Successful approved safe semi-auto publish + idempotency guard
    const msg = await createNotice({ status: 'Pending Approval' });
    const { approval } = await approveMessage({
      messageId: msg._id,
      user: superAdmin,
      destinationChannelId: bteupDest._id,
    });

    const pubRes = await publishApprovedMessage({
      messageId: msg._id,
      approvalId: approval._id,
      initiatedBy: superAdmin,
    });

    expect(pubRes.success).toBe(true);
    expect(pubRes.mode).toBe('manual_fallback');
    expect(pubRes.message.status).toBe('Published');
    expect(pubRes.captionToCopy).toBe(approval.approvedCaptionSnapshot);
    expect(pubRes.destinationUrl).toBe(bteupDest.channelUrl);

    const logCount = await PublishingLog.countDocuments({ message: msg._id, status: 'published' });
    expect(logCount).toBe(1);

    // Second publish attempt with same idempotency key MUST be blocked
    await expect(
      publishApprovedMessage({
        messageId: msg._id,
        approvalId: approval._id,
        idempotencyKey: approval.idempotencyKey,
      })
    ).rejects.toMatchObject({ code: 'ALREADY_PUBLISHED' });

    // 2. Uncertain failure flag blocks blind retry until manual review clears it
    const msg2 = await createNotice({ status: 'Pending Approval' });
    const { approval: app2 } = await approveMessage({
      messageId: msg2._id,
      user: superAdmin,
      destinationChannelId: bteupDest._id,
    });

    await Message.findByIdAndUpdate(msg2._id, {
      $set: { status: 'Failed', requiresManualReviewBeforeRetry: true },
    });

    await expect(
      publishApprovedMessage({
        messageId: msg2._id,
        approvalId: app2._id,
      })
    ).rejects.toMatchObject({ code: 'MANUAL_REVIEW_REQUIRED_BEFORE_RETRY' });
  });
});
