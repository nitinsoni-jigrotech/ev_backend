// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import crypto from 'node:crypto';
import { Errors } from './errors.js';

/**
 * Argon2id via Node's built-in crypto.argon2 (Node >= 24.7; no native dependency).
 * OWASP baseline: 19 MiB memory, 2 passes, parallelism 1. Output is a standard PHC string,
 * so hashes stay verifiable by the `argon2` npm package if we ever switch.
 */
const MEMORY_KIB = 19456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_BYTES = 16;

interface Argon2Params {
  message: Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}

type Argon2Fn = (
  algorithm: 'argon2id',
  params: Argon2Params,
  callback: (err: Error | null, derived: Buffer) => void,
) => void;

function derive(params: Argon2Params): Promise<Buffer> {
  const fn = (crypto as unknown as { argon2?: Argon2Fn }).argon2;
  if (!fn) return Promise.reject(new Error('crypto.argon2 is unavailable (requires Node >= 24.7)'));
  return new Promise((resolve, reject) => {
    fn('argon2id', params, (err, derived) => (err ? reject(err) : resolve(derived)));
  });
}

const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '');

export async function hashMpin(mpin: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const tag = await derive({
    message: Buffer.from(mpin, 'utf8'),
    nonce: salt,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
    memory: MEMORY_KIB,
    passes: PASSES,
  });
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64(salt)}$${b64(tag)}`;
}

export async function verifyMpinHash(phc: string, mpin: string): Promise<boolean> {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc);
  if (!match) return false;
  const expected = Buffer.from(match[5], 'base64');
  const actual = await derive({
    message: Buffer.from(mpin, 'utf8'),
    nonce: Buffer.from(match[4], 'base64'),
    parallelism: Number(match[3]),
    tagLength: expected.length,
    memory: Number(match[1]),
    passes: Number(match[2]),
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** The pre-/v1 scheme ("Users"."mpin"): sha256(`${userId}:${pin}`), 4 digits. Verify-only. */
export function legacyMpinHash(userId: string, mpin: string): string {
  return crypto.createHash('sha256').update(`${userId}:${mpin}`).digest('hex');
}

export function legacyMpinMatches(userId: string, mpin: string, stored: string): boolean {
  const a = Buffer.from(legacyMpinHash(userId, mpin));
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const COMMON = new Set([
  '123456', '654321', '112233', '121212', '123123', '159753', '147258', '258369', '147852', '789456',
  '456123', '123321', '696969', '111222', '101010', '202020', '007007', '369369', '246810', '135790',
  '112211', '121314', '000111', '111000', '999000', '520520', '131313', '212121',
]);

/** Repeated, sequential (asc/desc, wrapping), periodic, or on the common-PIN list. */
export function isWeakMpin(mpin: string): boolean {
  if (COMMON.has(mpin)) return true;
  const d = [...mpin].map(Number);
  if (d.every((x) => x === d[0])) return true;
  const steps = d.slice(1).map((x, i) => (x - d[i] + 10) % 10);
  if (steps.every((s) => s === 1) || steps.every((s) => s === 9)) return true;
  for (const period of [2, 3]) {
    if (d.length % period === 0 && d.every((x, i) => x === d[i % period])) return true;
  }
  return false;
}

/** New PINs (setup / change / reset) must be exactly 6 digits and not weak. */
export function assertAcceptableNewMpin(mpin: unknown): asserts mpin is string {
  if (typeof mpin !== 'string' || !/^\d{6}$/.test(mpin)) throw Errors.validation();
  if (isWeakMpin(mpin)) throw Errors.mpinWeak();
}
