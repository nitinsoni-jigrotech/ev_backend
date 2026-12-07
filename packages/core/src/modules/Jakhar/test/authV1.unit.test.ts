import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  decryptPayload,
  encryptPayload,
  generateOpaqueToken,
  generateOtp,
  otpVerifier,
  safeEqualHex,
} from '../src/auth-v1/crypto.js';
import { parseTestNumbers } from '../src/auth-v1/index.js';
import { assertAcceptableNewMpin, hashMpin, isWeakMpin, legacyMpinHash, legacyMpinMatches, verifyMpinHash } from '../src/auth-v1/mpin.js';
import { legacyMobileForms, normalizeIndianMobile } from '../src/auth-v1/phone.js';
import { AuthRateLimiter, MemoryRateLimitStore } from '../src/auth-v1/rateLimiter.js';
import { AuthError } from '../src/auth-v1/errors.js';
import { accountStatusOf } from '../src/auth-v1/authV1.service.js';

describe('auth-v1 phone normalization', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['91-9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['0091 9876543210', '+919876543210'],
    ['(+91) 9876543210', '+919876543210'],
  ])('accepts %s', (input, e164) => {
    expect(normalizeIndianMobile(input)?.e164).toBe(e164);
  });

  it.each(['12345', '5876543210', '98765432100', '+1 9876543210', 'abcdefghij', '', '+91'])(
    'rejects %s',
    (input) => {
      expect(normalizeIndianMobile(input)).toBeNull();
    },
  );

  it('lists every legacy spelling', () => {
    const m = normalizeIndianMobile('9876543210')!;
    expect(legacyMobileForms(m)).toEqual(['9876543210', '+919876543210', '919876543210']);
  });
});

describe('auth-v1 crypto', () => {
  it('generates 6-digit numeric OTPs', () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  it('binds the verifier to challenge, code and pepper', () => {
    const a = otpVerifier('pepper', 'c1', '123456');
    expect(a).toBe(otpVerifier('pepper', 'c1', '123456'));
    expect(a).not.toBe(otpVerifier('pepper', 'c2', '123456'));
    expect(a).not.toBe(otpVerifier('pepper', 'c1', '123457'));
    expect(a).not.toBe(otpVerifier('other', 'c1', '123456'));
  });

  it('compares in constant time and rejects length mismatches', () => {
    expect(safeEqualHex('abcd', 'abcd')).toBe(true);
    expect(safeEqualHex('abcd', 'abce')).toBe(false);
    expect(safeEqualHex('abcd', 'abcde')).toBe(false);
  });

  it('produces unique opaque tokens', () => {
    expect(generateOpaqueToken()).not.toBe(generateOpaqueToken());
    expect(generateOpaqueToken(48).length).toBeGreaterThanOrEqual(60);
  });

  it('canonicalises JSON regardless of key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe(
      canonicalJson({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }),
    );
  });

  it('round-trips encrypted replay payloads and rejects tampering / wrong key', () => {
    const blob = encryptPayload('pepper', '{"accessToken":"x"}');
    expect(blob).not.toContain('accessToken');
    expect(decryptPayload('pepper', blob)).toBe('{"accessToken":"x"}');
    expect(() => decryptPayload('other', blob)).toThrow();
    const tampered = blob.slice(0, -2) + (blob.endsWith('AA') ? 'BB' : 'AA');
    expect(() => decryptPayload('pepper', tampered)).toThrow();
  });
});

describe('auth-v1 rate limiter', () => {
  const limiter = () => new AuthRateLimiter(new MemoryRateLimitStore(), { failClosed: true });

  it('allows up to max then answers 429 with retryAfter', async () => {
    const l = limiter();
    const rule = [{ key: 'k', windowSeconds: 60, max: 2 }];
    await l.enforce(rule);
    await l.enforce(rule);
    await expect(l.enforce(rule)).rejects.toMatchObject({ statusCode: 429, code: 'AUTH_OTP_RATE_LIMITED' });
    await l.enforce(rule).catch((e: AuthError) => expect(e.retryAfter).toBeGreaterThan(0));
  });

  it('enforces a resend cooldown', async () => {
    const l = limiter();
    await l.cooldown('c', 30);
    await expect(l.cooldown('c', 30)).rejects.toMatchObject({ statusCode: 429 });
  });

  it('fails closed with 503 when the store errors in production mode', async () => {
    const broken = {
      hit: async () => {
        throw new Error('redis down');
      },
      setIfAbsent: async () => {
        throw new Error('redis down');
      },
    };
    const closed = new AuthRateLimiter(broken, { failClosed: true });
    await expect(closed.enforce([{ key: 'k', windowSeconds: 60, max: 5 }])).rejects.toMatchObject({
      statusCode: 503,
      code: 'AUTH_TEMPORARILY_UNAVAILABLE',
    });
    const open = new AuthRateLimiter(broken, { failClosed: false });
    await expect(open.enforce([{ key: 'k', windowSeconds: 60, max: 5 }])).resolves.toBeUndefined();
  });
});

describe('auth-v1 test-number parsing', () => {
  it('parses valid pairs and ignores junk', () => {
    const m = parseTestNumbers('9999999999:123456, 8888888888:654321,bad,1234567890:111111,9999999998:12');
    expect([...m.entries()]).toEqual([
      ['9999999999', '123456'],
      ['8888888888', '654321'],
    ]);
    expect(parseTestNumbers(undefined).size).toBe(0);
  });
});

describe('auth-v1 MPIN primitives', () => {
  it('hashes with Argon2id (PHC), salts per hash, and verifies', async () => {
    const a = await hashMpin('482913');
    const b = await hashMpin('482913');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('482913');
    expect(await verifyMpinHash(a, '482913')).toBe(true);
    expect(await verifyMpinHash(a, '482914')).toBe(false);
    expect(await verifyMpinHash('garbage', '482913')).toBe(false);
  });

  it('verifies the legacy sha256(userId:pin) scheme in constant time', () => {
    const stored = legacyMpinHash('user-1', '4321');
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(legacyMpinMatches('user-1', '4321', stored)).toBe(true);
    expect(legacyMpinMatches('user-1', '4322', stored)).toBe(false);
    expect(legacyMpinMatches('user-2', '4321', stored)).toBe(false);
    expect(legacyMpinMatches('user-1', '4321', 'short')).toBe(false);
  });

  it.each(['000000', '111111', '123456', '654321', '234567', '987654', '567890', '121212', '123123', '112233', '696969'])(
    'flags %s as weak',
    (pin) => expect(isWeakMpin(pin)).toBe(true),
  );

  it.each(['482913', '739104', '805217', '160394', '917235'])('accepts %s', (pin) => {
    expect(isWeakMpin(pin)).toBe(false);
    expect(() => assertAcceptableNewMpin(pin)).not.toThrow();
  });

  it('requires exactly six digits for new PINs', () => {
    for (const bad of ['1234', '12345', '1234567', 'abcdef', '', undefined, 482913]) {
      expect(() => assertAcceptableNewMpin(bad)).toThrow();
    }
    expect(() => assertAcceptableNewMpin('123456')).toThrow(/stronger MPIN/);
  });
});

describe('auth-v1 accountStatusOf completeness rules', () => {
  it('returns ACTIVE only when name, real email, and MPIN are set on an allowed account', () => {
    expect(
      accountStatusOf({
        name: 'John Doe',
        email: 'john@example.com',
        mpinSet: true,
        status: 'Active',
      }),
    ).toBe('ACTIVE');
  });

  it('returns PENDING_SETUP when name is null, empty or whitespace', () => {
    expect(accountStatusOf({ name: null, email: 'john@example.com', mpinSet: true, status: 'Active' })).toBe('PENDING_SETUP');
    expect(accountStatusOf({ name: '', email: 'john@example.com', mpinSet: true, status: 'Active' })).toBe('PENDING_SETUP');
    expect(accountStatusOf({ name: '   ', email: 'john@example.com', mpinSet: true, status: 'Active' })).toBe('PENDING_SETUP');
  });

  it('returns PENDING_SETUP when email is missing or placeholder', () => {
    expect(accountStatusOf({ name: 'John', email: null, mpinSet: true, status: 'Active' })).toBe('PENDING_SETUP');
    expect(accountStatusOf({ name: 'John', email: 'x@phone-login.invalid', mpinSet: true, status: 'Active' })).toBe('PENDING_SETUP');
  });

  it('returns PENDING_SETUP when MPIN is not set', () => {
    expect(accountStatusOf({ name: 'John', email: 'john@example.com', mpinSet: false, status: 'Active' })).toBe('PENDING_SETUP');
  });

  it('returns LOCKED or DISABLED for blocked/deleted statuses', () => {
    expect(accountStatusOf({ name: 'John', email: 'john@example.com', mpinSet: true, status: 'Blocked' })).toBe('LOCKED');
    expect(accountStatusOf({ name: 'John', email: 'john@example.com', mpinSet: true, status: 'Deleted' })).toBe('DISABLED');
  });
});

