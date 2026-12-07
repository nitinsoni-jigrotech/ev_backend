import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockBookingFindByPk,
  mockBookingUpdate,
  mockUserFindByPk,
  mockStationFindByPk,
  mockChargerFindByPk,
  mockVehicleFindByPk,
  mockInvoiceFindOne,
  mockRefundFindOne,
  mockConnectorTypeFindByPk,
  mockConnectorTypeFindAll,
} = vi.hoisted(() => ({
  mockBookingFindByPk: vi.fn(),
  mockBookingUpdate: vi.fn(),
  mockUserFindByPk: vi.fn(),
  mockStationFindByPk: vi.fn(),
  mockChargerFindByPk: vi.fn(),
  mockVehicleFindByPk: vi.fn(),
  mockInvoiceFindOne: vi.fn(),
  mockRefundFindOne: vi.fn(),
  mockConnectorTypeFindByPk: vi.fn().mockResolvedValue(null),
  mockConnectorTypeFindAll: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    findByPk: (...args: any[]) => mockBookingFindByPk(...args),
    update: (...args: any[]) => mockBookingUpdate(...args),
    sequelize: {
      transaction: (cb: any) => cb({ LOCK: { UPDATE: 'UPDATE' } }),
    },
  },
}));

vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    update: vi.fn(),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: {
    findByPk: (...args: any[]) => mockStationFindByPk(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: {
    findByPk: (...args: any[]) => mockChargerFindByPk(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: {
    findByPk: (...args: any[]) => mockVehicleFindByPk(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Invoice.js', () => ({
  Invoice: {
    findOne: (...args: any[]) => mockInvoiceFindOne(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Refund.js', () => ({
  Refund: {
    findOne: (...args: any[]) => mockRefundFindOne(...args),
    create: vi.fn(),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/ConnectorType.js', () => ({
  ConnectorType: {
    findByPk: (...args: any[]) => mockConnectorTypeFindByPk(...args),
    findAll: (...args: any[]) => mockConnectorTypeFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: { create: vi.fn() },
}));

vi.mock('../../../dal/layers/sequelize/model/Location/Connector.js', () => ({
  Connector: { findOne: vi.fn(), findAll: vi.fn() },
}));

import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

function createApi(): EvAppDataApi {
  const api = Object.create(EvAppDataApi.prototype);
  (api as any)._logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  (api as any)._module = {
    sendCall: vi.fn().mockResolvedValue({}),
    cache: { get: vi.fn().mockResolvedValue(null) },
  };
  return api;
}

describe('GET /data/ev/bookings/:id/detail Fixes', () => {
  let api: EvAppDataApi;
  let replyObj: any;

  beforeEach(() => {
    vi.clearAllMocks();
    api = createApi();
    replyObj = {
      code: vi.fn().mockReturnThis(),
      send: vi.fn((x) => x),
    };
  });

  it('shows refunded amount and duration 0 when booking is cancelled', async () => {
    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-refund-1',
      toJSON: () => ({
        id: 'bk-refund-1',
        status: 'cancelled',
        amountReserved: 500,
        actualAmount: 0,
        refundedAmount: 0, // legacy row where refundedAmount was 0
        paymentStatus: 'refunded',
        estimatedStayMinutes: 60, // originally reserved for 60 min
        startTime: new Date('2026-10-27T10:00:00Z'),
        endTime: new Date('2026-10-27T11:00:00Z'),
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue(null);
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue({
      id: 'ref-1',
      amount: 500,
      toJSON: () => ({ id: 'ref-1', amount: 500 }),
    });

    const res = await api.getBookingDetail(
      { params: { id: 'bk-refund-1' }, headers: {} } as any,
      replyObj
    );

    // Refund checks
    expect(res.data.invoice.hasRefund).toBe(true);
    expect(res.data.invoice.refundAmountLabel).toBe('₹500.00');
    expect(res.data.invoice.totalAmountLabel).toBe('₹0.00');

    // Duration check: must be 0 for cancelled session!
    const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
    expect(durationStat?.value).toBe('0');
  });

  it('shows refunded amount using amountReserved fallback and duration 0', async () => {
    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-refund-fallback',
      toJSON: () => ({
        id: 'bk-refund-fallback',
        status: 'cancelled',
        amountReserved: 350,
        actualAmount: 0,
        refundedAmount: 0,
        paymentStatus: 'refunded',
        estimatedStayMinutes: 60,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue(null);
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-refund-fallback' }, headers: {} } as any,
      replyObj
    );

    expect(res.data.invoice.hasRefund).toBe(true);
    expect(res.data.invoice.refundAmountLabel).toBe('₹350.00');
    expect(res.data.invoice.totalAmountLabel).toBe('₹0.00');

    const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
    expect(durationStat?.value).toBe('0');
  });

  it('shows connector NAME (e.g. Gun 1) instead of connector type (CCS2)', async () => {
    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-conn-1',
      toJSON: () => ({
        id: 'bk-conn-1',
        status: 'completed',
        chargerId: 'ch-dual',
        connectorId: '1',
        amountReserved: 500,
        actualAmount: 200,
        energy: 10,
        durationMinutes: 25,
        ratePerKwh: 20,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue({
      id: 'ch-dual',
      power: 60,
      connectorType: ['CCS2', 'Type 2'],
      connectors: [
        { connectorId: 1, name: 'Gun 1', type: 'CCS2', maxPower: 60 },
        { connectorId: 2, name: 'Gun 2', type: 'Type 2', maxPower: 22 },
      ],
      toJSON: () => ({
        id: 'ch-dual',
        power: 60,
        connectorType: ['CCS2', 'Type 2'],
        connectors: [
          { connectorId: 1, name: 'Gun 1', type: 'CCS2', maxPower: 60 },
          { connectorId: 2, name: 'Gun 2', type: 'Type 2', maxPower: 22 },
        ],
      }),
    });
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-conn-1' }, headers: {} } as any,
      replyObj
    );

    // Connector summary must show connector NAME, not type "CCS2 Connector"
    expect(res.data.sessionDetails.connectorSummary).toBe('Gun 1 • 60kW Fast Charge');
    expect(res.data.sessionDetails.connectorName).toBe('Gun 1');
    expect(res.data.sessionDetails.connectorType).toBe('CCS2');

    // Duration should reflect completed session duration (25 min)
    const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
    expect(durationStat?.value).toBe('25');
  });

  it('shows custom configured connector NAME (e.g. "A1 Fast Gun") from charger connectors', async () => {
    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-conn-custom',
      toJSON: () => ({
        id: 'bk-conn-custom',
        status: 'completed',
        chargerId: 'ch-custom',
        connectorId: '1',
        amountReserved: 500,
        actualAmount: 200,
        energy: 10,
        ratePerKwh: 20,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue({
      id: 'ch-custom',
      power: 120,
      connectorType: ['CCS2'],
      connectors: [
        { connectorId: 1, name: 'A1 Fast Gun', type: 'CCS2', maxPower: 120 },
      ],
      toJSON: () => ({
        id: 'ch-custom',
        power: 120,
        connectorType: ['CCS2'],
        connectors: [
          { connectorId: 1, name: 'A1 Fast Gun', type: 'CCS2', maxPower: 120 },
        ],
      }),
    });
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-conn-custom' }, headers: {} } as any,
      replyObj
    );

    expect(res.data.sessionDetails.connectorSummary).toBe('A1 Fast Gun • 120kW Fast Charge');
    expect(res.data.sessionDetails.connectorName).toBe('A1 Fast Gun');
  });

  it('shows connector NAME for Gun 2 when connectorId is 2', async () => {
    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-conn-2',
      toJSON: () => ({
        id: 'bk-conn-2',
        status: 'completed',
        chargerId: 'ch-dual',
        connectorId: '2',
        amountReserved: 500,
        actualAmount: 200,
        energy: 10,
        ratePerKwh: 20,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue({
      id: 'ch-dual',
      power: 22,
      connectorType: ['CCS2', 'Type 2'],
      connectors: [
        { connectorId: 1, name: 'Gun 1', type: 'CCS2', maxPower: 60 },
        { connectorId: 2, name: 'Gun 2', type: 'Type 2', maxPower: 22 },
      ],
      toJSON: () => ({
        id: 'ch-dual',
        power: 22,
        connectorType: ['CCS2', 'Type 2'],
        connectors: [
          { connectorId: 1, name: 'Gun 1', type: 'CCS2', maxPower: 60 },
          { connectorId: 2, name: 'Gun 2', type: 'Type 2', maxPower: 22 },
        ],
      }),
    });
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-conn-2' }, headers: {} } as any,
      replyObj
    );

    expect(res.data.sessionDetails.connectorSummary).toBe('Gun 2 • 22kW Fast Charge');
    expect(res.data.sessionDetails.connectorName).toBe('Gun 2');
    expect(res.data.sessionDetails.connectorType).toBe('Type 2');
  });

  it('correctly formats timeLabel, startTime, and endTime for cancelled / rejected session without showing stale 1-hour slot', async () => {
    // Session was booked for 10:00 AM - 11:00 AM (60 min), but was cancelled / rejected at 10:02 AM
    const startTime = new Date('2026-10-28T04:30:00.000Z'); // 10:00 AM IST
    const scheduledEndTime = new Date('2026-10-28T05:30:00.000Z'); // 11:00 AM IST
    const updatedAt = new Date('2026-10-28T04:32:00.000Z'); // 10:02 AM IST

    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-rejected-1',
      toJSON: () => ({
        id: 'bk-rejected-1',
        status: 'cancelled',
        amountReserved: 400,
        actualAmount: 0,
        refundedAmount: 400,
        paymentStatus: 'refunded',
        estimatedStayMinutes: 60,
        startTime,
        endTime: scheduledEndTime,
        updatedAt,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue(null);
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-rejected-1' }, headers: {} } as any,
      replyObj
    );

    expect(res.data.status).toBe('cancelled');
    // Does NOT show the 1-hour scheduled slot (10:00 am - 11:00 am). Shows actual start to cancel time!
    expect(res.data.sessionDetails.startTime).toBe('10:00 am');
    expect(res.data.sessionDetails.endTime).toBe('10:02 am');
    expect(res.data.sessionDetails.timeLabel).toBe('10:00 am - 10:02 am');
  });

  it('formats timeLabel, startTime, and endTime for 0 kW completed session without dropping end time', async () => {
    // Session completed with 0 kW after 30 seconds
    const startTime = new Date('2026-10-28T08:30:00.000Z'); // 02:00 PM IST
    const endTime = new Date('2026-10-28T08:30:30.000Z'); // 02:00:30 PM IST

    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-zero-kw',
      toJSON: () => ({
        id: 'bk-zero-kw',
        status: 'completed',
        energy: 0,
        actualAmount: 0,
        refundedAmount: 500,
        paymentStatus: 'refunded',
        startTime,
        endTime,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue(null);
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-zero-kw' }, headers: {} } as any,
      replyObj
    );

    // Both start and end time are populated and timeLabel contains range
    expect(res.data.sessionDetails.startTime).toBe('02:00 pm');
    expect(res.data.sessionDetails.endTime).toBe('02:00 pm');
    expect(res.data.sessionDetails.timeLabel).toBe('02:00 pm - 02:00 pm');
    const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
    expect(durationStat?.value).toBe('0');
  });

  it('formats timeLabel, startTime, and endTime for normal completed session with duration and time range', async () => {
    // Normal session: 02:00 PM to 02:30 PM, 15 kWh
    const startTime = new Date('2026-10-28T08:30:00.000Z'); // 02:00 PM IST
    const endTime = new Date('2026-10-28T09:00:00.000Z'); // 02:30 PM IST

    mockBookingFindByPk.mockResolvedValue({
      id: 'bk-normal-1',
      toJSON: () => ({
        id: 'bk-normal-1',
        status: 'completed',
        energy: 15,
        durationMinutes: 30,
        actualAmount: 300,
        ratePerKwh: 20,
        paymentStatus: 'completed',
        startTime,
        endTime,
      }),
    });
    mockStationFindByPk.mockResolvedValue(null);
    mockChargerFindByPk.mockResolvedValue(null);
    mockVehicleFindByPk.mockResolvedValue(null);
    mockInvoiceFindOne.mockResolvedValue(null);
    mockRefundFindOne.mockResolvedValue(null);

    const res = await api.getBookingDetail(
      { params: { id: 'bk-normal-1' }, headers: {} } as any,
      replyObj
    );

    expect(res.data.sessionDetails.startTime).toBe('02:00 pm');
    expect(res.data.sessionDetails.endTime).toBe('02:30 pm');
    expect(res.data.sessionDetails.timeLabel).toBe('02:00 pm - 02:30 pm');
    const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
    expect(durationStat?.value).toBe('30');
  });
});
