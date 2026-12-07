// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

export interface NormalizedMobile {
  /** Canonical identity value, e.g. "+919876543210". */
  e164: string;
  /** 10-digit national number, e.g. "9876543210" (the form legacy "Users"."mobile" uses). */
  national: string;
}

/**
 * Accepts the formats users actually type for an Indian mobile number:
 * "9876543210", "+91 98765 43210", "91-9876543210", "09876543210", "0091 9876543210".
 * Returns null for anything that is not a valid 10-digit Indian mobile (starts with 6-9).
 */
export function normalizeIndianMobile(input: string): NormalizedMobile | null {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;

  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return { e164: `+91${digits}`, national: digits };
}

/** Every spelling of this number that legacy code may have stored in "Users"."mobile". */
export function legacyMobileForms(mobile: NormalizedMobile): string[] {
  return [mobile.national, mobile.e164, `91${mobile.national}`];
}
