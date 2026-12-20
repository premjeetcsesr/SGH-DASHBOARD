const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { closeRedis } = require('./config/redis');
const { createApp } = require('./app');
const { initSocketServer } = require('./sockets/socketServer');
const { ensureDefaultsSeeded } = require('./services/seedService');
const {
  initQueues,
  startWorkers,
  startCronJobs,
  shutdownQueuesAndCron,
} = require('./services/queueService');
const logger = require('./utils/logger');

let httpServer = null;

async function startServer() {
  env.validateProductionEnv();
  await connectDB();
  await ensureDefaultsSeeded();

  const app = createApp();
  httpServer = http.createServer(app);
  initSocketServer(httpServer);

  initQueues();
  if (env.embeddedWorker) {
    startWorkers();
    startCronJobs();
  }

  httpServer.listen(env.port, () => {
    logger.info(
      {
        port: env.port,
        env: env.nodeEnv,
        mode: 'safe_semi_automation',
        embeddedWorker: env.embeddedWorker,
      },
      'SGH Auto Publisher server started (100% Ban-Safe Semi-Automation Mode)'
    );
  });
}

async function gracefulShutdown(signal) {
  logger.info({ signal }, 'Received shutdown signal; closing resources cleanly');
  try {
    await shutdownQueuesAndCron();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await closeRedis();
    await disconnectDB();
    logger.info('Graceful shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

startServer().catch((err) => {
  logger.fatal({ err }, 'Failed to start SGH Auto Publisher');
  process.exit(1);
});
