const { Queue, Worker } = require('bullmq');
const cron = require('node-cron');
const env = require('../config/env');
const { getRedisClient, isRedisAvailable, createRedisConnection } = require('../config/redis');
const ScheduledPost = require('../models/ScheduledPost');
const SystemSettings = require('../models/SystemSettings');
const { processMessageWithAI } = require('./channelMonitorService');
const { scanAllFeedSources } = require('./noticeCollectorService');
const { createAndEmitNotification } = require('./notificationService');
const logger = require('../utils/logger');

let aiQueue = null;
let aiWorker = null;
let cronTasks = [];

function initQueues() {
  if (!env.redisEnabled || env.isTest) {
    logger.info('Queues running in direct in-process mode (Redis disabled or test env)');
    return;
  }

  const connection = getRedisClient();
  if (!connection) return;

  aiQueue = new Queue('sgh-ai-processing', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });

  logger.info('BullMQ AI processing queue initialized');
}

function startWorkers() {
  if (!env.redisEnabled || env.isTest) return;

  const aiConn = createRedisConnection();
  if (!aiConn) return;

  aiWorker = new Worker(
    'sgh-ai-processing',
    async (job) => {
      const { messageId, options } = job.data;
      logger.info({ jobId: job.id, messageId }, 'Worker executing AI processing');
      return processMessageWithAI(messageId, options || {});
    },
    { connection: aiConn, concurrency: 3 }
  );

  aiWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'AI BullMQ job failed');
  });

  logger.info('BullMQ AI worker started');
}

let inProcessAiChain = Promise.resolve();

async function enqueueAIProcessing(messageId, options = {}) {
  if (aiQueue && isRedisAvailable()) {
    return aiQueue.add('process-notice', { messageId: String(messageId), options });
  }
  if (env.isTest) {
    return processMessageWithAI(messageId, options);
  }
  // Run non-blocking in background queue (1 at a time) so Scan Now returns immediately
  // and Socket.IO streams each AI-ready notice live to the dashboard!
  inProcessAiChain = inProcessAiChain
    .then(() => processMessageWithAI(messageId, options))
    .catch((err) => {
      logger.error({ err: err.message, messageId }, 'In-process background AI job failed');
    });
  return { queued: true, mode: 'in_process_background', messageId: String(messageId) };
}

/**
 * In 100% ban-safe semi-automation mode, when a scheduled post reaches its target time,
 * we notify admins in real time so they can copy & paste it to the destination WhatsApp channel safely.
 */
async function processDueScheduledPosts() {
  const sys = await SystemSettings.findOne({ singletonKey: 'default' }).lean();
  if (sys?.emergencyStopPublishing) {
    return 0;
  }

  const now = new Date();
  const duePosts = await ScheduledPost.find({
    status: 'scheduled',
    scheduledFor: { $lte: now },
  })
    .populate('destinationChannel', 'name channelUrl')
    .limit(10);

  let notified = 0;
  for (const post of duePosts) {
    const claimed = await ScheduledPost.findOneAndUpdate(
      { _id: post._id, status: 'scheduled' },
      { $set: { status: 'processing', executedAt: now } },
      { new: true }
    );
    if (!claimed) continue;

    await createAndEmitNotification({
      type: 'approval_required',
      title: `Scheduled Notice Ready to Post → ${post.destinationChannel?.name || 'Channel'}`,
      body: 'Scheduled time reached! Open Pending Approvals, click Copy Caption, open channel, and paste safely.',
      severity: 'info',
      relatedMessage: post.message,
    });
    notified += 1;
  }
  return notified;
}

function startCronJobs() {
  if (env.isTest) return;

  // 1. Scheduled post due-time reminder (every minute)
  const scheduleTask = cron.schedule('* * * * *', async () => {
    try {
      await processDueScheduledPosts();
    } catch (err) {
      logger.error({ err: err.message }, 'Cron scheduled post notifier failed');
    }
  });

  // 2. Multi-source notice collector (Google Alerts RSS, Official Websites, Gmail IMAP)
  const feedExpr = cron.validate(env.feedScanCron) ? env.feedScanCron : '*/15 * * * *';
  const feedScanTask = cron.schedule(feedExpr, async () => {
    try {
      const sys = await SystemSettings.findOne({ singletonKey: 'default' }).lean();
      if (sys && sys.pollingEnabled === false) return;
      await scanAllFeedSources({ queueAIProcessor: enqueueAIProcessing });
    } catch (err) {
      logger.error({ err: err.message }, 'Cron multi-source feed scan failed');
    }
  });

  cronTasks.push(scheduleTask, feedScanTask);
  logger.info({ feedExpr }, 'Node Cron jobs started (Safe Semi-Automation)');
}

async function shutdownQueuesAndCron() {
  for (const task of cronTasks) {
    task.stop();
  }
  cronTasks = [];

  if (aiWorker) await aiWorker.close().catch(() => {});
  if (aiQueue) await aiQueue.close().catch(() => {});
}

module.exports = {
  initQueues,
  startWorkers,
  startCronJobs,
  enqueueAIProcessing,
  processDueScheduledPosts,
  shutdownQueuesAndCron,
};
