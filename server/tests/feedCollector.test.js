const request = require('supertest');
const { startTestDB, clearTestDB, stopTestDB } = require('./helpers/testDb');
const { createApp } = require('../src/app');
const { ensureDefaultsSeeded } = require('../src/services/seedService');
const User = require('../src/models/User');
const FeedSource = require('../src/models/FeedSource');
const { signAccessToken } = require('../src/middleware/auth');
const { unwrapGoogleAlertUrl } = require('../src/services/noticeCollectorService');

describe('Multi-Source Semi-Automation Collector (Google Alerts, Gmail, Official Websites)', () => {
  let app;
  let adminToken;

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
    const superAdmin = await User.findOne({ role: 'super_admin' });
    adminToken = signAccessToken(superAdmin);
  });

  it('seeds starter Official Website watchers for BTEUP, AKTU, and JEECUP', async () => {
    const res = await request(app)
      .get('/api/feed-sources')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const urls = res.body.sources.map((s) => s.url);
    expect(urls).toContain('https://bteup.ac.in/webapp/News.aspx');
    expect(urls).toContain('https://aktu.ac.in/circulars.html');
    expect(urls).toContain('https://jeecup.admissions.nic.in/');
  });

  it('encrypts Gmail App Password at rest and never exposes it in API responses', async () => {
    const secretAppPass = 'abcd efgh ijkl mnop';
    const createRes = await request(app)
      .post('/api/feed-sources')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Diploma Alerts Gmail',
        type: 'gmail_imap',
        category: 'Diploma Job',
        gmailConfig: {
          email: 'alerts@studygrouphub.in',
          appPassword: secretAppPass,
          subjectKeywords: ['BTEUP', 'Diploma', 'Job'],
        },
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.source.gmailConfig.hasAppPassword).toBe(true);
    expect(createRes.body.source.gmailConfig.encryptedAppPassword).toBeUndefined();
    expect(JSON.stringify(createRes.body)).not.toContain('abcd');

    const stored = await FeedSource.findById(createRes.body.source._id).select(
      '+gmailConfig.encryptedAppPassword'
    );
    expect(stored.gmailConfig.encryptedAppPassword).toBeTruthy();
    expect(stored.gmailConfig.encryptedAppPassword).not.toContain('abcd');
  });

  it('cleanly unwraps Google Alerts redirect URLs to official notice URLs', () => {
    const wrapped =
      'https://www.google.com/url?rct=j&sa=t&url=https://bteup.ac.in/webapp/News.aspx&ct=ga';
    expect(unwrapGoogleAlertUrl(wrapped)).toBe('https://bteup.ac.in/webapp/News.aspx');
  });
});
