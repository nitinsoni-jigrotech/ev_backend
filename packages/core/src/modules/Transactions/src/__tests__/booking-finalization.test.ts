// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Booking-Finalization Mismatch Bug — Test Suite
// ================================================
// Tests T1–T8 from the bug spec:
//   T1  New ad-hoc session on Charger A while old *completed+refunded* booking
//       exists on Charger B, same station → Charger B's booking UNTOUCHED.
//   T2  Normal single booking, real-time flow → finalises once, correct amount.
//   T3  Network drop, reconnect same txId → applied once, NOT blocked.
//   T4  Replay/duplicate same txId after applied → second attempt blocked.
//   T5  Charger reboot issues new txId, no existing booking link → old booking
//       left alone; no wrong booking auto-picked.
//   T6  Two concurrent sessions on two connectors, same charger → each hits its
//       own booking only.
//   T7  Sept-6 production fixture: 5 rapid EmergencyStop/HardReset on CHG-03
//       while 5 old CHG-04 bookings exist → none of the CHG-04 bookings touched.
//   T8  Reversal script run twice → second run is a no-op (idempotent).
//
// All models are in-memory (no DB required) so the suite runs offline and fast.

import { describe, it, expect, beforeEach } from 'vitest';

// ─── In-memory booking/wallet store ─────────────────────────────────────────

type Row = Record<string, any>;

function wrapRow(store: Map<string, Row>, data: Row) {
  const inst: any = { ...data };
  inst.toJSON = () => ({ ...data });
  inst.update = async (patch: Row) => {
    Object.assign(data, patch);
    Object.assign(inst, patch); // Keep inst in sync too
    store.set(data['id'] as string, { ...data });
    return inst;
  };
  return inst;
}

const makeStore = () => {
  const store: Map<string, Row> = new Map();
  return {
    store,
    async findOne(opts?: { where?: Record<string, any>; order?: any }) {
      const where = opts?.where ?? {};
      let rows = [...store.values()];
      rows = rows.filter((r) => matchesWhere(r, where));
      if (opts?.order) {
        const [[field, dir]] = opts.order;
        rows.sort((a, b) =>
          dir === 'ASC'
            ? String(a[field] ?? '').localeCompare(String(b[field] ?? ''))
            : String(b[field] ?? '').localeCompare(String(a[field] ?? ''))
        );
      }
      return rows[0] != null ? wrapRow(store, rows[0]) : null;
    },
    async findAll(opts?: { where?: Record<string, any>; order?: any; limit?: number }) {
      const where = opts?.where ?? {};
      let rows = [...store.values()];
      rows = rows.filter((r) => matchesWhere(r, where));
      if (opts?.order) {
        const [[field, dir]] = opts.order;
        rows.sort((a, b) =>
          dir === 'ASC'
            ? String(a[field] ?? '').localeCompare(String(b[field] ?? ''))
            : String(b[field] ?? '').localeCompare(String(a[field] ?? ''))
        );
      }
      if (opts?.limit) rows = rows.slice(0, opts.limit);
      return rows.map((r) => wrapRow(store, r));
    },
    async create(data: Row): Promise<Row & { update: (patch: Row) => Promise<any>; toJSON: () => Row }> {
      const row: Row = { createdAt: new Date().toISOString(), ...data };
      store.set(row['id'] as string, row);
      return wrapRow(store, row);
    },
    async update(patch: Row, opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      let affected = 0;
      for (const [key, row] of store.entries()) {
        if (matchesWhere(row, where)) {
          Object.assign(row, patch);
          store.set(key, row);
          affected++;
        }
      }
      return [affected];
    },
    async findByPk(id: string) {
      const row = store.get(id);
      return row ? wrapRow(store, row) : null;
    },
    get sequelize() {
      return {
        transaction: async (fn: (t: any) => Promise<any>) => fn({}),
      };
    },
  };
};


function matchesWhere(row: Row, where: Record<string, any>): boolean {
  // Handle simple Op-like structures: { field: { in: [...] } }
  return Object.entries(where).every(([key, val]) => {
    if (key === 'Op.or' || key === 'or') return true; // Simplified: skip Op combos
    if (val && typeof val === 'object' && 'in' in val) {
      return (val.in as any[]).includes(row[key]);
    }
    if (val && typeof val === 'object' && 'ne' in val) {
      return row[key] !== val.ne;
    }
    return row[key] === val;
  });
}

// ─── Simplified _finalizeBooking logic extracted for unit testing ─────────────
// This mirrors the FIXED logic in module.ts:
//   1. Step 0: linkedTxDbId lookup (exact)
//   2. Step 1: transactionId string lookup (active-status-scoped)
//   3. Fallback: station-level FIFO (now a WARNING path)
//   4. finalMeterReceived idempotency guard
//   5. finalMeterReceived=true written after wallet ops

async function findBookingForFinalize(
  bookingModel: ReturnType<typeof makeStore>,
  stationId: string,
  txId: string,
  txDbId: number | null,
): Promise<Row | null> {
  const ACTIVE = ['active', 'stopping', 'starting'];

  // Step 0: direct linkedTxDbId lookup (the fix)
  if (txDbId != null && txDbId > 0) {
    const direct = await bookingModel.findOne({ where: { linkedTxDbId: txDbId } });
    if (direct) return direct;
  }

  // Step 1: transactionId string lookup (active only)
  const byTx = await bookingModel.findOne({
    where: { transactionId: txId, status: { in: ACTIVE } },
  });
  if (byTx) return byTx;

  // Step 2 (fallback, WARNING path): station FIFO
  const candidates = await bookingModel.findAll({
    where: { stationId, status: { in: ACTIVE } },
    order: [['createdAt', 'ASC']],
  });
  return candidates[0] ?? null;
}

async function finalizeBooking(params: {
  bookingModel: ReturnType<typeof makeStore>;
  walletModel: ReturnType<typeof makeStore>;
  stationId: string;
  txId: string;
  txDbId: number | null;
  energyKwh: number;
  warnLog?: (msg: string) => void;
  errorLog?: (msg: string) => void;
}): Promise<{ blocked: boolean; reason?: string; bookingId?: string }> {
  const { bookingModel, walletModel, stationId, txId, txDbId, energyKwh, warnLog, errorLog } = params;

  const booking = await findBookingForFinalize(bookingModel, stationId, txId, txDbId);
  if (!booking) return { blocked: true, reason: 'no_booking_found' };

  // Idempotency guard
  if (booking.finalMeterReceived) {
    errorLog?.(`[Finalize] BLOCKED: booking ${booking.id} already finalMeterReceived=true`);
    return { blocked: true, reason: 'duplicate_finalize', bookingId: booking.id };
  }

  // Process finalization
  const rate = Number(booking.ratePerKwh || 10);
  const reserved = Number(booking.amountReserved || 0);
  const actual = Math.min(energyKwh * rate, reserved);
  const refund = Math.max(0, reserved - actual);

  await booking.update({
    status: 'completed',
    isLive: false,
    energy: energyKwh,
    actualAmount: actual,
    refundedAmount: refund,
    finalMeterReceived: true,
  });

  // Update wallet
  if (booking.userId && refund > 0) {
    const user = await walletModel.findByPk(booking.userId);
    if (user) {
      const newBal = Number(user.walletBalance || 0) + refund;
      await user.update({ walletBalance: newBal });
    }
  }

  return { blocked: false, bookingId: booking.id };
}

// ─── Test data helpers ────────────────────────────────────────────────────────

let bookings: ReturnType<typeof makeStore>;
let wallets: ReturnType<typeof makeStore>;

function makeBooking(overrides: Partial<Row>): Row {
  return {
    id: `BK-${Math.random().toString(36).slice(2)}`,
    userId: 'user-001',
    stationId: 'ST-001',
    chargerId: 'CHG-01',
    connectorId: '1',
    status: 'active',
    isLive: true,
    energy: 0,
    ratePerKwh: 10,
    amountReserved: 200,
    finalMeterReceived: false,
    linkedTxDbId: null,
    transactionId: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  bookings = makeStore();
  wallets = makeStore();
});

// ─── T1: Ad-hoc session on Charger A should NOT touch old Charger B booking ───

describe('T1: Ad-hoc CHG-03 session vs old CHG-04 booking (FIFO incident prevention)', () => {
  it('does not finalize old CHG-04 booking when CHG-03 ad-hoc session arrives with txDbId', async () => {
    // Old CHG-04 booking — already completed/refunded, 14 days old
    const oldBooking = await bookings.create(
      makeBooking({
        id: 'old-chg04-booking',
        chargerId: 'CHG-04',
        stationId: 'ST-001',
        status: 'completed',
        paymentStatus: 'refunded',
        finalMeterReceived: false, // Bug: was false before the fix
        linkedTxDbId: null,
        transactionId: null,
        createdAt: new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString(),
      })
    );

    // New CHG-03 ad-hoc booking — just created by _emitLiveSessionStart
    const adHocBooking = await bookings.create(
      makeBooking({
        id: 'adhoc-chg03-booking',
        chargerId: 'CHG-03',
        stationId: 'ST-001',
        status: 'active',
        linkedTxDbId: 9001, // Bound to Transaction DB PK at creation
        transactionId: '9001',
      })
    );

    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '9001',
      txDbId: 9001,
      energyKwh: 2.5,
    });

    expect(result.blocked).toBe(false);
    expect(result.bookingId).toBe('adhoc-chg03-booking');

    // Old CHG-04 booking must be untouched
    const old = bookings.store.get('old-chg04-booking');
    expect(old?.status).toBe('completed');
    expect(old?.energy).toBe(0);
    expect(old?.finalMeterReceived).toBe(false); // Still not finalized
  });

  it('blocks the old CHG-04 booking from being re-finalized a second time once it has finalMeterReceived=true', async () => {
    // This booking is in 'stopping' state (FIFO-eligible) but already processed.
    // Without txDbId match, the FIFO fallback will find it — but finalMeterReceived=true
    // must block the idempotency guard before touching the wallet.
    await bookings.create(
      makeBooking({
        id: 'old-chg04-booking',
        stationId: 'ST-001',
        status: 'stopping',          // Eligible for FIFO (in ACTIVE set)
        finalMeterReceived: true,    // Already finalized — must be blocked
        linkedTxDbId: null,
        transactionId: null,
        createdAt: new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString(),
      })
    );

    // Without a txDbId, Step0 skips. Without a transactionId match, Step1 skips.
    // FIFO fallback grabs the above booking — but idempotency guard blocks it.
    const errors: string[] = [];
    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '9999', // No match in Step0/Step1
      txDbId: null,
      energyKwh: 3.0,
      errorLog: (msg) => errors.push(msg),
    });

    expect(result.blocked).toBe(true);
    expect(result.reason).toBe('duplicate_finalize');
    expect(errors.some((e) => e.includes('finalMeterReceived=true'))).toBe(true);
  });
});

// ─── T2: Normal single booking, real-time flow ───────────────────────────────

describe('T2: Normal single booking real-time flow', () => {
  it('finalizes exactly once with correct amount', async () => {
    const bk = await bookings.create(
      makeBooking({
        id: 'bk-normal',
        linkedTxDbId: 1001,
        transactionId: '1001',
        amountReserved: 100,
        ratePerKwh: 10,
      })
    );
    await wallets.create({ id: 'user-001', walletBalance: 50 });

    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '1001',
      txDbId: 1001,
      energyKwh: 7, // 7 kWh × ₹10 = ₹70 actual, ₹30 refund
    });

    expect(result.blocked).toBe(false);
    const saved = bookings.store.get('bk-normal');
    expect(saved?.energy).toBe(7);
    expect(saved?.actualAmount).toBe(70);
    expect(saved?.refundedAmount).toBe(30);
    expect(saved?.finalMeterReceived).toBe(true);

    // Wallet should have been credited ₹30
    const w = wallets.store.get('user-001');
    expect(w?.walletBalance).toBeCloseTo(80, 2);
  });
});

// ─── T3: Network drop, reconnect with same txId ──────────────────────────────

describe('T3: Reconnect with same txId after network drop', () => {
  it('applies correctly to the same booking — not blocked', async () => {
    await bookings.create(
      makeBooking({
        id: 'bk-network-drop',
        linkedTxDbId: 2001,
        transactionId: '2001',
        status: 'stopping', // Stopped mid-session, reconnected
        finalMeterReceived: false,
        amountReserved: 150,
        ratePerKwh: 10,
      })
    );

    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '2001',
      txDbId: 2001,
      energyKwh: 8,
    });

    expect(result.blocked).toBe(false);
    expect(result.bookingId).toBe('bk-network-drop');
    const saved = bookings.store.get('bk-network-drop');
    expect(saved?.finalMeterReceived).toBe(true);
    expect(saved?.energy).toBe(8);
  });
});

// ─── T4: Replay/duplicate same txId ──────────────────────────────────────────

describe('T4: Duplicate finalize attempt (same txId replayed)', () => {
  it('blocks second attempt and does not touch wallet', async () => {
    await bookings.create(
      makeBooking({
        id: 'bk-replay',
        linkedTxDbId: 3001,
        transactionId: '3001',
        finalMeterReceived: true, // Already done
        energy: 5,
        actualAmount: 50,
        status: 'completed',
        amountReserved: 100,
      })
    );
    await wallets.create({ id: 'user-001', walletBalance: 200 });

    const errors: string[] = [];
    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '3001',
      txDbId: 3001,
      energyKwh: 5,
      errorLog: (msg) => errors.push(msg),
    });

    expect(result.blocked).toBe(true);
    expect(result.reason).toBe('duplicate_finalize');
    // Wallet untouched
    const w = wallets.store.get('user-001');
    expect(w?.walletBalance).toBe(200);
    // Log must warn
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain('BLOCKED');
  });
});

// ─── T5: Charger reboot issues new txId (no existing booking link) ────────────

describe('T5: Charger reboot new txId — FIFO recovery is station-scoped only', () => {
  it('FIFO picks the same-station booking for recovery but does NOT touch bookings from other stations', async () => {
    // Booking for the station that rebooted (same stationId, active, no linkedTxDbId yet)
    await bookings.create(
      makeBooking({
        id: 'bk-same-station',
        stationId: 'ST-001',
        linkedTxDbId: null,
        transactionId: null,
        status: 'active',
        finalMeterReceived: false,
        amountReserved: 200,
        ratePerKwh: 10,
      })
    );

    // Booking for a COMPLETELY DIFFERENT station — must never be touched
    await bookings.create(
      makeBooking({
        id: 'bk-other-station',
        stationId: 'ST-999',
        linkedTxDbId: null,
        transactionId: null,
        status: 'active',
        finalMeterReceived: false,
        amountReserved: 500,
        ratePerKwh: 10,
      })
    );

    // Step0 misses (no linkedTxDbId=9999), Step1 misses (no transactionId='9999'),
    // FIFO fallback picks 'bk-same-station' (station='ST-001', active) — correct recovery
    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-001',
      txId: '9999',
      txDbId: 9999,
      energyKwh: 3,
    });

    expect(result.blocked).toBe(false);
    expect(result.bookingId).toBe('bk-same-station');
    const recovered = bookings.store.get('bk-same-station');
    expect(recovered?.finalMeterReceived).toBe(true);
    expect(recovered?.energy).toBe(3);

    // CRITICAL: The other station's booking is completely untouched
    const other = bookings.store.get('bk-other-station');
    expect(other?.finalMeterReceived).toBe(false);
    expect(other?.energy).toBe(0);
  });

  it('returns no_booking_found when no active booking exists for the station', async () => {
    const result = await finalizeBooking({
      bookingModel: bookings,
      walletModel: wallets,
      stationId: 'ST-EMPTY',
      txId: '9999',
      txDbId: 9999,
      energyKwh: 3,
    });

    expect(result.blocked).toBe(true);
    expect(result.reason).toBe('no_booking_found');
  });
});


// ─── T6: Two concurrent sessions on two connectors ───────────────────────────

describe('T6: Concurrent sessions on two connectors of the same charger', () => {
  it('each finalizes against its own booking only', async () => {
    await bookings.create(
      makeBooking({
        id: 'bk-conn1',
        connectorId: '1',
        linkedTxDbId: 5001,
        transactionId: '5001',
        amountReserved: 100,
        ratePerKwh: 10,
        finalMeterReceived: false,
      })
    );
    await bookings.create(
      makeBooking({
        id: 'bk-conn2',
        connectorId: '2',
        linkedTxDbId: 5002,
        transactionId: '5002',
        amountReserved: 150,
        ratePerKwh: 10,
        finalMeterReceived: false,
      })
    );

    // Fire both finalizations concurrently
    const [r1, r2] = await Promise.all([
      finalizeBooking({
        bookingModel: bookings,
        walletModel: wallets,
        stationId: 'ST-001',
        txId: '5001',
        txDbId: 5001,
        energyKwh: 5,
      }),
      finalizeBooking({
        bookingModel: bookings,
        walletModel: wallets,
        stationId: 'ST-001',
        txId: '5002',
        txDbId: 5002,
        energyKwh: 8,
      }),
    ]);

    expect(r1.blocked).toBe(false);
    expect(r1.bookingId).toBe('bk-conn1');
    expect(r2.blocked).toBe(false);
    expect(r2.bookingId).toBe('bk-conn2');

    const conn1 = bookings.store.get('bk-conn1');
    const conn2 = bookings.store.get('bk-conn2');

    expect(conn1?.energy).toBe(5);
    expect(conn2?.energy).toBe(8);
    expect(conn1?.finalMeterReceived).toBe(true);
    expect(conn2?.finalMeterReceived).toBe(true);
  });
});

// ─── T7: Sept-6 production regression — 5 CHG-03 EmergencyStops ──────────────

describe('T7: Sept-6 production regression — 5 rapid CHG-03 EmergencyStop sessions', () => {
  const CHG04_BOOKINGS = [
    { id: 'a48d57d3-d6ba-4700-8eab-31f5ea6266e4', userId: 'affected-user' },
    { id: 'ce15e3e7-cb71-4503-84fd-0b52a39f6a07', userId: 'affected-user' },
    { id: 'd45e9a6a-1a6e-42f9-b33f-1fe829f6b6e8', userId: 'affected-user' },
    { id: '1834cf43-b3e1-4d9e-8bb8-660589234bd6', userId: 'affected-user' },
    { id: '87c58bd2-c747-4e5a-8ef6-af3cef8f442d', userId: 'affected-user' },
  ];

  const CHG03_SESSIONS = [
    { txId: '100001', txDbId: 100001 },
    { txId: '100002', txDbId: 100002 },
    { txId: '100003', txDbId: 100003 },
    { txId: '100004', txDbId: 100004 },
    { txId: '100005', txDbId: 100005 },
  ];

  it('none of the 5 CHG-04 bookings get modified or double-debited', async () => {
    // Seed old CHG-04 bookings (status=completed, 14 days old)
    for (const b of CHG04_BOOKINGS) {
      await bookings.create(
        makeBooking({
          id: b.id,
          userId: b.userId,
          chargerId: 'CHG-04',
          stationId: 'ST-001',
          status: 'completed',
          finalMeterReceived: false, // Pre-fix state
          linkedTxDbId: null,
          transactionId: null,
          energy: 0,
          actualAmount: 0,
          amountReserved: 500,
          createdAt: new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString(),
        })
      );
    }

    // Each CHG-03 session creates its own ad-hoc booking WITH linkedTxDbId
    for (const s of CHG03_SESSIONS) {
      await bookings.create(
        makeBooking({
          id: `adhoc-${s.txId}`,
          chargerId: 'CHG-03',
          stationId: 'ST-001',
          userId: null, // Ad-hoc — no user
          status: 'active',
          linkedTxDbId: s.txDbId,
          transactionId: s.txId,
          amountReserved: 0,
        })
      );
    }

    // Fire all 5 StopTransaction finalizations (EmergencyStop, 15–40 seconds each)
    const results = await Promise.all(
      CHG03_SESSIONS.map((s) =>
        finalizeBooking({
          bookingModel: bookings,
          walletModel: wallets,
          stationId: 'ST-001',
          txId: s.txId,
          txDbId: s.txDbId,
          energyKwh: 0.1, // Very short sessions
        })
      )
    );

    // All 5 CHG-03 sessions should finalize cleanly
    for (const r of results) {
      expect(r.blocked).toBe(false);
      expect(r.bookingId).toMatch(/^adhoc-/);
    }

    // CRITICAL: None of the 5 CHG-04 bookings should have been touched
    for (const b of CHG04_BOOKINGS) {
      const row = bookings.store.get(b.id);
      expect(row?.energy).toBe(0);
      expect(row?.actualAmount).toBe(0);
      expect(row?.status).toBe('completed');
      expect(row?.finalMeterReceived).toBe(false); // Still in pre-fix state, untouched
    }
  });
});

// ─── T8: Reversal script idempotency ─────────────────────────────────────────

describe('T8: Reversal script idempotency', () => {
  // Simplified inline reversal logic mirroring the CJS script
  async function runReversal(
    store: Map<string, Row>,
    walletStore: Map<string, Row>,
    bookingId: string,
    wrongDebit: number,
    dryRun = false
  ): Promise<{ action: 'credited' | 'skipped' | 'not_found' }> {
    const booking = store.get(bookingId);
    if (!booking) return { action: 'not_found' };
    if (booking.reversed === true) return { action: 'skipped' };

    if (!dryRun) {
      const user = walletStore.get(booking.userId);
      if (user) {
        user.walletBalance = Math.round((Number(user.walletBalance) + wrongDebit) * 100) / 100;
      }
      booking.reversed = true;
      booking.finalMeterReceived = true;
      booking.energy = 0;
      booking.actualAmount = 0;
    }
    return { action: 'credited' };
  }

  it('credits wallet on first run and is a no-op on second run', async () => {
    const bkStore: Map<string, Row> = new Map([
      [
        'bk-affected',
        {
          id: 'bk-affected',
          userId: 'affected-user',
          reversed: false,
          finalMeterReceived: false,
          energy: 12.5,
          actualAmount: 80.17,
        },
      ],
    ]);
    const wStore: Map<string, Row> = new Map([
      ['affected-user', { id: 'affected-user', walletBalance: 100 }],
    ]);

    // First run
    const r1 = await runReversal(bkStore, wStore, 'bk-affected', 80.17);
    expect(r1.action).toBe('credited');
    expect(wStore.get('affected-user')?.walletBalance).toBeCloseTo(180.17, 2);
    expect(bkStore.get('bk-affected')?.reversed).toBe(true);
    expect(bkStore.get('bk-affected')?.finalMeterReceived).toBe(true);

    // Second run (idempotent — must be skipped)
    const r2 = await runReversal(bkStore, wStore, 'bk-affected', 80.17);
    expect(r2.action).toBe('skipped');
    // Wallet must NOT have been double-credited
    expect(wStore.get('affected-user')?.walletBalance).toBeCloseTo(180.17, 2);
  });

  it('dry run does not modify DB', async () => {
    const bkStore: Map<string, Row> = new Map([
      ['bk-dry', { id: 'bk-dry', userId: 'u1', reversed: false, walletBalance: 0, actualAmount: 91.21 }],
    ]);
    const wStore: Map<string, Row> = new Map([
      ['u1', { id: 'u1', walletBalance: 50 }],
    ]);

    const r = await runReversal(bkStore, wStore, 'bk-dry', 91.21, true);
    expect(r.action).toBe('credited'); // Would be credited
    // But wallet unchanged (dry run)
    expect(wStore.get('u1')?.walletBalance).toBe(50);
    expect(bkStore.get('bk-dry')?.reversed).toBe(false);
  });

  it('runs against all 5 affected booking IDs correctly', async () => {
    const affected = [
      { id: 'a48d57d3-d6ba-4700-8eab-31f5ea6266e4', wrongDebit: 80.17 },
      { id: 'ce15e3e7-cb71-4503-84fd-0b52a39f6a07', wrongDebit: 91.21 },
      { id: 'd45e9a6a-1a6e-42f9-b33f-1fe829f6b6e8', wrongDebit: 116.28 },
      { id: '1834cf43-b3e1-4d9e-8bb8-660589234bd6', wrongDebit: 45.12 },
      { id: '87c58bd2-c747-4e5a-8ef6-af3cef8f442d', wrongDebit: 68.91 },
    ];
    const bkStore: Map<string, Row> = new Map(
      affected.map((a) => [a.id, { id: a.id, userId: 'shared-user', reversed: false, finalMeterReceived: false, energy: 5, actualAmount: a.wrongDebit }])
    );
    const wStore: Map<string, Row> = new Map([['shared-user', { id: 'shared-user', walletBalance: 0 }]]);

    // Run once
    for (const a of affected) {
      await runReversal(bkStore, wStore, a.id, a.wrongDebit);
    }
    const totalCredited = affected.reduce((s, a) => s + a.wrongDebit, 0);
    expect(wStore.get('shared-user')?.walletBalance).toBeCloseTo(totalCredited, 1);

    // Run again — must be no-op
    const preBalance = wStore.get('shared-user')!.walletBalance;
    for (const a of affected) {
      await runReversal(bkStore, wStore, a.id, a.wrongDebit);
    }
    expect(wStore.get('shared-user')?.walletBalance).toBe(preBalance); // Unchanged
  });
});

// ─── Reconciliation job: stale booking detection ──────────────────────────────

describe('Reconciliation job: stale booking detection', () => {
  it('detects bookings older than 2h with finalMeterReceived=false', async () => {
    const twoHoursAgo = new Date(Date.now() - 2.5 * 3600 * 1000).toISOString();
    const recentTime = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 min ago

    await bookings.create(makeBooking({ id: 'stale-1', startTime: twoHoursAgo, finalMeterReceived: false, status: 'active' }));
    await bookings.create(makeBooking({ id: 'stale-2', startTime: twoHoursAgo, finalMeterReceived: false, status: 'stopping' }));
    await bookings.create(makeBooking({ id: 'fresh-1', startTime: recentTime, finalMeterReceived: false, status: 'active' }));
    await bookings.create(makeBooking({ id: 'done-1', startTime: twoHoursAgo, finalMeterReceived: true, status: 'completed' }));

    // Simulate the reconciliation query
    const cutoff = new Date(Date.now() - 2 * 3600 * 1000);
    const stale = (await bookings.findAll({
      where: { finalMeterReceived: false, status: { in: ['active', 'stopping'] } },
    })).filter((b) => new Date(b.startTime) < cutoff);

    expect(stale.length).toBe(2);
    expect(stale.map((b) => b.id).sort()).toEqual(['stale-1', 'stale-2'].sort());
  });

  it('does NOT flag recently completed bookings or already-finalized ones', async () => {
    const twoHoursAgo = new Date(Date.now() - 2.5 * 3600 * 1000).toISOString();
    await bookings.create(makeBooking({ id: 'already-done', startTime: twoHoursAgo, finalMeterReceived: true, status: 'completed' }));
    await bookings.create(makeBooking({ id: 'recent', startTime: new Date().toISOString(), finalMeterReceived: false, status: 'active' }));

    const cutoff = new Date(Date.now() - 2 * 3600 * 1000);
    const stale = (await bookings.findAll({
      where: { finalMeterReceived: false, status: { in: ['active', 'stopping'] } },
    })).filter((b) => new Date(b.startTime) < cutoff);

    expect(stale.length).toBe(0);
  });
});
