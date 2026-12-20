const pino = require('pino');
const env = require('../config/env');

const logger = pino({
  level: env.isTest ? 'silent' : env.isProd ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.body.password',
      'req.body.geminiApiKey',
      'geminiApiKey',
      'apiKey',
      'token',
      'password',
      'passwordHash',
      'encryptedCredentials',
      'encryptionKey',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'sgh-auto-publisher',
    env: env.nodeEnv,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

module.exports = logger;
