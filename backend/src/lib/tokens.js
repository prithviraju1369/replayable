// Stateless user sessions (HS256 JWT), API-key generation/hashing and password
// hashing — all on node:crypto so the identity layer adds no dependencies.
import crypto from 'crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(s, 'base64url');

export function jwtSecret() {
  const own = process.env.AUTH_JWT_SECRET;
  // In production the signing secret is its own value of real length: falling back to the
  // encryption key means one leak forges sessions AND decrypts stored secrets.
  if (process.env.NODE_ENV === 'production') {
    if (!own || own.length < 32) throw new Error('AUTH_JWT_SECRET must be set to at least 32 characters in production');
    if (own === process.env.SECRET_ENCRYPTION_KEY) throw new Error('AUTH_JWT_SECRET must differ from SECRET_ENCRYPTION_KEY');
    return own;
  }
  const s = own || process.env.SECRET_ENCRYPTION_KEY;
  if (!s) throw new Error('AUTH_JWT_SECRET (or SECRET_ENCRYPTION_KEY) must be set');
  return s;
}

export const USER_TOKEN_TTL_SECONDS = 7 * 24 * 3600;

export function signJwt(payload, { ttlSeconds = USER_TOKEN_TTL_SECONDS, secret = jwtSecret() } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iat: now, exp: now + ttlSeconds, ...payload }));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token, { secret = jwtSecret() } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(fromB64u(body).toString('utf8')); } catch { return null; }
  if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

export function looksLikeJwt(token) {
  return typeof token === 'string' && token.split('.').length === 3 && token.startsWith('eyJ');
}

// API keys: `qa_<kind>_<32 random bytes base64url>`. Only the SHA-256 is stored.
export const API_KEY_PREFIX = 'qa_';

export function generateApiKey(kind) {
  const token = `${API_KEY_PREFIX}${kind}_${crypto.randomBytes(32).toString('base64url')}`;
  return { token, prefix: token.slice(0, 12), hash: hashToken(token) };
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function looksLikeApiKey(token) {
  return typeof token === 'string' && token.startsWith(API_KEY_PREFIX);
}

export function generateInviteToken() {
  const token = crypto.randomBytes(24).toString('base64url');
  return { token, hash: hashToken(token) };
}

// scrypt with per-user salt; stored as `scrypt$<salt b64u>$<hash b64u>`
const SCRYPT_KEYLEN = 64;

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('Password must be at least 8 characters');
  const salt = crypto.randomBytes(16);
  const hash = await new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, key) => (err ? reject(err) : resolve(key)))
  );
  return `scrypt$${b64u(salt)}$${b64u(hash)}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const [algo, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const salt = fromB64u(saltB64), expected = fromB64u(hashB64);
  const actual = await new Promise((resolve, reject) =>
    crypto.scrypt(String(password), salt, expected.length, (err, key) => (err ? reject(err) : resolve(key)))
  );
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function slugify(name) {
  const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return base || 'org';
}
