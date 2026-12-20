/**
 * Dedicated BullMQ Worker & Cron Scheduler process (for PM2 / Docker production topology).
 * Set EMBEDDED_WORKER=false on the API server when running this standalone worker.
 */
const { connectDB, disconnectDB } = require('./config/db');
const { closeRedis } = require('./config/redis');
const { ensureDefaultsSeeded } = require('./services/seedService');
const {
  initQueues,
  startWorkers,
  startCronJobs,
  shutdownQueuesAndCron,
} = require('./services/queueService');
const logger = require('./utils/logger');

async function startWorkerProcess() {
  await connectDB();
  await ensureDefaultsSeeded();
  initQueues();
  startWorkers();
  startCronJobs();
  logger.info('SGH Auto Publisher standalone worker process running');
}

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down worker process');
  await shutdownQueuesAndCron();
  await closeRedis();
  await disconnectDB();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startWorkerProcess().catch((err) => {
  logger.fatal({ err }, 'Worker process failed to start');
  process.exit(1);
});
