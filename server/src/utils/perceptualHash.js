const sharp = require('sharp');
const crypto = require('crypto');

/**
 * Computes a 64-bit Difference Hash (dHash) returned as a 16-character hex string.
 * Resizes image to 9x8 grayscale and compares adjacent horizontal pixels.
 * Robust to minor recompression, scaling, and WhatsApp image resizing.
 */
async function computePerceptualHash(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return '';
  }
  try {
    const { data } = await sharp(buffer)
      .grayscale()
      .resize(9, 8, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    let bits = '';
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const left = data[row * 9 + col];
        const right = data[row * 9 + col + 1];
        bits += left > right ? '1' : '0';
      }
    }

    // Convert 64-bit binary string to 16-char hex
    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    // Fallback for non-decodable formats: deterministic digest prefix
    return `raw:${crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16)}`;
  }
}

/**
 * Calculates Hamming distance between two 16-char hex 64-bit dHashes.
 * Returns 0 for identical images, up to 64 for completely opposite images.
 * Typical duplicate threshold for WhatsApp recompressed images: <= 8.
 */
function hammingDistance(hashA, hashB) {
  if (!hashA || !hashB) return 64;
  if (hashA.startsWith('raw:') || hashB.startsWith('raw:')) {
    return hashA === hashB ? 0 : 64;
  }
  if (hashA.length !== 16 || hashB.length !== 16) return 64;

  const a = BigInt(`0x${hashA}`);
  const b = BigInt(`0x${hashB}`);
  let x = a ^ b;
  let dist = 0;
  while (x > 0n) {
    dist += Number(x & 1n);
    x >>= 1n;
  }
  return dist;
}

module.exports = {
  computePerceptualHash,
  hammingDistance,
};
