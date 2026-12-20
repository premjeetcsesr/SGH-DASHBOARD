const User = require('../models/User');
const DestinationChannel = require('../models/DestinationChannel');
const FeedSource = require('../models/FeedSource');
const AISettings = require('../models/AISettings');
const SystemSettings = require('../models/SystemSettings');
const env = require('../config/env');
const logger = require('../utils/logger');

const DEFAULT_DESTINATIONS = [
  {
    name: 'BTEUP Study Group Hub',
    channelUrl: 'https://whatsapp.com/channel/0029VaeJ0RR9cDDh5Tef6H3a',
    inviteCode: '0029VaeJ0RR9cDDh5Tef6H3a',
    category: 'BTEUP',
    description: 'Official BTEUP educational notices, exam schedules, results, and student updates.',
    brandingHeader: '📢 *BTEUP Latest Update*',
    brandingFooter: '📚 Study Group Hub | https://www.studygrouphub.in',
    preferredLanguage: 'Hinglish',
    publishingEnabled: true,
    isDefaultSeed: true,
  },
  {
    name: 'AKTU Study Group Hub',
    channelUrl: 'https://whatsapp.com/channel/0029Vb8Q7MR9mrGkkZi0Vl07',
    inviteCode: '0029Vb8Q7MR9mrGkkZi0Vl07',
    category: 'AKTU',
    description: 'Official AKTU circulars, exam updates, scholarships, internships, and admissions.',
    brandingHeader: '🎓 *AKTU Important Notice*',
    brandingFooter: '📚 Study Group Hub | https://www.studygrouphub.in',
    preferredLanguage: 'Hinglish',
    publishingEnabled: true,
    isDefaultSeed: true,
  },
];

async function ensureDefaultsSeeded() {
  // 1. SystemSettings singleton
  await SystemSettings.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $setOnInsert: {
        singletonKey: 'default',
        platformName: 'SGH Auto Publisher',
        organizationName: 'Study Group Hub',
        websiteUrl: 'https://www.studygrouphub.in',
        requireManualApprovalAlways: true,
      },
    },
    { upsert: true, new: true }
  );

  // 2. AISettings singleton (and auto-migrate to latest SGH Master Prompt v2 + fast flash-lite + 4096 tokens)
  await AISettings.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $setOnInsert: {
        singletonKey: 'default',
        promptVersion: AISettings.PROMPT_VERSION,
        model: env.geminiModel,
        defaultSystemPrompt: AISettings.DEFAULT_SYSTEM_PROMPT,
      },
    },
    { upsert: true, new: true }
  );
  await AISettings.updateOne(
    {
      singletonKey: 'default',
      $or: [
        { promptVersion: { $exists: false } },
        { promptVersion: { $lt: AISettings.PROMPT_VERSION } },
      ],
    },
    {
      $set: {
        promptVersion: AISettings.PROMPT_VERSION,
        defaultSystemPrompt: AISettings.DEFAULT_SYSTEM_PROMPT,
        categories: require('../models/SourceChannel').CATEGORIES,
        maxOutputTokens: 4096,
      },
    }
  );
  await AISettings.updateOne(
    {
      singletonKey: 'default',
      model: { $in: ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'] },
    },
    { $set: { model: 'gemini-3.5-flash-lite' } }
  );
  await AISettings.updateOne(
    {
      singletonKey: 'default',
      maxOutputTokens: { $lt: 4096 },
    },
    { $set: { maxOutputTokens: 4096 } }
  );

  // 3. Default Destination Channels (BTEUP & AKTU)
  for (const dest of DEFAULT_DESTINATIONS) {
    await DestinationChannel.findOneAndUpdate(
      { channelUrl: dest.channelUrl },
      { $setOnInsert: dest },
      { upsert: true, new: true }
    );
  }

  // 4b. Starter Official Educational Website Watchers (Semi-Automation Ready)
  const bteupDest = await DestinationChannel.findOne({ category: 'BTEUP' }).select('_id').lean();
  const aktuDest = await DestinationChannel.findOne({ category: 'AKTU' }).select('_id').lean();

  const starterFeeds = [
    {
      name: 'BTEUP Official Latest News & Notices',
      type: 'official_website',
      url: 'https://bteup.ac.in/webapp/News.aspx',
      description: 'Official Board of Technical Education UP (BTEUP) Diploma latest circulars, exam schedules, results & PDF notices.',
      category: 'BTEUP',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 8 },
      isDefaultSeed: true,
    },
    {
      name: 'AKTU Official Circulars',
      type: 'official_website',
      url: 'https://aktu.ac.in/circulars.html',
      description: 'Dr. A.P.J. Abdul Kalam Technical University official circulars and examination notices.',
      category: 'AKTU',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 8 },
      isDefaultSeed: true,
    },
    {
      name: 'JEECUP UP Polytechnic Admissions',
      type: 'official_website',
      url: 'https://jeecup.admissions.nic.in/',
      description: 'Joint Entrance Examination Council UP Polytechnic admission, counselling & notice updates.',
      category: 'Admission',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'UP Scholarship Official Portal (scholarship.up.gov.in)',
      type: 'official_website',
      url: 'https://scholarship.up.gov.in/',
      description: 'Official Uttar Pradesh Scholarship & Fee Reimbursement PDF circulars, dates & status updates.',
      category: 'Scholarship',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: {
        linkSelector: 'a[href*=".pdf"], a[href*=".PDF"]',
        downloadLinkedPdf: true,
        maxItemsPerScan: 5,
      },
      isDefaultSeed: true,
    },
    {
      name: 'UP Scholarship Live News Alerts',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22UP+Scholarship%22+OR+%22scholarship.up.gov.in%22)+when:14d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'Real-time UP Scholarship status, date extension, correction & disbursement alerts.',
      category: 'Scholarship',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { maxItemsPerScan: 5 },
      isDefaultSeed: true,
    },
    {
      name: 'Diploma & Polytechnic Jobs / JE Recruitment Live',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22Diploma%22+AND+(%22Recruitment%22+OR+%22Vacancy%22+OR+%22Junior+Engineer%22+OR+%22Job%22))+India+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'Live Diploma, Polytechnic & Junior Engineer (JE) government & PSU job notifications.',
      category: 'Diploma Job',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'Diploma Apprenticeship (DRDO / IOCL / BHEL / Railway / NATS) Live',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22Apprentice%22+OR+%22Apprenticeship%22)+AND+(%22Diploma%22+OR+%22Polytechnic%22+OR+%22IOCL%22+OR+%22DRDO%22+OR+%22BHEL%22+OR+%22ISRO%22+OR+%22Railway%22)+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'Live Diploma & Polytechnic Apprenticeship alerts (NATS, DRDO, IOCL, BHEL, ISRO, Railway).',
      category: 'Apprenticeship',
      defaultDestinationChannel: bteupDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },

    // ================= B.TECH & GOVT PSU OFFICIAL CAREER PAGES =================
    {
      name: 'ISRO Official Careers (isro.gov.in)',
      type: 'official_website',
      url: 'https://www.isro.gov.in/Careers.html',
      description: 'Official ISRO Scientist/Engineer, B.Tech, Diploma, Apprenticeship & Recruitment notifications.',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'BEL Official Job Notifications (bel-india.in)',
      type: 'official_website',
      url: 'https://bel-india.in/job-notifications/',
      description: 'Bharat Electronics Limited (PSU) official B.Tech/Diploma Engineer, Project Engineer & Apprentice notices.',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'HAL Official Careers (hal-india.co.in)',
      type: 'official_website',
      url: 'https://hal-india.co.in/career',
      description: 'Hindustan Aeronautics Limited (PSU) official Management Trainee, B.Tech/Diploma & Apprentice notices.',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'BARC Official Recruitment (recruit.barc.gov.in)',
      type: 'official_website',
      url: 'https://recruit.barc.gov.in/barcrecruit/',
      description: 'Bhabha Atomic Research Centre official Scientific Officer, Technical Officer (B.Tech/Diploma) notices.',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'NATS National Apprenticeship Portal (B.Tech & Diploma)',
      type: 'official_website',
      url: 'https://nats.education.gov.in/',
      description: 'Official Govt of India NATS portal for Graduate (B.Tech) & Technician (Diploma) Apprenticeships.',
      category: 'Apprenticeship',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'SSC Official Notices — SSC JE (Civil / Mechanical / Electrical)',
      type: 'official_website',
      url: 'https://ssc.gov.in/',
      description: 'Staff Selection Commission official notifications including SSC JE (B.Tech & Diploma Civil/Mech/EE).',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: { include: [], exclude: [] },
      websiteConfig: { linkSelector: '', downloadLinkedPdf: true, maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },

    // ================= B.TECH JOBS, APPRENTICESHIPS & ALL PSU LIVE FEEDS =================
    {
      name: 'B.Tech Graduate Apprenticeship Live (DRDO / ISRO / IOCL / BHEL / BEL / HAL / NATS)',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22Graduate+Apprentice%22+OR+%22B.Tech+Apprentice%22+OR+%22Engineering+Apprentice%22+OR+%22NATS+Apprentice%22)+AND+(%22DRDO%22+OR+%22ISRO%22+OR+%22IOCL%22+OR+%22BHEL%22+OR+%22BEL%22+OR+%22HAL%22+OR+%22NTPC%22+OR+%22ONGC%22+OR+%22PSU%22+OR+%22B.Tech%22)+when:14d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'Live B.Tech Graduate Apprentice & NATS notifications across DRDO, ISRO, IOCL, BHEL, NTPC, ONGC, HAL & BEL.',
      category: 'Apprenticeship',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: {
        include: ['apprentice', 'apprenticeship', 'nats', 'recruitment', 'vacancy', 'apply'],
        exclude: [],
      },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'Govt PSU Recruitment Live (DRDO / ISRO / NTPC / IOCL / BHEL / ONGC / GAIL / SAIL / PGCIL)',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22DRDO%22+OR+%22ISRO%22+OR+%22BHEL%22+OR+%22IOCL%22+OR+%22NTPC%22+OR+%22ONGC%22+OR+%22GAIL%22+OR+%22BEL%22+OR+%22HAL%22+OR+%22BARC%22+OR+%22PGCIL%22+OR+%22SAIL%22)+AND+(%22Recruitment%22+OR+%22Notification%22+OR+%22Vacancy%22+OR+%22Engineer+Trainee%22+OR+%22Apply+Online%22)+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'All Major Govt PSU Engineering & GATE/Non-GATE Recruitment notifications (B.Tech & Diploma).',
      category: 'Recruitment',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: {
        include: ['recruitment', 'vacancy', 'notification', 'apply', 'trainee', 'engineer', 'apprentice', 'posts'],
        exclude: [],
      },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'B.Tech Civil & Mechanical Jobs / PSU / GET Live',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22Civil+Engineering%22+OR+%22Mechanical+Engineering%22+OR+%22Civil%22+OR+%22Mechanical%22)+AND+(%22B.Tech%22+OR+%22BE%22+OR+%22Graduate+Engineer+Trainee%22)+AND+(%22Recruitment%22+OR+%22Vacancy%22+OR+%22Hiring%22+OR+%22Job%22)+India+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'B.Tech Civil & Mechanical Engineering jobs, Graduate Engineer Trainee (GET), L&T & Govt/PSU vacancies.',
      category: 'Job',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: {
        include: ['recruitment', 'vacancy', 'job', 'hiring', 'trainee', 'apply', 'engineer', 'posts'],
        exclude: [],
      },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
    {
      name: 'B.Tech CSE / IT / ECE Jobs, Off-Campus & Internships Live',
      type: 'google_alert_rss',
      url: 'https://news.google.com/rss/search?q=(%22B.Tech%22+OR+%22Computer+Science%22+OR+%22CSE%22+OR+%22ECE%22)+AND+(%22Off+Campus%22+OR+%22Recruitment%22+OR+%22Graduate+Engineer+Trainee%22+OR+%22Internship%22+OR+%22Freshers+Hiring%22)+India+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
      description: 'B.Tech CSE, IT & ECE off-campus hiring, software/core engineering jobs, PSU & paid internships.',
      category: 'Job',
      defaultDestinationChannel: aktuDest?._id || null,
      enabled: true,
      keywordFilters: {
        include: ['hiring', 'recruitment', 'internship', 'vacancy', 'job', 'trainee', 'apply', 'off campus', 'fresher'],
        exclude: [],
      },
      websiteConfig: { maxItemsPerScan: 6 },
      isDefaultSeed: true,
    },
  ];

  for (const feed of starterFeeds) {
    await FeedSource.findOneAndUpdate(
      { url: feed.url, type: feed.type },
      { $setOnInsert: feed },
      { upsert: true, new: true }
    );
  }

  // 5. Initial Super Admin if no users exist
  const userCount = await User.countDocuments();
  if (userCount === 0) {
    if (
      env.isProd &&
      (!env.initialAdmin.email ||
        !env.initialAdmin.password ||
        env.initialAdmin.password.length < 10 ||
        /ChangeMe|replace_with/i.test(env.initialAdmin.password))
    ) {
      throw new Error(
        'Production bootstrap requires INITIAL_ADMIN_EMAIL and a strong INITIAL_ADMIN_PASSWORD (min 10 chars, non-default) in Render environment variables.'
      );
    }
    const passwordHash = await User.hashPassword(env.initialAdmin.password);
    await User.create({
      name: env.initialAdmin.name,
      email: env.initialAdmin.email.toLowerCase(),
      passwordHash,
      role: 'super_admin',
      isActive: true,
    });
    logger.info(
      { email: env.initialAdmin.email },
      'Bootstrapped initial Super Admin account'
    );
  }
}

module.exports = {
  ensureDefaultsSeeded,
  DEFAULT_DESTINATIONS,
};
