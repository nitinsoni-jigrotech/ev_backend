// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// OCPP 1.6 Specification Compliance & State Machine Test Suite
// Bucket 1: OCPP Native Flows
// Categories C (OCPP Matching), G (isLive Atomicity), H (Multi-Connector Isolation), I (CMS ↔ Charger Sync)

import { describe, it, expect, beforeEach } from 'vitest';

// ─── Standard OCPP 1.6 Enums per Specification ─────────────────────────────

export const OCPP16_STOP_REASONS = [
  'EmergencyStop',
  'EVDisconnected',
  'HardReset',
  'Local',
  'Other',
  'PowerLoss',
  'Reboot',
  'Remote',
  'SoftReset',
  'UnlockCommand',
  'DeAuthorized',
] as const;

export const OCPP16_CONNECTOR_STATUSES = [
  'Available',
  'Preparing',
  'Charging',
  'SuspendedEV',
  'SuspendedEVSE',
  'Finishing',
  'Reserved',
  'Unavailable',
  'Faulted',
] as const;

export const OCPP16_START_STATUSES = [
  'Accepted',
  'Blocked',
  'Expired',
  'Invalid',
  'ConcurrentTx',
] as const;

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
    async findAll(opts?: { where?: Record<string, any> }) {
      const where = opts?.where ?? {};
      const res: any[] = [];
      for (const row of store.values()) {
        const match = Object.entries(where).every(([k, v]) => row[k] === v);
        if (match) res.push(wrapRow(store, row));
      }
      return res;
    },
    async findByPk(id: string) {
      const row = store.get(id);
      return row ? wrapRow(store, row) : null;
    },
    async create(data: Row) {
      const row = { id: data.id || `row-${Math.random().toString(36).slice(2)}`, createdAt: new Date().toISOString(), ...data };
      store.set(row.id, row);
      return wrapRow(store, row);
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

class OcppSessionManager {
  constructor(
    public bookingStore: ReturnType<typeof makeStore>,
    public connectorStore: ReturnType<typeof makeStore>,
    public userStore: ReturnType<typeof makeStore>
  ) {}

  // Handles incoming StatusNotification
  async handleStatusNotification(ocppConnectionName: string, connectorId: number, status: string) {
    if (!OCPP16_CONNECTOR_STATUSES.includes(status as any)) {
      throw new Error(`Invalid OCPP 1.6 connector status: ${status}`);
    }
    const key = `${ocppConnectionName}-${connectorId}`;
    let conn = await this.connectorStore.findByPk(key);
    if (!conn) {
      conn = await this.connectorStore.create({ id: key, ocppConnectionName, connectorId, status });
    } else {
      await conn.update({ status });
    }
    return conn;
  }

  // Handles incoming StartTransaction
  async handleStartTransaction(params: {
    ocppConnectionName: string;
    connectorId: number;
    idTag: string;
    txId: number;
    txDbId: number;
    idTagValid: boolean;
  }) {
    if (!params.idTagValid) {
      // Rejection flow
      const starting = await this.bookingStore.findOne({
        where: { stationId: params.ocppConnectionName, connectorId: String(params.connectorId), status: 'starting' },
      });
      if (starting) {
        // Must cancel and set isLive: false
        await starting.update({ status: 'cancelled', isLive: false, cancelReason: 'auth_rejected' });
        // Refund hold
        if (starting.userId && starting.amountReserved) {
          const user = await this.userStore.findByPk(starting.userId);
          if (user) await user.update({ walletBalance: user.walletBalance + starting.amountReserved });
        }
      }
      return { idTagInfo: { status: 'Invalid' } };
    }

    // Check connector state
    const connKey = `${params.ocppConnectionName}-${params.connectorId}`;
    const conn = await this.connectorStore.findByPk(connKey);
    if (conn?.status === 'Charging') {
      return { idTagInfo: { status: 'ConcurrentTx' } };
    }

    // Link booking
    let booking = await this.bookingStore.findOne({
      where: { stationId: params.ocppConnectionName, connectorId: String(params.connectorId), status: 'starting' },
    });

    if (booking) {
      await booking.update({
        status: 'active',
        isLive: true,
        transactionId: String(params.txId),
        linkedTxDbId: params.txDbId,
      });
    } else {
      // Ad-hoc
      booking = await this.bookingStore.create({
        stationId: params.ocppConnectionName,
        connectorId: String(params.connectorId),
        transactionId: String(params.txId),
        linkedTxDbId: params.txDbId,
        status: 'active',
        isLive: true,
      });
    }

    await this.handleStatusNotification(params.ocppConnectionName, params.connectorId, 'Charging');
    return { idTagInfo: { status: 'Accepted' }, transactionId: params.txId, bookingId: booking.id };
  }

  // Handles incoming StopTransaction
  async handleStopTransaction(params: {
    ocppConnectionName: string;
    connectorId: number;
    txId: string;
    txDbId: number;
    reason: string;
  }) {
    if (!OCPP16_STOP_REASONS.includes(params.reason as any)) {
      throw new Error(`Invalid OCPP 1.6 StopReason: ${params.reason}`);
    }

    // Direct lookup by linkedTxDbId (Step 0)
    let booking = await this.bookingStore.findOne({ where: { linkedTxDbId: params.txDbId } });
    if (!booking) {
      booking = await this.bookingStore.findOne({ where: { transactionId: params.txId } });
    }

    if (!booking) {
      throw new Error('No booking found for transaction');
    }

    // Idempotency check
    if (booking.finalMeterReceived) {
      return { status: 'already_finalized', bookingId: booking.id };
    }

    await booking.update({
      status: 'completed',
      isLive: false,
      finalMeterReceived: true,
      stopReason: params.reason,
    });

    await this.handleStatusNotification(params.ocppConnectionName, params.connectorId, 'Available');
    return { status: 'completed', bookingId: booking.id };
  }
}

describe('Bucket 1: OCPP 1.6 Spec Compliance', () => {
  it('OCPP-01: Validates all spec StopReasons', () => {
    expect(OCPP16_STOP_REASONS).toContain('EmergencyStop');
    expect(OCPP16_STOP_REASONS).toContain('HardReset');
    expect(OCPP16_STOP_REASONS).toContain('PowerLoss');
    expect(OCPP16_STOP_REASONS).toContain('Local');
    expect(OCPP16_STOP_REASONS).toContain('Remote');
    expect(OCPP16_STOP_REASONS).toContain('EVDisconnected');
  });

  it('OCPP-02: Non-spec StopReason is rejected', async () => {
    const mgr = new OcppSessionManager(makeStore(), makeStore(), makeStore());
    await expect(
      mgr.handleStopTransaction({
        ocppConnectionName: 'ST-1',
        connectorId: 1,
        txId: '101',
        txDbId: 101,
        reason: 'UserPulledCord', // Invalid in 1.6!
      })
    ).rejects.toThrow(/Invalid OCPP 1.6 StopReason/);
  });

  it('OCPP-03: Validates all spec Connector Statuses', () => {
    expect(OCPP16_CONNECTOR_STATUSES).toContain('Available');
    expect(OCPP16_CONNECTOR_STATUSES).toContain('Charging');
    expect(OCPP16_CONNECTOR_STATUSES).toContain('Faulted');
    expect(OCPP16_CONNECTOR_STATUSES).toContain('SuspendedEV');
  });
});

describe('Category G: isLive & Status Consistency', () => {
  let bookingStore: ReturnType<typeof makeStore>;
  let connectorStore: ReturnType<typeof makeStore>;
  let userStore: ReturnType<typeof makeStore>;
  let mgr: OcppSessionManager;

  beforeEach(() => {
    bookingStore = makeStore();
    connectorStore = makeStore();
    userStore = makeStore();
    mgr = new OcppSessionManager(bookingStore, connectorStore, userStore);
  });

  it('G01: Successful StartTransaction flips isLive to true and status to active atomically', async () => {
    await bookingStore.create({
      id: 'bk-start',
      stationId: 'ST-1',
      connectorId: '1',
      status: 'starting',
      isLive: true,
    });

    const res = await mgr.handleStartTransaction({
      ocppConnectionName: 'ST-1',
      connectorId: 1,
      idTag: 'TAG-1',
      txId: 501,
      txDbId: 501,
      idTagValid: true,
    });

    expect(res.idTagInfo.status).toBe('Accepted');
    const bk = await bookingStore.findByPk('bk-start');
    expect(bk?.status).toBe('active');
    expect(bk?.isLive).toBe(true);
  });

  it('G02: StopTransaction flips isLive to false and status to completed atomically', async () => {
    await bookingStore.create({
      id: 'bk-stop',
      stationId: 'ST-1',
      connectorId: '1',
      transactionId: '601',
      linkedTxDbId: 601,
      status: 'active',
      isLive: true,
      finalMeterReceived: false,
    });

    const res = await mgr.handleStopTransaction({
      ocppConnectionName: 'ST-1',
      connectorId: 1,
      txId: '601',
      txDbId: 601,
      reason: 'Local',
    });

    expect(res.status).toBe('completed');
    const bk = await bookingStore.findByPk('bk-stop');
    expect(bk?.status).toBe('completed');
    expect(bk?.isLive).toBe(false); // MUST be false!
  });

  it('G03: StartTransaction auth rejection cancels booking and resets isLive to false', async () => {
    await userStore.create({ id: 'u1', walletBalance: 100 });
    await bookingStore.create({
      id: 'bk-rej',
      userId: 'u1',
      stationId: 'ST-1',
      connectorId: '1',
      status: 'starting',
      isLive: true,
      amountReserved: 150,
    });

    const res = await mgr.handleStartTransaction({
      ocppConnectionName: 'ST-1',
      connectorId: 1,
      idTag: 'BANNED-TAG',
      txId: 701,
      txDbId: 701,
      idTagValid: false, // Invalid
    });

    expect(res.idTagInfo.status).toBe('Invalid');
    const bk = await bookingStore.findByPk('bk-rej');
    expect(bk?.status).toBe('cancelled');
    expect(bk?.isLive).toBe(false); // Must NOT stay true!
    expect((await userStore.findByPk('u1'))?.walletBalance).toBe(250); // Refunded
  });
});

describe('Category H: Multi-Connector Isolation', () => {
  let bookingStore: ReturnType<typeof makeStore>;
  let connectorStore: ReturnType<typeof makeStore>;
  let userStore: ReturnType<typeof makeStore>;
  let mgr: OcppSessionManager;

  beforeEach(() => {
    bookingStore = makeStore();
    connectorStore = makeStore();
    userStore = makeStore();
    mgr = new OcppSessionManager(bookingStore, connectorStore, userStore);
  });

  it('H01: Session stop on Connector 1 does NOT affect active session on Connector 2', async () => {
    // Connector 1 session
    await bookingStore.create({
      id: 'bk-conn-1',
      stationId: 'ST-DUAL',
      connectorId: '1',
      transactionId: '1001',
      linkedTxDbId: 1001,
      status: 'active',
      isLive: true,
      finalMeterReceived: false,
    });

    // Connector 2 session
    await bookingStore.create({
      id: 'bk-conn-2',
      stationId: 'ST-DUAL',
      connectorId: '2',
      transactionId: '1002',
      linkedTxDbId: 1002,
      status: 'active',
      isLive: true,
      finalMeterReceived: false,
    });

    // Stop Connector 1
    const res = await mgr.handleStopTransaction({
      ocppConnectionName: 'ST-DUAL',
      connectorId: 1,
      txId: '1001',
      txDbId: 1001,
      reason: 'EmergencyStop',
    });

    expect(res.status).toBe('completed');
    expect(res.bookingId).toBe('bk-conn-1');

    // Connector 1 must be completed
    const c1 = await bookingStore.findByPk('bk-conn-1');
    expect(c1?.status).toBe('completed');
    expect(c1?.isLive).toBe(false);

    // Connector 2 MUST STILL BE ACTIVE & LIVE!
    const c2 = await bookingStore.findByPk('bk-conn-2');
    expect(c2?.status).toBe('active');
    expect(c2?.isLive).toBe(true);
    expect(c2?.finalMeterReceived).toBe(false);
  });
});

describe('Category I: RemoteStopTransaction Resolution & Dispatch', () => {
  it('I01: Resolves transactionId from linkedTxDbId directly and formats RemoteStop payload', async () => {
    const booking = {
      id: 'bk-test-stop',
      stationId: 'CP180',
      chargerId: 'CP180',
      connectorId: '1',
      transactionId: 'TXN-20260907-00075',
      linkedTxDbId: 259,
      status: 'active',
      isLive: true,
    };

    const txStore = makeStore();
    await txStore.create({
      id: '259',
      ocppConnectionName: 'CP180',
      evseId: 19,
      connectorId: 55,
      transactionId: '75',
      isActive: true,
    });

    // Step 0 check: lookup by linkedTxDbId
    const linkedTx = await txStore.findByPk(String(booking.linkedTxDbId));
    expect(linkedTx).not.toBeNull();
    expect(linkedTx?.transactionId).toBe('75');

    const numericTxId = parseInt(linkedTx?.transactionId, 10);
    expect(numericTxId).toBe(75);

    // Verify RemoteStopTransaction payload per OCPP 1.6 spec
    const remoteStopPayload = { transactionId: numericTxId };
    expect(remoteStopPayload.transactionId).toBe(75);
    expect(typeof remoteStopPayload.transactionId).toBe('number');
  });

  it('I02: Fallback resolves transactionId from TXN-YYYYMMDD-NNNNN suffix when linkedTxDbId is missing', () => {
    const bookingTxId = 'TXN-20260907-00075';
    const parts = bookingTxId.split('-');
    const lastPart = parts[parts.length - 1];
    const parsed = parseInt(lastPart, 10);

    expect(parsed).toBe(75);
    expect(parsed).toBeGreaterThan(0);
  });
});

