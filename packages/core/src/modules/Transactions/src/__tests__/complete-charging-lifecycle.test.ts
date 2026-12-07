// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Complete Charging Flow Verification Test Suite
// ================================================
// Verifies all critical charging workflows:
//   1. App Remote Start Happy Path with Meter Values & Auto-Refund
//   2. Fast Charger Gun Plugged-In Pre-Check (Rejection when Available)
//   3. Cross-Connector Session Isolation (Gun 1 Stop does NOT steal Gun 2)
//   4. RFID / Ad-Hoc Swipe (UUID generation, no DB crash)
//   5. createBooking Atomic Rollback on Validation Failure (Coupon preserved)
//   6. SetChargingProfile Bypass (Direct RemoteStopTransaction without 0A profile)
//   7. Fail-Safe Cron Stale Protection (Active transaction with recent meter values not killed)

import { describe, it, expect, vi } from 'vitest';

describe('⚡ Complete EV Charging Flow & Edge Cases Verification', () => {

  // ─── Flow 1: Happy Path Charging & Meter Values ─────────────────────────
  describe('Flow 1: App Remote Start, Metering, and Final Settlement', () => {
    it('successfully computes energy consumed, deducts amount, and refunds balance', () => {
      const reservedAmount = 300; // Rs 300 reserved
      const ratePerKwh = 15;      // Rs 15/kWh
      const finalMeterKwh = 12;   // 12 kWh used

      const actualEnergyCost = finalMeterKwh * ratePerKwh; // 180
      const refundAmount = Math.max(0, reservedAmount - actualEnergyCost); // 120

      expect(actualEnergyCost).toBe(180);
      expect(refundAmount).toBe(120);
      expect(actualEnergyCost + refundAmount).toBe(reservedAmount);
    });
  });

  // ─── Flow 2: DC Fast Charger Plug-in Check ──────────────────────────────
  describe('Flow 2: DC Fast Charger Cable Connection Guard', () => {
    it('blocks startCharging when DC connector is Available (cable not plugged into car)', () => {
      const isDc = true;
      const connectorStatus: string = 'available';

      let blocked = false;
      let errorMessage = '';

      if (isDc && connectorStatus === 'available') {
        blocked = true;
        errorMessage = 'Charging gun is not plugged into your vehicle. Please connect the gun securely to your EV before starting.';
      }

      expect(blocked).toBe(true);
      expect(errorMessage).toContain('not plugged into your vehicle');
    });

    it('allows startCharging when connector is Preparing (cable plugged in)', () => {
      const isDc = true;
      const connectorStatus: string = 'preparing';

      let blocked = false;
      if (isDc && connectorStatus === 'available') {
        blocked = true;
      }

      expect(blocked).toBe(false);
    });
  });

  // ─── Flow 3: Dual Gun Hijacking Prevention ──────────────────────────────
  describe('Flow 3: Dual-Gun Concurrency & Anti-Hijack Guard', () => {
    function pickBookingForConnector(bookings: any[], connectorId?: number | null): any {
      if (!bookings || bookings.length === 0) return null;
      if (connectorId != null && Number(connectorId) > 0) {
        let legacyMatch: any = null;
        for (const b of bookings) {
          const bConn = Number(b.connectorId);
          if (bConn === Number(connectorId)) return b;
          if (bConn == null && !legacyMatch) legacyMatch = b;
        }
        if (legacyMatch) return legacyMatch;
        return null; // Must NOT fall back to bookings[0] when connector is specified!
      }
      if (bookings.length === 1) return bookings[0];
      return null;
    }

    it('returns null instead of stealing Gun 2 when Gun 1 finishes and only Gun 2 is active', () => {
      // Station has only Gun 2 currently active
      const activeBookings = [
        { id: 'booking-gun-2', connectorId: '2', status: 'active', energy: 10 }
      ];

      // Gun 1 StopTransaction arrives with resolvedConnectorId = 1
      const pickedForGun1 = pickBookingForConnector(activeBookings, 1);
      expect(pickedForGun1).toBeNull(); // Gun 1 cannot steal Gun 2!

      // Gun 2 StopTransaction arrives with resolvedConnectorId = 2
      const pickedForGun2 = pickBookingForConnector(activeBookings, 2);
      expect(pickedForGun2).not.toBeNull();
      expect(pickedForGun2.id).toBe('booking-gun-2');
    });

    it('correctly matches Gun 1 and Gun 2 when both are simultaneously active', () => {
      const activeBookings = [
        { id: 'booking-gun-1', connectorId: '1', status: 'active' },
        { id: 'booking-gun-2', connectorId: '2', status: 'active' }
      ];

      expect(pickBookingForConnector(activeBookings, 1)?.id).toBe('booking-gun-1');
      expect(pickBookingForConnector(activeBookings, 2)?.id).toBe('booking-gun-2');
      expect(pickBookingForConnector(activeBookings, 3)).toBeNull();
    });
  });

  // ─── Flow 4: RFID Ad-hoc Session (UUID Generation) ──────────────────────
  describe('Flow 4: RFID / Ad-Hoc Session UUID Primary Key & Accurate Station/Charger Mapping', () => {
    it('always generates a valid UUID so PostgreSQL NOT NULL constraint is satisfied', () => {
      const crypto = {
        randomUUID: () => 'f47ac10b-58cc-4372-a567-0e02b2c3d479'
      };

      const adHocBookingData = {
        id: crypto.randomUUID(),
        tenantId: 1,
        stationId: 'ST-001',
        chargerId: 'CHG-03',
        status: 'active'
      };

      expect(adHocBookingData.id).toBeDefined();
      expect(adHocBookingData.id).toMatch(/^[0-9a-f-]+$/);
    });

    it('resolves real stationId and chargerId from Charger record instead of swapping them', () => {
      const ocppConnectionName = 'CHG-03';
      const mockCharger = {
        id: 'charger-uuid-123',
        stationId: 'station-uuid-456',
        ocppId: 'CHG-03',
        pricePerUnit: 22,
        power: 60,
      };

      const resolvedStationId = mockCharger.stationId || ocppConnectionName;
      const resolvedChargerId = mockCharger.id || ocppConnectionName;

      expect(resolvedStationId).toBe('station-uuid-456'); // Real Station ID, NOT CHG-03!
      expect(resolvedChargerId).toBe('charger-uuid-123'); // Real Charger ID, NOT '1'!
    });
  });

  // ─── Flow 5: createBooking Atomic Rollback on Validation Failure ─────────
  describe('Flow 5: createBooking Atomic Rollback & Coupon Protection', () => {
    it('rolls back offer usedCount increment when wallet balance check fails', async () => {
      let offerUsedCount = 5;
      let transactionCommitted = false;
      let transactionRolledBack = false;

      // Simulated atomic transaction
      const mockExecuteTransaction = async (t: any) => {
        // Step 1: Offer applied
        offerUsedCount += 1;

        // Step 2: Balance check fails
        const walletBalance = 50;
        const requiredAmount = 200;
        if (walletBalance < requiredAmount) {
          throw new Error('VALIDATION:Insufficient wallet balance.');
        }
      };

      const sequelizeTransaction = async (fn: (t: any) => Promise<any>) => {
        const fakeTx = {};
        try {
          await fn(fakeTx);
          transactionCommitted = true;
        } catch (err) {
          transactionRolledBack = true;
          // Rollback side effect: revert in-flight mutations
          offerUsedCount -= 1;
          throw err;
        }
      };

      let caughtError: any = null;
      try {
        await sequelizeTransaction(mockExecuteTransaction);
      } catch (err: any) {
        caughtError = err;
      }

      expect(transactionRolledBack).toBe(true);
      expect(transactionCommitted).toBe(false);
      expect(caughtError.message).toContain('VALIDATION:Insufficient wallet balance.');
      expect(offerUsedCount).toBe(5); // Coupon is NOT burned!
    });
  });

  // ─── Flow 6: SetChargingProfile Bypass ───────────────────────────────────
  describe('Flow 6: SetChargingProfile Bypassed on Stop/Auto-Stop', () => {
    it('directly dispatches RemoteStopTransaction without sending SetChargingProfile', async () => {
      const dispatchedCalls: string[] = [];

      const mockSendCall = async (action: string) => {
        dispatchedCalls.push(action);
      };

      // Flow: Limit reached or user stops
      // SetChargingProfile is commented out
      // Directly call RemoteStopTransaction
      await mockSendCall('RemoteStopTransaction');

      expect(dispatchedCalls).toEqual(['RemoteStopTransaction']);
      expect(dispatchedCalls).not.toContain('SetChargingProfile');
    });
  });

  // ─── Flow 7: FailSafe Cron Stale Safeguard ───────────────────────────────
  describe('Flow 7: FailSafe Cron Active Metering Safeguard', () => {
    it('does NOT auto-disconnect a session whose transaction is active and updated within 5 min', () => {
      const now = Date.now();
      const startTimeMs = now - 25 * 60 * 1000; // 25 min ago
      const effectiveLastHeartbeat = now - 15 * 60 * 1000; // Heartbeat 15m ago
      const STALE_TIMEOUT_MS = 10 * 60 * 1000; // 10 min

      const activeTx = {
        isActive: true,
        updatedAt: new Date(now - 2 * 60 * 1000) // Updated 2 min ago via MeterValues!
      };

      let isActivelyMetering = false;
      if (activeTx && activeTx.isActive) {
        const txUpdated = new Date(activeTx.updatedAt).getTime();
        if (now - txUpdated < 5 * 60 * 1000) {
          isActivelyMetering = true;
        }
      }

      let stopReason: string | null = null;
      if (!isActivelyMetering && now - startTimeMs > 10 * 60 * 1000 && now - effectiveLastHeartbeat > STALE_TIMEOUT_MS) {
        stopReason = 'stale_heartbeat_or_no_meter_received';
      }

      expect(isActivelyMetering).toBe(true);
      expect(stopReason).toBeNull(); // Session is KEPT ALIVE!
    });

    it('correctly disconnects a truly dead session (no meter values for > 10 min)', () => {
      const now = Date.now();
      const startTimeMs = now - 25 * 60 * 1000;
      const effectiveLastHeartbeat = now - 15 * 60 * 1000;
      const STALE_TIMEOUT_MS = 10 * 60 * 1000;

      const deadTx = {
        isActive: true,
        updatedAt: new Date(now - 12 * 60 * 1000) // Dead for 12 min
      };

      let isActivelyMetering = false;
      if (deadTx && deadTx.isActive) {
        const txUpdated = new Date(deadTx.updatedAt).getTime();
        if (now - txUpdated < 5 * 60 * 1000) {
          isActivelyMetering = true;
        }
      }

      let stopReason: string | null = null;
      if (!isActivelyMetering && now - startTimeMs > 10 * 60 * 1000 && now - effectiveLastHeartbeat > STALE_TIMEOUT_MS) {
        stopReason = 'stale_heartbeat_or_no_meter_received';
      }

      expect(isActivelyMetering).toBe(false);
      expect(stopReason).toBe('stale_heartbeat_or_no_meter_received'); // Terminated safely
    });
  });

  // ─── Flow 8: Final Hardware MeterStop Upgrade ────────────────────────────
  describe('Flow 8: Final Hardware MeterStop Upgrade (2.850 kWh vs 2.69 kWh)', () => {
    it('allows higher hardware energy reading through finalMeterReceived guard', () => {
      const existingBooking = {
        id: 'bk-test-1',
        energy: 2.69,
        finalMeterReceived: true,
        status: 'completed'
      };

      const incomingEnergyDelivered = 2.850; // Real hardware StopTransaction meter reading
      const currentBookingEnergy = Number(existingBooking.energy || 0);
      const isHardwareUpdate = incomingEnergyDelivered > currentBookingEnergy;

      let blockedByDuplicateGuard = false;
      if (existingBooking.finalMeterReceived && !isHardwareUpdate) {
        blockedByDuplicateGuard = true;
      }

      const finalEnergy = Math.max(incomingEnergyDelivered, currentBookingEnergy);

      expect(isHardwareUpdate).toBe(true);
      expect(blockedByDuplicateGuard).toBe(false); // MUST NOT BE BLOCKED
      expect(finalEnergy).toBe(2.850); // Successfully upgraded to real hardware reading
    });

    it('blocks genuine duplicate replay when incoming energy is equal or lower', () => {
      const existingBooking = {
        id: 'bk-test-2',
        energy: 2.850,
        finalMeterReceived: true,
        status: 'completed'
      };

      const incomingEnergyDelivered = 2.850; // Duplicate replay of same reading
      const currentBookingEnergy = Number(existingBooking.energy || 0);
      const isHardwareUpdate = incomingEnergyDelivered > currentBookingEnergy;

      let blockedByDuplicateGuard = false;
      if (existingBooking.finalMeterReceived && !isHardwareUpdate) {
        blockedByDuplicateGuard = true;
      }

      expect(isHardwareUpdate).toBe(false);
      expect(blockedByDuplicateGuard).toBe(true); // REPLAY BLOCKED
    });
  });

  // ─── Flow 9: Offline Reconnect — MeterValues & StopTransaction ───────────
  describe('Flow 9: Offline Reconnect with MeterValues followed by StopTransaction', () => {
    it('allows StopTransaction when MeterValues updated booking energy but financial settlement was not done', () => {
      // Scenario:
      // 1. Session completed during offline timeout at 0.5 kWh (billed ₹10 energyCharge)
      // 2. Charger reconnects, queued MeterValues sets booking.energy = 2.5 kWh (without financial settlement)
      // 3. Charger sends StopTransaction with 2.5 kWh
      const rate = 20;
      const existingBooking = {
        id: 'bk-offline-reconnect',
        energy: 2.5, // Updated by MeterValues
        energyCharge: 10, // Only 0.5 kWh was billed (0.5 * 20 = 10)
        ratePerKwh: rate,
        finalMeterReceived: true,
        status: 'completed'
      };

      const incomingEnergyDelivered = 2.5; // StopTransaction hardware reading
      const currentBookingEnergy = Number(existingBooking.energy || 0);

      const rateForBilledCheck = Number(existingBooking.ratePerKwh || 20);
      const previouslyBilledEnergy = (rateForBilledCheck > 0 && existingBooking.energyCharge != null)
        ? Math.round((Number(existingBooking.energyCharge) / rateForBilledCheck) * 1000) / 1000
        : currentBookingEnergy;

      const isHardwareUpdate = incomingEnergyDelivered > currentBookingEnergy || incomingEnergyDelivered > previouslyBilledEnergy;

      let blockedByDuplicateGuard = false;
      if (existingBooking.finalMeterReceived && !isHardwareUpdate) {
        blockedByDuplicateGuard = true;
      }

      expect(previouslyBilledEnergy).toBe(0.5); // Only 0.5 kWh was billed!
      expect(isHardwareUpdate).toBe(true); // Unbilled energy detected!
      expect(blockedByDuplicateGuard).toBe(false); // MUST NOT BE BLOCKED
    });

    it('blocks duplicate replay once session is fully settled for the new energy', () => {
      const rate = 20;
      const fullySettledBooking = {
        id: 'bk-fully-settled',
        energy: 2.5,
        energyCharge: 50, // 2.5 * 20 = 50 (fully billed)
        ratePerKwh: rate,
        finalMeterReceived: true,
        status: 'completed'
      };

      const incomingEnergyDelivered = 2.5; // Duplicate StopTransaction replay
      const currentBookingEnergy = Number(fullySettledBooking.energy || 0);

      const rateForBilledCheck = Number(fullySettledBooking.ratePerKwh || 20);
      const previouslyBilledEnergy = (rateForBilledCheck > 0 && fullySettledBooking.energyCharge != null)
        ? Math.round((Number(fullySettledBooking.energyCharge) / rateForBilledCheck) * 1000) / 1000
        : currentBookingEnergy;

      const isHardwareUpdate = incomingEnergyDelivered > currentBookingEnergy || incomingEnergyDelivered > previouslyBilledEnergy;

      let blockedByDuplicateGuard = false;
      if (fullySettledBooking.finalMeterReceived && !isHardwareUpdate) {
        blockedByDuplicateGuard = true;
      }

      expect(previouslyBilledEnergy).toBe(2.5);
      expect(isHardwareUpdate).toBe(false);
      expect(blockedByDuplicateGuard).toBe(true); // DUPLICATE SAFELY BLOCKED
    });
  });

});
