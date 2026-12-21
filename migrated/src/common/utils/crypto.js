import crypto from 'node:crypto';
import { AUTH_V1 } from '../../config/authV1Constants.js';

export const Pbkdf2 = {
  ALGORITHM: 'sha512',
  ITERATIONS: 1000,
  KEY_LENGTH: 64,
  SALT_LENGTH: 16,

  hashPassword(password) {
    const salt = crypto.randomBytes(this.SALT_LENGTH).toString('hex');
    const hash = crypto
      .pbkdf2Sync(password, salt, this.ITERATIONS, this.KEY_LENGTH, this.ALGORITHM)
      .toString('hex');
    return `PBKDF2:${this.ITERATIONS}:${this.KEY_LENGTH}:${this.ALGORITHM}:${salt}:${hash}`;
  },

  verifyPassword(password, storedHash) {
    const parts = String(storedHash || '').split(':');
    if (parts.length !== 6 || parts[0] !== 'PBKDF2') return false;
    const iterations = parseInt(parts[1], 10);
    const keyLength = parseInt(parts[2], 10);
    const algorithm = parts[3];
    const salt = parts[4];
    const originalHash = parts[5];
    const derived = crypto.pbkdf2Sync(password, salt, iterations, keyLength, algorithm).toString('hex');
    const a = Buffer.from(derived, 'utf8');
    const b = Buffer.from(originalHash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
};

export const CryptoUtils = {
  getPasswordHash(password) {
    return Pbkdf2.hashPassword(password);
  },
  isPasswordMatch(password, storedHash) {
    return Pbkdf2.verifyPassword(password, storedHash);
  },
};

const PASSWORD_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789*-_=:+|@.';

export function generatePassword() {
  let out = '';
  for (let i = 0; i < 40; i++) {
    out += PASSWORD_CHARSET[crypto.randomInt(0, PASSWORD_CHARSET.length)];
  }
  return out;
}

export function isValidPassword(password) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 40) {
    return false;
  }
  for (const ch of password) {
    if (!PASSWORD_CHARSET.includes(ch)) return false;
  }
  return true;
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function hmacHex(secret, value) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('hex');
}

export function otpVerifier(pepper, challengeId, otp) {
  return hmacHex(pepper, `${challengeId}:${otp}`);
}

export function safeEqualHex(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function generateOtp(length = AUTH_V1.OTP_LENGTH) {
  return crypto.randomInt(0, 10 ** length).toString().padStart(length, '0');
}

export function generateOpaqueToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function pseudonymize(pepper, value) {
  return hmacHex(pepper, value).slice(0, 32);
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

function deriveKey(pepper, info) {
  return Buffer.from(crypto.hkdfSync('sha256', pepper, 'ev-auth-v1', info, 32));
}

export function encryptPayload(pepper, plaintext) {
  const key = deriveKey(pepper, 'idempotency-replay');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function decryptPayload(pepper, encoded) {
  const key = deriveKey(pepper, 'idempotency-replay');
  const raw = Buffer.from(encoded, 'base64url');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

// Native Node 24+ crypto.argon2id (no npm argon2)
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_BYTES = 16;

function argon2Derive(params) {
  if (typeof crypto.argon2 !== 'function') {
    return Promise.reject(new Error('crypto.argon2 is unavailable (requires Node.js >= 24.7)'));
  }
  return new Promise((resolve, reject) => {
    crypto.argon2('argon2id', params, (err, derived) => (err ? reject(err) : resolve(derived)));
  });
}

const b64NoPad = (buf) => buf.toString('base64').replace(/=+$/, '');

export async function hashMpin(mpin) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const tag = await argon2Derive({
    message: Buffer.from(mpin, 'utf8'),
    nonce: salt,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
    memory: MEMORY_KIB,
    passes: PASSES,
  });
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64NoPad(salt)}$${b64NoPad(tag)}`;
}

export async function verifyMpinHash(phc, mpin) {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(
    String(phc || ''),
  );
  if (!match) return false;
  const expected = Buffer.from(match[5], 'base64');
  const actual = await argon2Derive({
    message: Buffer.from(mpin, 'utf8'),
    nonce: Buffer.from(match[4], 'base64'),
    parallelism: Number(match[3]),
    tagLength: expected.length,
    memory: Number(match[1]),
    passes: Number(match[2]),
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function legacyMpinHash(userId, mpin) {
  return crypto.createHash('sha256').update(`${userId}:${mpin}`).digest('hex');
}

export function legacyMpinMatches(userId, mpin, stored) {
  return safeEqualHex(legacyMpinHash(userId, mpin), stored);
}

const COMMON_MPINS = new Set([
  '123456', '654321', '112233', '121212', '123123', '159753', '147258', '258369', '147852', '789456',
  '456123', '123321', '696969', '111222', '101010', '202020', '007007', '369369', '246810', '135790',
  '112211', '121314', '000111', '111000', '999000', '520520', '131313', '212121',
]);

export function isWeakMpin(mpin) {
  if (COMMON_MPINS.has(mpin)) return true;
  const d = [...mpin].map(Number);
  if (d.every((x) => x === d[0])) return true;
  const steps = d.slice(1).map((x, i) => (x - d[i] + 10) % 10);
  if (steps.every((s) => s === 1) || steps.every((s) => s === 9)) return true;
  for (const period of [2, 3]) {
    if (d.length % period === 0 && d.every((x, i) => x === d[i % period])) return true;
  }
  return false;
}
