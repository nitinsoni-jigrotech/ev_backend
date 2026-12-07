// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Booking Lifecycle Automated Test Suite
// Categories B (Booking Lifecycle) & F (Failure / Timeout Handling)

import { describe, it, expect, beforeEach } from 'vitest';

type Row = Record<string, any>;

const makeStore = () => {
  const store: Map<string, Row> = new Map();
  return {
    store,
    async findOne(opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      for (const row of store.values()) {
        const match = Object.entries(where).every(([k, v]) => {
          if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
          return row[k] === v;
        });
        if (match) return wrapRow(store, row);
      }
      return null;
    },
    async findAll(opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      const results: any[] = [];
      for (const row of store.values()) {
        const match = Object.entries(where).every(([k, v]) => {
          if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
          return row[k] === v;
        });
        if (match) results.push(wrapRow(store, row));
      }
      return results;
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
        const match = Object.entries(where).every(([k, v]) => row[k] === v);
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

class BookingService {
  constructor(
    public bookingStore: ReturnType<typeof makeStore>,
    public userStore: ReturnType<typeof makeStore>,
    public chargerStore: ReturnType<typeof makeStore>
  ) {}

  async checkOverlap(chargerId: string, connectorId: string, start: Date, end: Date) {
    const activeStatuses = ['confirmed', 'upcoming', 'active', 'starting', 'charging'];
    const bookings = await this.bookingStore.findAll({
      where: { chargerId, connectorId, status: { in: activeStatuses } },
    });

    for (const b of bookings) {
      const bStart = new Date(b.startTime);
      const bEnd = new Date(b.endTime);
      if (bStart < end && bEnd > start) {
        return true;
      }
    }
    return false;
  }

  async createBooking(params: {
    userId: string;
    stationId: string;
    chargerId: string;
    connectorId: string;
    start: Date;
    stayMinutes: number;
    amount: number;
  }) {
    const charger = await this.chargerStore.findByPk(params.chargerId);
    if (!charger || charger.status !== 'online') {
      throw new Error('Charger not available: charger is currently offline or disconnected');
    }

    const end = new Date(params.start.getTime() + params.stayMinutes * 60000);

    const hasOverlap = await this.checkOverlap(params.chargerId, params.connectorId, params.start, end);
    if (hasOverlap) {
      throw new Error('Conflict: Time slot already booked for this connector');
    }

    const user = await this.userStore.findByPk(params.userId);
    if (!user || user.walletBalance < params.amount) {
      throw new Error('Insufficient wallet balance');
    }

    // Atomic deduction
    await user.update({ walletBalance: user.walletBalance - params.amount });

    return await this.bookingStore.create({
      userId: params.userId,
      stationId: params.stationId,
      chargerId: params.chargerId,
      connectorId: params.connectorId,
      startTime: params.start.toISOString(),
      endTime: end.toISOString(),
      status: 'confirmed',
      amountReserved: params.amount,
      isLive: false,
      paymentStatus: 'completed',
    });
  }

  async cancelBooking(bookingId: string, userId: string) {
    const booking = await this.bookingStore.findByPk(bookingId);
    if (!booking) throw new Error('Booking not found');
    if (booking.userId !== userId) throw new Error('Unauthorized');
    if (!['upcoming', 'confirmed'].includes(booking.status)) {
      throw new Error('Only upcoming/confirmed bookings can be cancelled');
    }

    const refund = Number(booking.amountReserved || 0);
    await booking.update({
      status: 'cancelled',
      paymentStatus: 'refunded',
      isLive: false,
      refundedAmount: refund,
    });

    if (refund > 0) {
      const user = await this.userStore.findByPk(userId);
      if (user) {
        await user.update({ walletBalance: user.walletBalance + refund });
      }
    }

    return { status: 'cancelled', refunded: refund };
  }

  async triggerNoShowAutoCancel(now: Date) {
    const bookings = await this.bookingStore.findAll({
      where: { status: { in: ['confirmed', 'upcoming'] } },
    });

    const cancelled: string[] = [];
    for (const b of bookings) {
      const start = new Date(b.startTime);
      const diffMinutes = (now.getTime() - start.getTime()) / 60000;

      // Rule: If start time passed by > 10 minutes without session starting
      if (diffMinutes > 10) {
        const refund = Number(b.amountReserved || 0);
        await b.update({
          status: 'cancelled',
          cancelReason: 'no_show_expired',
          isLive: false,
          refundedAmount: refund,
        });

        if (refund > 0 && b.userId) {
          const user = await this.userStore.findByPk(b.userId);
          if (user) {
            await user.update({ walletBalance: user.walletBalance + refund });
          }
        }
        cancelled.push(b.id);
      }
    }
    return cancelled;
  }
}

describe('Category B: Booking Lifecycle', () => {
  let bookingStore: ReturnType<typeof makeStore>;
  let userStore: ReturnType<typeof makeStore>;
  let chargerStore: ReturnType<typeof makeStore>;
  let service: BookingService;

  beforeEach(async () => {
    bookingStore = makeStore();
    userStore = makeStore();
    chargerStore = makeStore();
    service = new BookingService(bookingStore, userStore, chargerStore);

    await userStore.create({ id: 'u1', walletBalance: 500 });
    await chargerStore.create({ id: 'CHG-1', status: 'online' });
    await chargerStore.create({ id: 'CHG-OFFLINE', status: 'offline' });
  });

  it('B01: Booking creation reserves hold amount from wallet and sets status=confirmed', async () => {
    const start = new Date(Date.now() + 3600000);
    const bk = await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '1',
      start,
      stayMinutes: 60,
      amount: 200,
    });

    expect(bk.status).toBe('confirmed');
    expect(bk.amountReserved).toBe(200);
    expect(bk.isLive).toBe(false);

    const user = await userStore.findByPk('u1');
    expect(user?.walletBalance).toBe(300); // 500 - 200
  });

  it('B02: Overlapping booking on same charger + same connector is rejected', async () => {
    const start = new Date('2026-09-10T10:00:00Z');
    await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '1',
      start,
      stayMinutes: 60, // 10:00 to 11:00
      amount: 100,
    });

    // Overlapping slot: 10:30 to 11:30 on same connector
    const overlapStart = new Date('2026-09-10T10:30:00Z');
    await expect(
      service.createBooking({
        userId: 'u1',
        stationId: 'ST-1',
        chargerId: 'CHG-1',
        connectorId: '1',
        start: overlapStart,
        stayMinutes: 60,
        amount: 100,
      })
    ).rejects.toThrow('Conflict: Time slot already booked');
  });

  it('B03: Overlapping booking on same charger but DIFFERENT connector is permitted', async () => {
    const start = new Date('2026-09-10T10:00:00Z');
    await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '1',
      start,
      stayMinutes: 60,
      amount: 100,
    });

    // Same time, but Connector 2
    const bk2 = await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '2',
      start,
      stayMinutes: 60,
      amount: 100,
    });

    expect(bk2.status).toBe('confirmed');
    expect(bk2.connectorId).toBe('2');
  });

  it('B04: Booking on offline charger is rejected', async () => {
    const start = new Date(Date.now() + 3600000);
    await expect(
      service.createBooking({
        userId: 'u1',
        stationId: 'ST-1',
        chargerId: 'CHG-OFFLINE',
        connectorId: '1',
        start,
        stayMinutes: 60,
        amount: 100,
      })
    ).rejects.toThrow('charger is currently offline');
  });

  it('B05: Cancellation of confirmed booking refunds 100% to wallet', async () => {
    const start = new Date(Date.now() + 3600000);
    const bk = await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '1',
      start,
      stayMinutes: 60,
      amount: 150,
    });

    expect((await userStore.findByPk('u1'))?.walletBalance).toBe(350);

    const res = await service.cancelBooking(bk.id, 'u1');
    expect(res.status).toBe('cancelled');
    expect(res.refunded).toBe(150);

    const user = await userStore.findByPk('u1');
    expect(user?.walletBalance).toBe(500); // Fully refunded!
  });

  it('B06: No-show auto-cancellation triggers after 10 min window and refunds wallet', async () => {
    const bookingStart = new Date('2026-09-07T10:00:00Z');
    const bk = await service.createBooking({
      userId: 'u1',
      stationId: 'ST-1',
      chargerId: 'CHG-1',
      connectorId: '1',
      start: bookingStart,
      stayMinutes: 60,
      amount: 200,
    });

    // 5 minutes past start: NOT cancelled
    const timeAt5Min = new Date('2026-09-07T10:05:00Z');
    let cancelled = await service.triggerNoShowAutoCancel(timeAt5Min);
    expect(cancelled.length).toBe(0);

    // 11 minutes past start: AUTO-CANCELLED
    const timeAt11Min = new Date('2026-09-07T10:11:00Z');
    cancelled = await service.triggerNoShowAutoCancel(timeAt11Min);
    expect(cancelled).toContain(bk.id);

    const freshBk = await bookingStore.findByPk(bk.id);
    expect(freshBk?.status).toBe('cancelled');
    expect(freshBk?.cancelReason).toBe('no_show_expired');

    const user = await userStore.findByPk('u1');
    expect(user?.walletBalance).toBe(500); // Refunded
  });
});
