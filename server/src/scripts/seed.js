const { connectDB, disconnectDB } = require('../config/db');
const { ensureDefaultsSeeded } = require('../services/seedService');
const logger = require('../utils/logger');

async function run() {
  await connectDB();
  await ensureDefaultsSeeded();
  logger.info('Seed completed successfully');
  await disconnectDB();
}

run().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});
