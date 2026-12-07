import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockBookingFindByPk,
  mockBookingUpdate,
  mockUserFindByPk,
  mockUserUpdate,
  mockStationFindByPk,
  mockChargerFindByPk,
  mockVehicleFindByPk,
  mockInvoiceFindOne,
  mockRefundFindOne,
} = vi.hoisted(() => ({
  mockBookingFindByPk: vi.fn(),
  mockBookingUpdate: vi.fn(),
  mockUserFindByPk: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockStationFindByPk: vi.fn(),
  mockChargerFindByPk: vi.fn(),
  mockVehicleFindByPk: vi.fn(),
  mockInvoiceFindOne: vi.fn(),
  mockRefundFindOne: vi.fn(),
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
    update: (...args: any[]) => mockUserUpdate(...args),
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
    findAll: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Refund.js', () => ({
  Refund: {
    findOne: (...args: any[]) => mockRefundFindOne(...args),
    create: vi.fn(),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: { create: vi.fn() },
}));

vi.mock('../../../dal/layers/sequelize/model/EvNotification.js', () => ({
  EvNotification: { create: vi.fn() },
}));

vi.mock('../../../../util/firebase/sendPushNotification.js', () => ({
  sendPushNotification: vi.fn().mockResolvedValue(true),
}));

vi.mock('sequelize', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    literal: (s: any) => s,
  };
});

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

describe('Complete Charging Rejection & Time Accuracy Test Suite', () => {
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

  describe('1. Charger Rejection Lifecycle', () => {
    it('_handleStartRejection updates booking with endTime=now, durationMinutes=0, and refunded status', async () => {
      const mockBookingInstance = {
        id: 'bk-rej-test',
        update: vi.fn().mockResolvedValue(true),
      };

      const bookingSnapshot = {
        id: 'bk-rej-test',
        userId: 'usr-1',
        amountReserved: 600,
        amount: 600,
        status: 'starting',
        startTime: new Date('2026-10-28T04:30:00.000Z'), // 10:00 AM IST
        endTime: new Date('2026-10-28T05:30:00.000Z'),   // 11:00 AM IST (scheduled 60m slot)
        paymentStatus: 'completed',
      };

      // Call internal rejection handler
      await (api as any)._handleStartRejection(
        mockBookingInstance,
        bookingSnapshot,
        'Charger rejected the start request due to hardware fault.'
      );

      // Verify that booking was updated with endTime and durationMinutes: 0
      expect(mockBookingInstance.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'cancelled',
          isLive: false,
          durationMinutes: 0,
          paymentStatus: 'refunded',
          refundedAmount: 600,
          endTime: expect.any(Date),
        }),
        expect.anything()
      );
    });
  });

  describe('2. Booking Cancellation Lifecycle', () => {
    it('cancelBooking updates booking with endTime=now, durationMinutes=0, and refunded status', async () => {
      const mockBookingInstance = {
        id: 'bk-cancel-test',
        update: vi.fn().mockResolvedValue(true),
        toJSON: () => ({
          id: 'bk-cancel-test',
          userId: 'usr-1',
          amountReserved: 300,
          amount: 300,
          status: 'confirmed',
          startTime: new Date('2026-10-28T06:30:00.000Z'), // 12:00 PM IST
          endTime: new Date('2026-10-28T07:30:00.000Z'),   // 01:00 PM IST
          paymentStatus: 'completed',
        }),
      };

      mockBookingFindByPk.mockResolvedValue(mockBookingInstance);
      mockUserFindByPk.mockResolvedValue({ walletBalance: 1000, update: vi.fn() });

      const req = {
        params: { id: 'bk-cancel-test' },
        headers: { authorization: 'Bearer test' },
      } as any;
      vi.spyOn(api as any, 'getUserId').mockReturnValue('usr-1');

      await api.cancelBooking(req, replyObj);

      expect(mockBookingInstance.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'cancelled',
          isLive: false,
          durationMinutes: 0,
          paymentStatus: 'refunded',
          refundedAmount: 300,
          endTime: expect.any(Date),
        }),
        expect.anything()
      );
    });
  });

  describe('3. GET /data/ev/bookings/:id/detail Time Accuracy Verification', () => {
    it('returns exact rejection time and does not leak 1-hour pre-booked slot on rejection', async () => {
      const slotStartTime = new Date('2026-10-28T04:30:00.000Z'); // 10:00 AM IST
      const slotEndTime = new Date('2026-10-28T05:30:00.000Z');   // 11:00 AM IST (scheduled 60 min slot)
      const rejectedAt = new Date('2026-10-28T04:32:15.000Z');    // 10:02 AM IST

      mockBookingFindByPk.mockResolvedValue({
        id: 'bk-detail-rej',
        toJSON: () => ({
          id: 'bk-detail-rej',
          status: 'cancelled',
          amountReserved: 500,
          actualAmount: 0,
          refundedAmount: 500,
          paymentStatus: 'refunded',
          estimatedStayMinutes: 60,
          startTime: slotStartTime,
          endTime: slotEndTime, // legacy or un-updated DB row
          updatedAt: rejectedAt,
        }),
      });
      mockStationFindByPk.mockResolvedValue(null);
      mockChargerFindByPk.mockResolvedValue(null);
      mockVehicleFindByPk.mockResolvedValue(null);
      mockInvoiceFindOne.mockResolvedValue(null);
      mockRefundFindOne.mockResolvedValue(null);

      const res = await api.getBookingDetail(
        { params: { id: 'bk-detail-rej' }, headers: {} } as any,
        replyObj
      );

      // Verify Session Details time
      expect(res.data.status).toBe('cancelled');
      expect(res.data.sessionDetails.startTime).toBe('10:00 am');
      expect(res.data.sessionDetails.endTime).toBe('10:02 am');
      expect(res.data.sessionDetails.timeLabel).toBe('10:00 am - 10:02 am');

      // Verify Quick Stats
      const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
      const energyStat = res.data.quickStats.find((s: any) => s.label === 'Energy');
      const amountStat = res.data.quickStats.find((s: any) => s.label === 'Amount');

      expect(durationStat?.value).toBe('0');
      expect(energyStat?.value).toBe('0.00');
      expect(amountStat?.value).toBe('₹0');
    });

    it('returns consistent time range for 0 kW completed sessions (< 60s) without missing endTime', async () => {
      const startAt = new Date('2026-10-28T08:00:00.000Z'); // 01:30 PM IST
      const stoppedAt = new Date('2026-10-28T08:00:25.000Z'); // 01:30:25 PM IST (25s later)

      mockBookingFindByPk.mockResolvedValue({
        id: 'bk-detail-0kw',
        toJSON: () => ({
          id: 'bk-detail-0kw',
          status: 'completed',
          energy: 0,
          actualAmount: 0,
          refundedAmount: 400,
          paymentStatus: 'refunded',
          startTime: startAt,
          endTime: stoppedAt,
          updatedAt: stoppedAt,
        }),
      });
      mockStationFindByPk.mockResolvedValue(null);
      mockChargerFindByPk.mockResolvedValue(null);
      mockVehicleFindByPk.mockResolvedValue(null);
      mockInvoiceFindOne.mockResolvedValue(null);
      mockRefundFindOne.mockResolvedValue(null);

      const res = await api.getBookingDetail(
        { params: { id: 'bk-detail-0kw' }, headers: {} } as any,
        replyObj
      );

      // Both start and end time must be present and identical
      expect(res.data.sessionDetails.startTime).toBe('01:30 pm');
      expect(res.data.sessionDetails.endTime).toBe('01:30 pm');
      expect(res.data.sessionDetails.timeLabel).toBe('01:30 pm - 01:30 pm');

      const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
      expect(durationStat?.value).toBe('0');
    });

    it('returns accurate time range and stats for successful normal charging session', async () => {
      const startAt = new Date('2026-10-28T08:00:00.000Z'); // 01:30 PM IST
      const stoppedAt = new Date('2026-10-28T08:45:00.000Z'); // 02:15 PM IST (45m later)

      mockBookingFindByPk.mockResolvedValue({
        id: 'bk-detail-normal',
        toJSON: () => ({
          id: 'bk-detail-normal',
          status: 'completed',
          energy: 22.5,
          durationMinutes: 45,
          actualAmount: 450,
          ratePerKwh: 20,
          paymentStatus: 'completed',
          startTime: startAt,
          endTime: stoppedAt,
        }),
      });
      mockStationFindByPk.mockResolvedValue(null);
      mockChargerFindByPk.mockResolvedValue(null);
      mockVehicleFindByPk.mockResolvedValue(null);
      mockInvoiceFindOne.mockResolvedValue(null);
      mockRefundFindOne.mockResolvedValue(null);

      const res = await api.getBookingDetail(
        { params: { id: 'bk-detail-normal' }, headers: {} } as any,
        replyObj
      );

      expect(res.data.sessionDetails.startTime).toBe('01:30 pm');
      expect(res.data.sessionDetails.endTime).toBe('02:15 pm');
      expect(res.data.sessionDetails.timeLabel).toBe('01:30 pm - 02:15 pm');

      const durationStat = res.data.quickStats.find((s: any) => s.label === 'Duration');
      const energyStat = res.data.quickStats.find((s: any) => s.label === 'Energy');
      const amountStat = res.data.quickStats.find((s: any) => s.label === 'Amount');

      expect(durationStat?.value).toBe('45');
      expect(energyStat?.value).toBe('22.50');
      expect(amountStat?.value).toBe('₹450');
    });
  });
});
