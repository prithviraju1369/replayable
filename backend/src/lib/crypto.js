import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function getKey() {
  const KEY_HEX = process.env.SECRET_ENCRYPTION_KEY;
  if (!KEY_HEX) throw new Error('SECRET_ENCRYPTION_KEY environment variable is not set');
  const key = Buffer.from(KEY_HEX, 'hex');
  if (key.length !== 32) throw new Error('SECRET_ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
  return key;
}

export function encryptWithKey(plaintext, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptWithKey(stored, key) {
  const parts = stored.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted value format');
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ct = Buffer.from(ctB64, 'base64url');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(ct) + decipher.final('utf8');
}

export function encrypt(plaintext) {
  return encryptWithKey(plaintext, getKey());
}

export function decrypt(stored) {
  return decryptWithKey(stored, getKey());
}
