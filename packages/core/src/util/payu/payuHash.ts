// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * PayU Payment Gateway — Hash Utilities (Server-side only)
 * ──────────────────────────────────────────────────────────
 * All hash computation happens exclusively on the server.
 * Never expose SALT to the browser/frontend.
 *
 * Request Hash Formula (PayU docs §4.2):
 *   sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT)
 *
 * Response Verification (Reverse Hash) Formula (PayU docs §4.3):
 *   sha512(SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
 */

import crypto from 'crypto';

/** SHA-512 lowercase hex digest */
function sha512(input: string): string {
  return crypto.createHash('sha512').update(input).digest('hex');
}

export interface PayURequestHashParams {
  key: string;
  txnid: string;
  amount: string; // must be a string like "100.00"
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
  salt: string;
}

/**
 * Generates the SHA-512 hash for a PayU payment request.
 * Used when initiating a payment → sent to frontend as part of form params.
 */
export function generatePayURequestHash(params: PayURequestHashParams): string {
  const {
    key,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1 = '',
    udf2 = '',
    udf3 = '',
    udf4 = '',
    udf5 = '',
    salt,
  } = params;

  // PayU formula: key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT
  const hashString = `${key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${salt}`;
  return sha512(hashString);
}

export interface PayUResponseHashVerifyParams {
  salt: string;
  status: string;
  udf5?: string;
  udf4?: string;
  udf3?: string;
  udf2?: string;
  udf1?: string;
  email: string;
  firstname: string;
  productinfo: string;
  amount: string;
  txnid: string;
  key: string;
}

/**
 * Verifies the hash on PayU's response (success/failure redirect or S2S webhook).
 *
 * Returns true if the computed hash matches the one PayU sent.
 * ALWAYS verify before trusting any PayU response.
 *
 * @param receivedHash - The `hash` field from PayU's POST body
 * @param params - All the fields needed to recompute the hash
 */
export function verifyPayUResponseHash(
  receivedHash: string,
  params: PayUResponseHashVerifyParams,
): boolean {
  const {
    salt,
    status,
    udf5 = '',
    udf4 = '',
    udf3 = '',
    udf2 = '',
    udf1 = '',
    email,
    firstname,
    productinfo,
    amount,
    txnid,
    key,
  } = params;

  // Reverse hash formula: SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
  const hashString = `${salt}|${status}||||||${udf5}|${udf4}|${udf3}|${udf2}|${udf1}|${email}|${firstname}|${productinfo}|${amount}|${txnid}|${key}`;
  const computed = sha512(hashString);

  // Constant-time comparison to prevent timing attacks
  if (computed.length !== receivedHash.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(computed, 'hex'),
    Buffer.from(receivedHash.toLowerCase(), 'hex'),
  );
}

/**
 * Maps PayU status strings to our internal WalletTopUp status values.
 *
 * PayU statuses:
 *   "success"   → wallet credited  (WalletTopUpStatus.Success)
 *   "failure"   → payment failed   (WalletTopUpStatus.Failed)
 *   "pending"   → NEFT/RTGS, await (WalletTopUpStatus.Pending)
 *   "userCancelled" → treat as failed
 */
export function mapPayUStatusToTopUp(payuStatus: string): 'success' | 'failed' | 'pending' {
  const s = payuStatus?.toLowerCase() || '';
  if (s === 'success') return 'success';
  if (s === 'pending' || s === 'not found' || s === 'not_found' || s === 'notfound') return 'pending';
  // failure, usercancelled, dropped, bounced, etc. → failed
  return 'failed';
}
