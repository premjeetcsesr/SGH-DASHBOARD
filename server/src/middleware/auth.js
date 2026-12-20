const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');

/**
 * Verifies Bearer JWT token and loads active user from MongoDB.
 */
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : null;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Missing Bearer token.',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtSecret);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authentication token.',
      });
    }

    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'User account not found or deactivated.',
      });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Role-based access control guard.
 * Supported roles: 'super_admin', 'admin', 'moderator'
 */
function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}. Your role: ${req.user.role}.`,
      });
    }
    next();
  };
}

/**
 * Verifies whether an Admin (non-super_admin) is authorized to approve/publish
 * for a given destination channel. Super Admins can publish to any channel;
 * Moderators can NEVER approve or publish.
 */
function canPublishToChannel(user, destinationChannelId) {
  if (!user) return false;
  if (user.role === 'moderator') return false;
  if (user.role === 'super_admin') return true;
  if (user.role === 'admin') {
    // If assignedDestinationChannels is empty, admin can manage all channels unless explicitly scoped
    if (
      !user.assignedDestinationChannels ||
      user.assignedDestinationChannels.length === 0
    ) {
      return true;
    }
    return user.assignedDestinationChannels.some(
      (id) => String(id) === String(destinationChannelId)
    );
  }
  return false;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

module.exports = {
  authenticate,
  requireRoles,
  canPublishToChannel,
  signAccessToken,
};
