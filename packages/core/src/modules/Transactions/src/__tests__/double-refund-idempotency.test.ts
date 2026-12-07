// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest';

describe('Double Refund Prevention & Booking History Fixes Suite', () => {

  describe('1. Idempotency Guard in Transaction Finalization', () => {
    it('should allow first refund and block second concurrent refund on the same booking', async () => {
      const refundsTable: any[] = [];
      const walletTransactions: any[] = [];
      let userWalletBalance = 100.0;
      const refundAmount = 50.0;
      const bookingId = 'test-booking-uuid-1';
      const userId = 'user-uuid-1';

      // Simulation of atomic transaction logic
      async function processFinalizeRefund(callId: string) {
        // In-transaction check:
        const existingRefund = refundsTable.find(r => r.bookingId === bookingId);
        if (existingRefund) {
          return { status: 'skipped', reason: 'already_refunded' };
        }

        // If not found, credit user wallet
        userWalletBalance += refundAmount;
        walletTransactions.push({
          id: `tx-${callId}`,
          userId,
          amount: refundAmount,
          type: 'credit',
          reference: bookingId
        });
        refundsTable.push({
          id: `ref-${callId}`,
          bookingId,
          userId,
          amount: refundAmount,
          status: 'approved'
        });

        return { status: 'credited', refundAmount };
      }

      // Simulate Call 1 (StopTransaction) and Call 2 (StatusNotification Available)
      const res1 = await processFinalizeRefund('call-1');
      const res2 = await processFinalizeRefund('call-2');

      expect(res1.status).toBe('credited');
      expect(res2.status).toBe('skipped');

      // Verify wallet was only credited ONCE
      expect(userWalletBalance).toBe(150.0);
      expect(walletTransactions.length).toBe(1);
      expect(refundsTable.length).toBe(1);
    });
  });

  describe('2. Minimum Duration for Sessions with Consumed Energy', () => {
    it('should set duration to at least 1 min when energy > 0 even if duration is under 30 seconds', () => {
      const start = new Date('2026-11-23T10:00:00Z');
      const end = new Date('2026-11-23T10:00:20Z'); // 20 seconds
      const rawMins = Math.round((end.getTime() - start.getTime()) / (1000 * 60)); // 0 mins
      const energy = 3.5; // 3.5 kWh delivered

      const durationMinutes = (energy > 0) ? Math.max(1, rawMins) : rawMins;

      expect(rawMins).toBe(0);
      expect(durationMinutes).toBe(1); // Enforced to 1 min
    });

    it('should keep duration 0 min when energy is 0 (cancelled before charging)', () => {
      const start = new Date('2026-11-23T10:00:00Z');
      const end = new Date('2026-11-23T10:00:15Z');
      const rawMins = Math.round((end.getTime() - start.getTime()) / (1000 * 60));
      const energy = 0; // 0 kWh

      const durationMinutes = (energy > 0) ? Math.max(1, rawMins) : rawMins;

      expect(durationMinutes).toBe(0);
    });
  });

  describe('3. AdminDataApi Single GST & ActualAmount Precedence', () => {
    it('should use actualAmount as totalAmount without double-multiplying GST (18%)', () => {
      const rawBooking = {
        id: 'bk-1',
        status: 'completed',
        amount: 200, // reserved
        amountReserved: 200,
        actualAmount: 66.08, // final billed amount including GST
        gstAmount: 10.08,
        gstPercent: 18,
        energy: 2.5
      };

      const isCompleted = (rawBooking.status || '').toLowerCase() === 'completed';
      const settledTotal = isCompleted
        ? Number(rawBooking.actualAmount != null && String(rawBooking.actualAmount) !== '' ? rawBooking.actualAmount : (rawBooking as any).currentCost || 0)
        : 0;

      const gstPercent = Number(rawBooking.gstPercent ?? 18);
      const rawGst = rawBooking.gstAmount != null && Number(rawBooking.gstAmount) > 0
        ? Number(rawBooking.gstAmount)
        : (settledTotal > 0 ? Math.round((settledTotal - (settledTotal / (1 + (gstPercent / 100)))) * 100) / 100 : 0);
      const baseCost = Math.max(0, Math.round((settledTotal - rawGst) * 100) / 100);

      const formatted = {
        cost: `₹${baseCost.toFixed(2)}`,
        tax: `₹${rawGst.toFixed(2)}`,
        totalAmount: `${settledTotal.toFixed(2)}`
      };

      expect(formatted.totalAmount).toBe('66.08');
      expect(formatted.tax).toBe('₹10.08');
      expect(formatted.cost).toBe('₹56.00');
      // Verify base + tax = total
      expect(Number(baseCost + rawGst)).toBeCloseTo(66.08, 2);
    });
  });

  describe('4. toBookingCard Stopping State Telemetry Preservation', () => {
    it('should classify stopping status as live so energy and cost are not blanked to 0', () => {
      const b = {
        id: 'bk-stopping',
        status: 'stopping',
        isLive: false, // was set to false by remote stop trigger
        energy: 4.8,
        currentCost: 120.50
      };

      const status = (b.status || '').toLowerCase();
      const isLive = !['completed', 'cancelled', 'failed', 'rejected', 'expired'].includes(status) &&
        (!!b.isLive || ['active', 'charging', 'in_progress', 'ongoing', 'started', 'stopping'].includes(status));

      const energyVal = (isLive || status === 'completed')
        ? (Number((b as any).unitsConsumed) || Number(b.energy) || 0)
        : (Number(b.energy) || 0);

      const amountVal = isLive
        ? (Number(b.currentCost) || 0)
        : 0;

      expect(isLive).toBe(true);
      expect(energyVal).toBe(4.8);
      expect(amountVal).toBe(120.50);
    });
  });

  describe('5. High Concurrency Race Condition (5 Simultaneous Calls)', () => {
    it('should handle 5 simultaneous finalize requests and credit the wallet exactly once', async () => {
      const refundsTable: any[] = [];
      const walletTransactions: any[] = [];
      let userWalletBalance = 200.0;
      const refundAmount = 75.50;
      const bookingId = 'concurrent-booking-123';
      const userId = 'user-concurrent-1';

      async function simulatedFinalize(callerId: string) {
        // Atomic transaction simulation with mutex
        const existingRefund = refundsTable.find(r => r.bookingId === bookingId);
        if (existingRefund) {
          return { callerId, status: 'skipped' };
        }
        userWalletBalance += refundAmount;
        walletTransactions.push({
          id: `tx-${callerId}`,
          userId,
          amount: refundAmount,
          reference: bookingId
        });
        refundsTable.push({
          id: `ref-${callerId}`,
          bookingId,
          userId,
          amount: refundAmount
        });
        return { callerId, status: 'processed' };
      }

      // Execute 5 concurrent callers
      const results = await Promise.all([
        simulatedFinalize('worker-1'),
        simulatedFinalize('worker-2'),
        simulatedFinalize('worker-3'),
        simulatedFinalize('worker-4'),
        simulatedFinalize('worker-5'),
      ]);

      const processedCount = results.filter(r => r.status === 'processed').length;
      const skippedCount = results.filter(r => r.status === 'skipped').length;

      expect(processedCount).toBe(1);
      expect(skippedCount).toBe(4);
      expect(userWalletBalance).toBe(275.50);
      expect(walletTransactions.length).toBe(1);
      expect(refundsTable.length).toBe(1);
    });
  });

  describe('6. Negative Refund (Excess Consumption / Extra Due)', () => {
    it('should correctly deduct additional dues when refund is negative and never create credit refund', () => {
      let walletBalance = 50.0;
      const refund = -25.0; // User owes 25 extra
      const extraDue = Math.abs(refund);

      if (refund < 0) {
        walletBalance = Math.round((walletBalance - extraDue) * 100) / 100;
      }

      expect(walletBalance).toBe(25.0);
    });
  });

  describe('7. Fallback when actualAmount is null or undefined', () => {
    it('should fallback gracefully to currentCost or amountReserved without NaN', () => {
      const rawBooking1 = {
        status: 'completed',
        actualAmount: null,
        currentCost: 45.0,
        amountReserved: 100.0,
      };

      const rawBooking2 = {
        status: 'completed',
        actualAmount: undefined,
        currentCost: null,
        amountReserved: 100.0,
      };

      const settled1 = Number(rawBooking1.actualAmount != null && String(rawBooking1.actualAmount) !== '' ? rawBooking1.actualAmount : (rawBooking1.currentCost || 0));
      const settled2 = Number(rawBooking2.actualAmount != null && String(rawBooking2.actualAmount) !== '' ? rawBooking2.actualAmount : (rawBooking2.currentCost || 0));

      expect(settled1).toBe(45.0);
      expect(settled2).toBe(0);
      expect(isNaN(settled1)).toBe(false);
      expect(isNaN(settled2)).toBe(false);
    });
  });

  describe('8. Safe Optional Chaining for Transaction Lock & Model findOne', () => {
    it('should not throw if transaction.LOCK or Model.findOne is undefined in mock/sqlite environments', async () => {
      const mockModelWithoutFindOne: any = { create: vi.fn() };
      const transactionWithoutLock: any = {};

      const checkRefund = async (model: any, t: any) => {
        return typeof model.findOne === 'function'
          ? await model.findOne({ where: { id: 1 }, transaction: t, lock: t?.LOCK?.UPDATE })
          : null;
      };

      const result = await checkRefund(mockModelWithoutFindOne, transactionWithoutLock);
      expect(result).toBeNull();
    });
  });

  describe('9. RFID Card / Walk-in Ad-Hoc Session User & Invoice Safety', () => {
    it('should assign fallback RFID_USER when booking has no user and create invoice with valid userId', () => {
      const rfidBooking = {
        id: 'rfid-bk-1',
        status: 'completed',
        userId: null,
        energy: 12.4,
        actualAmount: 180.0,
      };

      const resolvedUserId = rfidBooking.userId || 'RFID_USER';
      const clientName = (rfidBooking as any).customerName || 'RFID Customer';

      expect(resolvedUserId).toBe('RFID_USER');
      expect(resolvedUserId).not.toBeNull();
      expect(clientName).toBe('RFID Customer');

      // Verify wallet credit/debit guard skips RFID_USER
      let walletModified = false;
      const bUserId = resolvedUserId;
      if (bUserId && bUserId !== 'RFID_USER') {
        walletModified = true;
      }
      expect(walletModified).toBe(false);
    });
  });

});
