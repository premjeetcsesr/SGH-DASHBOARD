const IORedis = require('ioredis');
const env = require('./env');
const logger = require('../utils/logger');

let redisClient = null;
let redisAvailable = false;

function createRedisConnection() {
  if (!env.redisEnabled || env.isTest) {
    return null;
  }

  const conn = new IORedis(env.redisUrl, {
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: false,
    retryStrategy(times) {
      if (times > 5) {
        logger.warn('Redis unreachable after 5 attempts; falling back to in-process queue execution');
        redisAvailable = false;
        return null;
      }
      return Math.min(times * 500, 3000);
    },
  });

  conn.on('ready', () => {
    redisAvailable = true;
    logger.info('Redis connected and ready');
  });

  conn.on('error', (err) => {
    redisAvailable = false;
    logger.warn({ err: err.message }, 'Redis error');
  });

  return conn;
}

function getRedisClient() {
  if (!redisClient && env.redisEnabled && !env.isTest) {
    redisClient = createRedisConnection();
  }
  return redisClient;
}

function isRedisAvailable() {
  return redisAvailable && Boolean(redisClient);
}

async function closeRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
    redisAvailable = false;
  }
}

module.exports = {
  createRedisConnection,
  getRedisClient,
  isRedisAvailable,
  closeRedis,
};
