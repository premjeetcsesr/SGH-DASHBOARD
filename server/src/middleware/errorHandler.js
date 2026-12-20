const logger = require('../utils/logger');
const env = require('../config/env');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || (err.name === 'CastError' ? 400 : 500);
  const code = err.code || (err.name === 'CastError' ? 'INVALID_ID' : 'INTERNAL_ERROR');

  if (statusCode >= 500) {
    logger.error({ err, path: req.originalUrl, method: req.method }, 'Unhandled server error');
  } else {
    logger.warn({ code, statusCode, message: err.message, path: req.originalUrl }, 'Request error');
  }

  // Handle MongoDB duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_KEY',
      message: `A record with this ${field} already exists.`,
    });
  }

  return res.status(statusCode).json({
    success: false,
    code,
    message:
      statusCode >= 500 && env.isProd
        ? 'An unexpected internal error occurred.'
        : err.message || 'Request failed',
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
