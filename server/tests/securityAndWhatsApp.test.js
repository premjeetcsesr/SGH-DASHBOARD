const request = require('supertest');
const { startTestDB, clearTestDB, stopTestDB } = require('./helpers/testDb');
const { createApp } = require('../src/app');
const { ensureDefaultsSeeded } = require('../src/services/seedService');
const User = require('../src/models/User');
const DestinationChannel = require('../src/models/DestinationChannel');
const { signAccessToken } = require('../src/middleware/auth');
const { encrypt, decrypt } = require('../src/services/cryptoService');
const { extractInviteCode } = require('../src/controllers/channelController');

describe('Security, Secret Isolation, Default Seeding & Ban-Safe Mode', () => {
  let app;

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
  });

  it('seeds BTEUP and AKTU default destination channels with exact Study Group Hub URLs', async () => {
    const dests = await DestinationChannel.find().lean();
    const urls = dests.map((d) => d.channelUrl);

    expect(urls).toContain('https://whatsapp.com/channel/0029VaeJ0RR9cDDh5Tef6H3a');
    expect(urls).toContain('https://whatsapp.com/channel/0029Vb8Q7MR9mrGkkZi0Vl07');
  });

  it('encrypts and decrypts sensitive credentials with AES-256-GCM and never exposes raw Gemini or OpenAI keys via API', async () => {
    const secret = 'AIzaSyTestSecretKeyForSGH1234567890';
    const openaiSecret = 'sk-proj-TestOpenAISecretKeyForSGH987654';
    const ciphertext = encrypt(secret);
    expect(ciphertext).not.toContain(secret);
    expect(decrypt(ciphertext)).toBe(secret);

    const superAdmin = await User.findOne({ role: 'super_admin' });
    const token = signAccessToken(superAdmin);

    const patchRes = await request(app)
      .patch('/api/ai-settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ geminiApiKey: secret, openaiApiKey: openaiSecret, provider: 'openai', openaiModel: 'gpt-4o-mini' });
    expect(patchRes.status).toBe(200);
    expect(JSON.stringify(patchRes.body)).not.toContain(secret);
    expect(JSON.stringify(patchRes.body)).not.toContain(openaiSecret);

    const getRes = await request(app)
      .get('/api/ai-settings')
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.settings.isConfigured).toBe(true);
    expect(getRes.body.settings.maskedApiKey).toBe('AIza...7890');
    expect(getRes.body.settings.openaiConfigured).toBe(true);
    expect(getRes.body.settings.openaiMaskedApiKey).toBe('sk-p...7654');
    expect(getRes.body.settings.provider).toBe('openai');
    expect(getRes.body.settings.encryptedGeminiApiKey).toBeUndefined();
    expect(getRes.body.settings.encryptedOpenaiApiKey).toBeUndefined();
    expect(JSON.stringify(getRes.body)).not.toContain(secret);
    expect(JSON.stringify(getRes.body)).not.toContain(openaiSecret);
  });

  it('rejects unauthenticated requests and reports safe_semi_automation mode on /api/health', async () => {
    const res = await request(app).get('/api/messages');
    expect(res.status).toBe(401);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.service).toBe('SGH Auto Publisher');
    expect(health.body.publishingMode).toBe('safe_semi_automation');
    expect(health.body.whatsapp).toBeUndefined();
  });

  it('extracts invite code cleanly from WhatsApp Channel URLs without any WhatsApp bot dependency', () => {
    expect(
      extractInviteCode('https://whatsapp.com/channel/0029VaeJ0RR9cDDh5Tef6H3a')
    ).toBe('0029VaeJ0RR9cDDh5Tef6H3a');
  });
});
