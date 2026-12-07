// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import crypto from 'node:crypto';
import { AUTH_V1 } from './constants.js';

/** Cryptographically secure numeric OTP, zero padded to OTP_LENGTH digits. */
export function generateOtp(): string {
  return crypto.randomInt(0, 10 ** AUTH_V1.OTP_LENGTH).toString().padStart(AUTH_V1.OTP_LENGTH, '0');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hmacHex(secret: string, value: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

/**
 * OTP verifier: HMAC-SHA256(pepper, challengeId:otp). A 6-digit code is brute-forceable
 * offline from a plain hash, so the server-side pepper is what protects a leaked table.
 */
export function otpVerifier(pepper: string, challengeId: string, otp: string): string {
  return hmacHex(pepper, `${challengeId}:${otp}`);
}

/** Constant-time comparison of two hex strings; false on any length mismatch. */
export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/** High-entropy opaque token (refresh / setup). Store only sha256Hex() of it. */
export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Stable short pseudonym for use in Redis keys and logs (never the raw phone/IP). */
export function pseudonymize(pepper: string, value: string): string {
  return hmacHex(pepper, value).slice(0, 32);
}

/** JSON with recursively sorted keys so equal bodies hash equally regardless of key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

function deriveKey(pepper: string, info: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', pepper, 'ev-auth-v1', info, 32));
}

/** AES-256-GCM. Output is base64url(iv | tag | ciphertext). */
export function encryptPayload(pepper: string, plaintext: string): string {
  const key = deriveKey(pepper, 'idempotency-replay');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function decryptPayload(pepper: string, encoded: string): string {
  const key = deriveKey(pepper, 'idempotency-replay');
  const raw = Buffer.from(encoded, 'base64url');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
