const crypto = require('crypto');
const env = require('../config/env');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getMasterKey() {
  const keyHex = env.encryptionKey;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    return Buffer.from(keyHex, 'hex');
  }
  return crypto.createHash('sha256').update(String(keyHex)).digest();
}

/**
 * Encrypts plaintext using AES-256-GCM.
 * Returns string format: iv:authTag:ciphertext (hex)
 */
function encrypt(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') {
    return '';
  }
  const key = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM string created by encrypt().
 */
function decrypt(payload) {
  if (!payload || typeof payload !== 'string') return '';
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, authTagHex, encryptedHex] = parts;
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Deterministic SHA-256 hash of normalized text.
 */
function sha256(input) {
  return crypto
    .createHash('sha256')
    .update(typeof input === 'string' ? input : JSON.stringify(input || ''))
    .digest('hex');
}

/**
 * Normalizes text before hashing so minor whitespace/case differences still match.
 */
function normalizeTextForHash(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, (u) => u.replace(/\/+$/, ''))
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashMessageContent({ caption, mediaUrls = [], destinationChannelId = '' }) {
  return sha256({
    caption: String(caption || '').trim(),
    mediaUrls: [...mediaUrls].sort(),
    destinationChannelId: String(destinationChannelId || ''),
  });
}

function maskSecret(secret) {
  if (!secret || secret.length < 8) return secret ? '****' : '';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

module.exports = {
  encrypt,
  decrypt,
  sha256,
  normalizeTextForHash,
  hashMessageContent,
  maskSecret,
};
