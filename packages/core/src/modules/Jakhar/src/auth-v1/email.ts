// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { AUTH_V1 } from './constants.js';

// Pragmatic shape check (one "@", a dotted domain, no whitespace). Deliverability is not
// verified: email verification is out of scope for this cutover.
const EMAIL_PATTERN = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** Machine-made addresses that must never count as a real email (see isRealEmail). */
const LEGACY_PLACEHOLDER = /^driver_\d+@citrineos\.com$/i;

/**
 * The one normalization rule for stored emails: trim, then lowercase. Returns null when the
 * result is not a plausible address or is one of our own placeholder addresses.
 */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  if (email.split('@')[0].length > 64) return null;
  if (isPlaceholderEmail(email)) return null;
  return email;
}

export function isPlaceholderEmail(email: string): boolean {
  const lower = email.toLowerCase();
  return lower.endsWith(`@${AUTH_V1.PLACEHOLDER_EMAIL_DOMAIN}`) || LEGACY_PLACEHOLDER.test(lower);
}

/** True only for a stored email a person actually supplied. Null, empty and placeholders are not real. */
export function isRealEmail(email: string | null | undefined): email is string {
  return typeof email === 'string' && email.trim() !== '' && !isPlaceholderEmail(email.trim());
}
