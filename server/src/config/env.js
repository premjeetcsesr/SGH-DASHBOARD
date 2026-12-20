const path = require('path');
const dotenv = require('dotenv');

// Load from server/.env or root .env (in Render/Docker, platform env vars take precedence)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

const DEV_JWT_FALLBACK =
  'dev_only_insecure_fallback_change_immediately_in_production_64chars';
const DEV_ENC_FALLBACK =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function normalizeOrigins(raw = '') {
  return String(raw || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  isTest,
  port: parseInt(process.env.PORT || '5000', 10),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  allowedOrigins: normalizeOrigins(process.env.CLIENT_URL || 'http://localhost:5173'),
  apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:5000',

  mongodbUri:
    process.env.MONGODB_URI || (isProd ? '' : 'mongodb://127.0.0.1:27017/sgh_auto_publisher'),

  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  redisEnabled: process.env.REDIS_ENABLED !== 'false',

  jwtSecret: process.env.JWT_SECRET || (isProd ? '' : DEV_JWT_FALLBACK),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  encryptionKey: process.env.ENCRYPTION_KEY || (isProd ? '' : DEV_ENC_FALLBACK),

  initialAdmin: {
    name: process.env.INITIAL_ADMIN_NAME || 'Study Group Hub Super Admin',
    email: process.env.INITIAL_ADMIN_EMAIL || (isProd ? '' : 'admin@studygrouphub.in'),
    password: process.env.INITIAL_ADMIN_PASSWORD || (isProd ? '' : 'ChangeMe@SGH2026!'),
  },

  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',

  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folder: process.env.CLOUDINARY_FOLDER || 'sgh-auto-publisher',
  },

  feedScanCron: process.env.FEED_SCAN_CRON || '*/10 * * * *',
  embeddedWorker: process.env.EMBEDDED_WORKER !== 'false',

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '300', 10),
    authMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '20', 10),
  },

  uploadsDir: path.resolve(__dirname, '../../uploads'),
};

/**
 * Hard production safety gate: refuses to boot in production with missing, weak,
 * or placeholder secrets/DB configuration.
 */
function validateProductionEnv() {
  if (!env.isProd) return;

  const issues = [];
  if (!env.mongodbUri || /<cluster>|<username>|<password>/i.test(env.mongodbUri)) {
    issues.push('MONGODB_URI must be set to a valid MongoDB Atlas connection string.');
  }
  if (
    !env.jwtSecret ||
    env.jwtSecret.length < 32 ||
    env.jwtSecret === DEV_JWT_FALLBACK ||
    /replace_with/i.test(env.jwtSecret)
  ) {
    issues.push('JWT_SECRET must be a strong random secret (at least 32 characters).');
  }
  if (
    !env.encryptionKey ||
    env.encryptionKey.length < 32 ||
    env.encryptionKey === DEV_ENC_FALLBACK ||
    /replace_with/i.test(env.encryptionKey)
  ) {
    issues.push('ENCRYPTION_KEY must be a unique 64-hex-character secret (not the example placeholder).');
  }
  if (env.allowedOrigins.length === 0) {
    issues.push('CLIENT_URL must be set to your deployed Vercel frontend URL(s).');
  }

  if (issues.length > 0) {
    throw new Error(
      `Refusing to start in production due to insecure/missing environment variables:\n- ${issues.join('\n- ')}`
    );
  }
}

env.validateProductionEnv = validateProductionEnv;
module.exports = env;
