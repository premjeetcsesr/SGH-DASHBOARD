const ActivityLog = require('../models/ActivityLog');
const logger = require('../utils/logger');

async function recordActivity({
  actor = null,
  action,
  resourceType,
  resourceId = '',
  severity = 'info',
  details = {},
  req = null,
}) {
  try {
    const doc = await ActivityLog.create({
      actor: actor?._id || actor?.id || null,
      actorName: actor?.name || 'System',
      actorEmail: actor?.email || '',
      actorRole: actor?.role || 'system',
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : '',
      severity,
      details,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || '',
      userAgent: req?.headers?.['user-agent'] || '',
    });
    return doc;
  } catch (err) {
    logger.error({ err, action, resourceType }, 'Failed to persist activity log');
    return null;
  }
}

module.exports = {
  recordActivity,
};
