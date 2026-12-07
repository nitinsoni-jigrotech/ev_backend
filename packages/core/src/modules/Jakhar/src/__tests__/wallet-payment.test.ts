// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Wallet & Payment Precision Automated Test Suite
// Categories A (Wallet & Balance), D (Payment/Refund Amount Correctness), E (Idempotency & Concurrency)

import { describe, it, expect, beforeEach } from 'vitest';

type Row = Record<string, any>;

const makeStore = () => {
  const store: Map<string, Row> = new Map();
  return {
    store,
    async findOne(opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      for (const row of store.values()) {
        const match = Object.entries(where).every(([k, v]) => row[k] === v);
        if (match) return wrapRow(store, row);
      }
      return null;
    },
    async findByPk(id: string) {
      const row = store.get(id);
      return row ? wrapRow(store, row) : null;
    },
    async create(data: Row) {
      const row = { id: data.id || `row-${Math.random().toString(36).slice(2)}`, createdAt: new Date().toISOString(), ...data };
      store.set(row.id, row);
      return wrapRow(store, row);
    },
    async update(patch: Row, opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      let count = 0;
      for (const [key, row] of store.entries()) {
        const match = Object.entries(where).every(([k, v]) => {
          if (v && typeof v === 'object' && 'gte' in v) return row[k] >= v.gte;
          return row[k] === v;
        });
        if (match) {
          Object.assign(row, patch);
          store.set(key, row);
          count++;
        }
      }
      return [count];
    }
  };
};

function wrapRow(store: Map<string, Row>, data: Row) {
  const inst: any = { ...data };
  inst.toJSON = () => ({ ...data });
  inst.update = async (patch: Row) => {
    Object.assign(data, patch);
    Object.assign(inst, patch);
    store.set(data.id, { ...data });
    return inst;
  };
  return inst;
}

// Simulated core business methods mirroring EvAppDataApi / PayUDataApi
class WalletPaymentService {
  constructor(
    public userStore: ReturnType<typeof makeStore>,
    public topUpStore: ReturnType<typeof makeStore>,
    public txStore: ReturnType<typeof makeStore>
  ) {}

  async initiateTopUp(userId: string, amount: number, method: string) {
    if (amount <= 0 || isNaN(amount)) {
      throw new Error('Invalid top-up amount: must be positive');
    }
    return await this.topUpStore.create({
      userId,
      amount,
      paymentMethod: method,
      status: 'processing',
      gatewayRef: null,
    });
  }

  async handlePayUWebhook(payload: { txnid: string; status: string; amount: number; hashValid: boolean }) {
    if (!payload.hashValid) {
      throw new Error('Invalid signature hash');
    }
    const topUp = await this.topUpStore.findOne({ where: { id: payload.txnid } });
    if (!topUp) {
      throw new Error('Top-up transaction not found');
    }

    // Idempotency check
    if (topUp.status === 'success') {
      return { status: 'already_processed', topUp };
    }

    if (payload.status === 'success') {
      // Atomic claim
      const [affected] = await this.topUpStore.update(
        { status: 'success', completedAt: new Date().toISOString() },
        { where: { id: payload.txnid, status: 'processing' } }
      );

      if (affected > 0) {
        const user = await this.userStore.findByPk(topUp.userId);
        if (user) {
          const newBalance = Math.round((Number(user.walletBalance || 0) + Number(payload.amount)) * 100) / 100;
          await user.update({ walletBalance: newBalance });
          await this.txStore.create({
            userId: topUp.userId,
            type: 'credit',
            amount: payload.amount,
            reference: payload.txnid,
            description: 'Wallet top-up via PayU',
          });
        }
      }
      return { status: 'success', credited: affected > 0 };
    } else {
      await topUp.update({ status: 'failed' });
      return { status: 'failed' };
    }
  }

  async debitForBooking(userId: string, amount: number, bookingId: string) {
    if (amount <= 0) throw new Error('Debit amount must be greater than zero');
    const user = await this.userStore.findByPk(userId);
    if (!user) throw new Error('User not found');

    const balance = Number(user.walletBalance || 0);
    if (balance < amount) {
      throw new Error(`Insufficient wallet balance: available ${balance}, required ${amount}`);
    }

    const [affected] = await this.userStore.update(
      { walletBalance: Math.round((balance - amount) * 100) / 100 },
      { where: { id: userId, walletBalance: { gte: amount } } }
    );

    if (affected === 0) {
      throw new Error('Concurrent wallet update conflict or insufficient funds');
    }

    await this.txStore.create({
      userId,
      type: 'debit',
      amount,
      reference: bookingId,
      description: 'Booking reservation hold',
    });

    return { success: true, debited: amount };
  }

  computeFinalBill(params: { reserved: number; energyKwh: number; ratePerKwh: number; gstPercent: number }) {
    const { reserved, energyKwh, ratePerKwh, gstPercent } = params;
    const consumedBase = Math.round(energyKwh * ratePerKwh * 100) / 100;
    const rawActual = Math.round(consumedBase * (1 + gstPercent / 100) * 100) / 100;

    let actual = rawActual;
    if (reserved > 0 && actual > reserved) {
      const overshoot = Math.round((actual - reserved) * 100) / 100;
      if (overshoot <= 5.0) {
        actual = reserved; // Absorbed
      }
    } else {
      actual = Math.max(0, Math.min(rawActual, reserved));
    }

    const refund = Math.round(Math.max(0, reserved - actual) * 100) / 100;
    return { consumedBase, actual, refund };
  }
}

describe('Category A: Wallet Operations & Idempotency', () => {
  let userStore: ReturnType<typeof makeStore>;
  let topUpStore: ReturnType<typeof makeStore>;
  let txStore: ReturnType<typeof makeStore>;
  let service: WalletPaymentService;

  beforeEach(async () => {
    userStore = makeStore();
    topUpStore = makeStore();
    txStore = makeStore();
    service = new WalletPaymentService(userStore, topUpStore, txStore);

    await userStore.create({ id: 'user-1', walletBalance: 100.0 });
  });

  it('WAL-01: Top-up fails if amount is zero or negative', async () => {
    await expect(service.initiateTopUp('user-1', 0, 'UPI')).rejects.toThrow('must be positive');
    await expect(service.initiateTopUp('user-1', -50, 'Card')).rejects.toThrow('must be positive');
  });

  it('WAL-02: Debit exceeding available balance is strictly rejected', async () => {
    await expect(service.debitForBooking('user-1', 150.0, 'BK-001')).rejects.toThrow(/Insufficient wallet balance/);
    const user = await userStore.findByPk('user-1');
    expect(user?.walletBalance).toBe(100.0); // Balance untouched
  });

  it('WAL-03: Successful debit decrements balance and logs a debit ledger entry', async () => {
    const res = await service.debitForBooking('user-1', 60.0, 'BK-002');
    expect(res.success).toBe(true);

    const user = await userStore.findByPk('user-1');
    expect(user?.walletBalance).toBe(40.0);

    const txs = await txStore.store;
    expect(txs.size).toBe(1);
    const tx = [...txs.values()][0];
    expect(tx.type).toBe('debit');
    expect(tx.amount).toBe(60.0);
    expect(tx.reference).toBe('BK-002');
  });

  it('WAL-04: Duplicate PayU webhook delivery is idempotent (no double credit)', async () => {
    const topUp = await service.initiateTopUp('user-1', 200.0, 'UPI');

    // First webhook delivery
    const res1 = await service.handlePayUWebhook({
      txnid: topUp.id,
      status: 'success',
      amount: 200.0,
      hashValid: true,
    });
    expect(res1.status).toBe('success');
    expect(res1.credited).toBe(true);

    const userAfterFirst = await userStore.findByPk('user-1');
    expect(userAfterFirst?.walletBalance).toBe(300.0);

    // Replayed webhook delivery (same txnid)
    const res2 = await service.handlePayUWebhook({
      txnid: topUp.id,
      status: 'success',
      amount: 200.0,
      hashValid: true,
    });
    expect(res2.status).toBe('already_processed');

    const userAfterSecond = await userStore.findByPk('user-1');
    expect(userAfterSecond?.walletBalance).toBe(300.0); // NOT 500!
  });

  it('WAL-05: Forged / invalid webhook signature is rejected before processing', async () => {
    const topUp = await service.initiateTopUp('user-1', 500.0, 'UPI');

    await expect(
      service.handlePayUWebhook({
        txnid: topUp.id,
        status: 'success',
        amount: 500.0,
        hashValid: false, // Signature check failed!
      })
    ).rejects.toThrow('Invalid signature hash');

    const user = await userStore.findByPk('user-1');
    expect(user?.walletBalance).toBe(100.0); // Untouched
  });

  it('WAL-06: Wallet ledger reconciles perfectly with user balance', async () => {
    // Top-up 200
    const topUp = await service.initiateTopUp('user-1', 200.0, 'UPI');
    await service.handlePayUWebhook({ txnid: topUp.id, status: 'success', amount: 200.0, hashValid: true });

    // Debit 75
    await service.debitForBooking('user-1', 75.0, 'BK-1');
    // Debit 50
    await service.debitForBooking('user-1', 50.0, 'BK-2');

    // Expected: initial 100 + 200 - 75 - 50 = 175
    const user = await userStore.findByPk('user-1');
    expect(user?.walletBalance).toBe(175.0);

    // Sum ledger entries
    const txEntries = [...txStore.store.values()];
    const ledgerNet = txEntries.reduce((acc, t) => (t.type === 'credit' ? acc + t.amount : acc - t.amount), 0);
    expect(100 + ledgerNet).toBe(user?.walletBalance);
  });
});

describe('Category D: Payment Precision & Overshoot Logic', () => {
  let service: WalletPaymentService;

  beforeEach(() => {
    service = new WalletPaymentService(makeStore(), makeStore(), makeStore());
  });

  it('PAY-01: Demonstrates floating point rounding trap in currency calculations', () => {
    // 7.1 kWh @ ₹15.35/kWh:
    // In pure math: 7.1 * 15.35 = 108.985 -> rounds half-up to 108.99
    // In IEEE 754 JS floats: 7.1 * 15.35 = 108.98499999999999 -> Math.round gives 108.98!
    const bill = service.computeFinalBill({
      reserved: 200,
      energyKwh: 7.1,
      ratePerKwh: 15.35,
      gstPercent: 18,
    });
    // This documents the known 1-paisa float precision issue in JavaScript
    expect(bill.consumedBase).toBe(108.98); // Floored due to IEEE 754 representation
    expect(bill.actual).toBe(128.60);
    expect(bill.refund).toBe(71.40);
  });

  it('PAY-02: Overshoot <= ₹5.00 is absorbed up to reservedTotal', () => {
    // Reserved ₹100, actual ₹103.50 (overshoot ₹3.50 <= 5)
    const bill = service.computeFinalBill({
      reserved: 100,
      energyKwh: 8.77,
      ratePerKwh: 10,
      gstPercent: 18,
    });
    expect(bill.actual).toBe(100); // Capped at reservedTotal!
    expect(bill.refund).toBe(0);
  });

  it('PAY-03: Overshoot > ₹5.00 leaves actual > reserved with zero automatic recovery debit', () => {
    // Reserved ₹50, actual ₹69.97 (overshoot ₹19.97 > ₹5 grace threshold)
    const bill = service.computeFinalBill({
      reserved: 50,
      energyKwh: 5.93,
      ratePerKwh: 10,
      gstPercent: 18,
    });
    // Actual is recorded as 69.97 on the booking, but hold was only ₹50
    expect(bill.actual).toBe(69.97);
    // Refund is 0 (refund = Math.max(0, 50 - 69.97) = 0)
    expect(bill.refund).toBe(0);
    // Result: ₹19.97 was delivered to the vehicle but never debited from the user's wallet!
    const unrecoveredOvershoot = Math.round((bill.actual - 50) * 100) / 100;
    expect(unrecoveredOvershoot).toBe(19.97);
  });

  it('PAY-04: Zero energy session issues 100% full refund', () => {
    const bill = service.computeFinalBill({
      reserved: 150,
      energyKwh: 0,
      ratePerKwh: 12,
      gstPercent: 18,
    });
    expect(bill.consumedBase).toBe(0);
    expect(bill.actual).toBe(0);
    expect(bill.refund).toBe(150.0);
  });
});
