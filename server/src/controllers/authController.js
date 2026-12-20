const User = require('../models/User');
const { AppError } = require('../middleware/errorHandler');
const { signAccessToken } = require('../middleware/auth');
const { recordActivity } = require('../services/auditService');

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase().trim() })
      .select('+passwordHash')
      .populate('assignedDestinationChannels', 'name category channelUrl');

    if (!user || !user.isActive) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await user.comparePassword(password);
    if (!valid) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAccessToken(user);

    await recordActivity({
      actor: user,
      action: 'auth.login',
      resourceType: 'User',
      resourceId: user._id,
      req,
    });

    res.json({
      success: true,
      token,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user._id).populate(
      'assignedDestinationChannels',
      'name category channelUrl'
    );
    res.json({
      success: true,
      user: user.toSafeJSON(),
    });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user._id).select('+passwordHash');
    const valid = await user.comparePassword(currentPassword);
    if (!valid) {
      throw new AppError('Current password is incorrect.', 400, 'INVALID_PASSWORD');
    }
    user.passwordHash = await User.hashPassword(newPassword);
    await user.save();

    await recordActivity({
      actor: user,
      action: 'auth.password_changed',
      resourceType: 'User',
      resourceId: user._id,
      req,
    });

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  login,
  getMe,
  changePassword,
};
