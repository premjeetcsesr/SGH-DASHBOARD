const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;
const env = require('./env');
const logger = require('../utils/logger');

const isCloudinaryConfigured = Boolean(
  env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

function ensureUploadsDir() {
  if (!fs.existsSync(env.uploadsDir)) {
    fs.mkdirSync(env.uploadsDir, { recursive: true });
  }
}

function extensionFromMime(mimeType = '') {
  const map = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'application/pdf': '.pdf',
    'video/mp4': '.mp4',
  };
  return map[mimeType.toLowerCase()] || '.bin';
}

/**
 * Uploads buffer to Cloudinary when configured, otherwise persists locally under /uploads
 * with a non-guessable filename and returns metadata.
 */
async function storeMediaBuffer({ buffer, mimeType, originalFilename = '', folder = env.cloudinary.folder }) {
  const ext = path.extname(originalFilename) || extensionFromMime(mimeType);
  const safeId = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}`;

  if (isCloudinaryConfigured) {
    const resourceType = mimeType.startsWith('image/')
      ? 'image'
      : mimeType.startsWith('video/')
      ? 'video'
      : 'raw';

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          public_id: safeId,
          resource_type: resourceType,
          overwrite: false,
        },
        (error, result) => {
          if (error) {
            logger.error({ err: error }, 'Cloudinary upload failed');
            return reject(error);
          }
          resolve({
            storage: 'cloudinary',
            url: result.secure_url,
            publicId: result.public_id,
            mimeType,
            bytes: result.bytes || buffer.length,
            originalFilename: originalFilename || `${safeId}${ext}`,
          });
        }
      );
      uploadStream.end(buffer);
    });
  }

  ensureUploadsDir();
  const filename = `${safeId}${ext}`;
  const filePath = path.join(env.uploadsDir, filename);
  await fs.promises.writeFile(filePath, buffer);

  return {
    storage: 'local',
    url: `/api/media/${filename}`,
    localPath: filePath,
    publicId: filename,
    mimeType,
    bytes: buffer.length,
    originalFilename: originalFilename || filename,
  };
}

async function readStoredMediaBuffer(attachment) {
  if (!attachment) return null;
  if (attachment.localPath && fs.existsSync(attachment.localPath)) {
    return fs.promises.readFile(attachment.localPath);
  }
  if (attachment.storage === 'local' && attachment.publicId) {
    const filePath = path.join(env.uploadsDir, path.basename(attachment.publicId));
    if (fs.existsSync(filePath)) {
      return fs.promises.readFile(filePath);
    }
  }
  if (attachment.url && /^https?:\/\//i.test(attachment.url)) {
    const res = await fetch(attachment.url);
    if (!res.ok) throw new Error(`Failed to fetch remote media: ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  }
  return null;
}

module.exports = {
  isCloudinaryConfigured,
  storeMediaBuffer,
  readStoredMediaBuffer,
};
