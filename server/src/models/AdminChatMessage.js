const mongoose = require('mongoose');

const adminChatMessageSchema = new mongoose.Schema(
  {
    room: {
      type: String,
      required: true,
      default: 'general',
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
    },
    senderRole: {
      type: String,
      required: true,
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    readBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
  },
  { timestamps: true }
);

adminChatMessageSchema.index({ room: 1, createdAt: -1 });

module.exports = mongoose.model('AdminChatMessage', adminChatMessageSchema);
