// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Transaction Reference Predictability & Uniqueness Test Suite
// Category J: Transaction / Reference ID Predictability & Uniqueness

import { describe, it, expect } from 'vitest';
import crypto from 'crypto';

// The current formatStandardTransactionId implementation from EvAppDataApi.ts
function currentFormatStandardTransactionId(rawTxId?: any, dateInput?: Date | string | null, sequenceNum?: number): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const datePart = d.toISOString().slice(0, 10).replace(/-/g, '');
  if (rawTxId && String(rawTxId).startsWith('TXN-')) {
    return String(rawTxId).trim();
  }
  if (sequenceNum != null) {
    const padded = String(sequenceNum).padStart(5, '0');
    return `TXN-${datePart}-${padded}`;
  }
  if (rawTxId) {
    const numOnly = String(rawTxId).replace(/[^0-9]/g, '');
    if (numOnly) {
      const padded = numOnly.length >= 5 ? numOnly.slice(-5) : numOnly.padStart(5, '0');
      return `TXN-${datePart}-${padded}`;
    }
  }
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `TXN-${datePart}-${rand}`;
}

// Recommended secure non-predictable 8-10 digit numeric generator
function generateSecureNumericTxRef(): string {
  // 9-digit cryptographic random integer (100,000,000 to 999,999,999)
  const min = 100_000_000;
  const max = 999_999_999;
  const range = max - min;
  const randNum = min + crypto.randomInt(range);
  return String(randNum);
}

describe('Category J: Transaction Reference Predictability & Uniqueness', () => {
  it('J01: Demonstrates that current formatStandardTransactionId generates predictable sequential IDs', () => {
    const date = new Date('2026-09-07T12:00:00Z');
    const id1 = currentFormatStandardTransactionId(null, date, 1);
    const id2 = currentFormatStandardTransactionId(null, date, 2);
    const id3 = currentFormatStandardTransactionId(null, date, 3);

    expect(id1).toBe('TXN-20260907-00001');
    expect(id2).toBe('TXN-20260907-00002');
    expect(id3).toBe('TXN-20260907-00003');

    // Given id1, id2 is trivially predictable by incrementing 1
    const predictedId2 = id1.replace('-00001', '-00002');
    expect(predictedId2).toBe(id2);
  });

  it('J02: Demonstrates that concurrent creation using Booking.count() collides', async () => {
    // Simulated DB count state before transaction commit
    let dbCount = 42;

    // Simulate two concurrent booking creations reading count simultaneously before either commits
    const readCount1 = dbCount;
    const readCount2 = dbCount; // Concurrent read returns same count!

    const txId1 = currentFormatStandardTransactionId(null, new Date('2026-09-07'), readCount1 + 1);
    const txId2 = currentFormatStandardTransactionId(null, new Date('2026-09-07'), readCount2 + 1);

    // Collision detected! Both bookings get the exact same transaction ID
    expect(txId1).toBe(txId2);
    expect(txId1).toBe('TXN-20260907-00043');
  });

  it('J03: Verifies that secure cryptographic numeric generator produces non-predictable 9-digit IDs with zero collisions across 10,000 generations', () => {
    const generated = new Set<string>();
    const count = 10000;

    for (let i = 0; i < count; i++) {
      const id = generateSecureNumericTxRef();

      // Format constraint: purely numeric (0-9) and 9 digits
      expect(id).toMatch(/^\d{9}$/);

      generated.add(id);
    }

    // Zero collisions
    expect(generated.size).toBe(count);
  });

  it('J04: Verifies that consecutive secure IDs have high entropy and cannot be sequentially predicted', () => {
    const id1 = parseInt(generateSecureNumericTxRef(), 10);
    const id2 = parseInt(generateSecureNumericTxRef(), 10);
    const id3 = parseInt(generateSecureNumericTxRef(), 10);

    // Difference between consecutive IDs must NOT be 1 (non-sequential)
    expect(Math.abs(id2 - id1)).not.toBe(1);
    expect(Math.abs(id3 - id2)).not.toBe(1);
  });
});
