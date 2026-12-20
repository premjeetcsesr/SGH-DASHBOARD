const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

let isConnected = false;
let embeddedMongo = null;

async function startLocalDevMongo() {
  // Real local mongod process (WiredTiger persistent on disk) for local development
  // when MongoDB Atlas is not yet configured or unreachable.
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const dbPath = path.resolve(__dirname, '../../.local_mongodb');
  if (!fs.existsSync(dbPath)) {
    fs.mkdirSync(dbPath, { recursive: true });
  }

  embeddedMongo = await MongoMemoryServer.create({
    instance: {
      dbName: 'sgh_auto_publisher',
      dbPath,
      storageEngine: 'wiredTiger',
    },
  });

  const localUri = embeddedMongo.getUri('sgh_auto_publisher');
  logger.warn(
    { dbPath, localUri },
    'Using persistent local development MongoDB (WiredTiger). Update MONGODB_URI in .env with a valid MongoDB Atlas URI for cloud/production use.'
  );
  return localUri;
}

async function connectDB(uri = env.mongodbUri) {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);

  mongoose.connection.on('connected', () => {
    isConnected = true;
    logger.info('MongoDB connected');
  });

  mongoose.connection.on('error', (err) => {
    logger.error({ err }, 'MongoDB connection error');
  });

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
    logger.warn('MongoDB disconnected');
  });

  const connectOpts = {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  };

  let targetUri = uri;

  if (!env.isProd && !env.isTest && targetUri === 'local-embedded') {
    targetUri = await startLocalDevMongo();
    await mongoose.connect(targetUri, connectOpts);
    isConnected = true;
    return mongoose.connection;
  }

  try {
    await mongoose.connect(targetUri, connectOpts);
  } catch (err) {
    const isUnresolvableHost =
      err?.code === 'ENOTFOUND' ||
      err?.code === 'EBADNAME' ||
      /ENOTFOUND|EBADNAME|ECONNREFUSED/i.test(err?.message || '');

    if (
      !env.isProd &&
      !env.isTest &&
      isUnresolvableHost &&
      process.env.DISABLE_LOCAL_DEV_MONGO_FALLBACK !== 'true'
    ) {
      logger.warn(
        { err: err.message },
        'Configured MONGODB_URI could not be reached in development; starting persistent local MongoDB instead'
      );
      const localUri = await startLocalDevMongo();
      await mongoose.connect(localUri, connectOpts);
    } else {
      throw err;
    }
  }

  isConnected = true;
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
  if (embeddedMongo) {
    await embeddedMongo.stop();
    embeddedMongo = null;
  }
}

module.exports = {
  connectDB,
  disconnectDB,
};
