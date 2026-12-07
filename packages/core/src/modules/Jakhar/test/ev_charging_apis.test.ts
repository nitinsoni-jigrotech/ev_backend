import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';

const {
  mockConnectorFindOne,
  mockBookingFindByPk,
  mockBookingUpdate,
  mockUserFindByPk,
  mockUserUpdate,
  mockWalletTransactionCreate,
  mockRefundCreate,
  mockTransactionFindOne,
  mockChargerFindByPk,
  mockChargerFindAll,
  mockStationFindByPk,
} = vi.hoisted(() => ({
  mockConnectorFindOne: vi.fn(),
  mockBookingFindByPk: vi.fn(),
  mockBookingUpdate: vi.fn(),
  mockUserFindByPk: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockWalletTransactionCreate: vi.fn(),
  mockRefundCreate: vi.fn(),
  mockTransactionFindOne: vi.fn(),
  mockChargerFindByPk: vi.fn(),
  mockChargerFindAll: vi.fn().mockResolvedValue([{ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true }]),
  mockStationFindByPk: vi.fn(),
}));

vi.mock('../../../dal/layers/sequelize/model/Location/Connector.js', () => ({
  Connector: { findOne: (...args: any[]) => mockConnectorFindOne(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    findByPk: (...args: any[]) => mockBookingFindByPk(...args),
    findOne: vi.fn().mockResolvedValue(null),
    findAll: vi.fn().mockResolvedValue([]),
    update: (...args: any[]) => mockBookingUpdate(...args),
    sequelize: {
      transaction: (cb: any) => cb({ LOCK: { UPDATE: 'UPDATE' } }),
      Transaction: { LOCK: { UPDATE: 'UPDATE' } },
    },
  },
}));
vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    update: (...args: any[]) => mockUserUpdate(...args),
    sequelize: {
      transaction: (cb: any) => cb({ LOCK: { UPDATE: 'UPDATE' } }),
      Transaction: { LOCK: { UPDATE: 'UPDATE' } },
    },
  },
}));
vi.mock('../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: { create: (...args: any[]) => mockWalletTransactionCreate(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/Refund.js', () => ({
  Refund: { create: (...args: any[]) => mockRefundCreate(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/TransactionEvent/Transaction.js', () => ({
  Transaction: { findOne: (...args: any[]) => mockTransactionFindOne(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/Authorization/Authorization.js', () => ({
  Authorization: { upsert: vi.fn().mockImplementation(() => Promise.resolve({})) },
}));
vi.mock('../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: { findByPk: vi.fn().mockResolvedValue({ id: 'veh-1' }) },
}));
vi.mock('../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: {
    findByPk: (...args: any[]) => mockChargerFindByPk(...args),
    findAll: (...args: any[]) => mockChargerFindAll(...args),
    findOne: vi.fn().mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true }),
  },
}));
vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: { findByPk: (...args: any[]) => mockStationFindByPk(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/EvNotification.js', () => ({
  EvNotification: { create: vi.fn().mockResolvedValue({}) },
}));
vi.mock('../../../util/firebase/sendPushNotification.js', () => ({
  sendPushNotification: vi.fn().mockResolvedValue({}),
}));

import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

function fakeReq(body: any = {}, params: any = {}, headers: any = {}): any {
  return { body, params, headers, query: {} };
}

function fakeReply(): any {
  const reply: any = {};
  reply.code = vi.fn().mockReturnValue(reply);
  reply.send = vi.fn().mockImplementation((payload) => payload);
  return reply;
}

function createApi(): EvAppDataApi {
  const api = Object.create(EvAppDataApi.prototype);
  (api as any)._logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  (api as any)._module = {
    sendCall: vi.fn().mockResolvedValue({ status: 'Accepted' }),
    cache: { get: vi.fn().mockResolvedValue(JSON.stringify({ protocol: 'OCPP2.0.1' })) },
  };
  (api as any).getUserId = vi.fn().mockReturnValue('user-1');
  (api as any).broadcastLiveChargingUpdate = vi.fn().mockResolvedValue(undefined);
  (api as any)._verifyChargerConnected = vi.fn().mockResolvedValue(null);
  (api as any)._resolveNumericConnectorId = vi.fn().mockResolvedValue(1);
  (api as any)._resolveOcppConnectionName = vi.fn().mockResolvedValue('ocpp-conn-1');
  (api as any)._resolveOcppProtocol = vi.fn().mockResolvedValue('OCPP2.0.1');
  return api;
}

describe('🔌 EV Charging Control APIs Comprehensive Test Suite', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockBookingUpdate.mockResolvedValue([1]);
    mockUserUpdate.mockResolvedValue([1]);
    mockChargerFindAll.mockResolvedValue([{ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true }]);
    mockUserFindByPk.mockResolvedValue({ id: 'user-1', walletBalance: 500, update: mockUserUpdate });
  });

  afterEach(() => vi.restoreAllMocks());

  describe('1. POST /data/ev/charging/:bookingId/set-limit', () => {
    it('should reject unauthorized user (403)', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-2', // Different user
        amount: 200,
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      const reply = fakeReply();
      const res = await api.setChargingLimit(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(reply.code).toHaveBeenCalledWith(403);
      expect(res.success).toBe(false);
    });

    it('should return 404 if booking does not exist', async () => {
      mockBookingFindByPk.mockResolvedValue(null);
      const reply = fakeReply();
      const res = await api.setChargingLimit(fakeReq({}, { bookingId: 'invalid-id' }), reply);
      expect(reply.code).toHaveBeenCalledWith(404);
      expect(res.success).toBe(false);
    });

    it('should set charging limit successfully and return GlobalResponse envelope', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        amount: 200,
        energy: 10,
        chargerId: 'charger-1',
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockConnectorFindOne.mockResolvedValue({ status: 'Preparing' });

      const reply = fakeReply();
      const res = await api.setChargingLimit(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(res.success).toBe(true);
      expect(res.data.limitApplied).toEqual({ limitAmount: 200, limitKwh: 10 });
    });
  });

  describe('2. POST /data/ev/charging/:bookingId/start', () => {
    it('should reject unauthorized user trying to start charging (403)', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'other-user',
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      const reply = fakeReply();
      const res = await api.startCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(reply.code).toHaveBeenCalledWith(403);
    });

    it('should reject start if payment is incomplete (400)', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        paymentStatus: 'pending',
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      const reply = fakeReply();
      const res = await api.startCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(reply.code).toHaveBeenCalledWith(400);
      expect(res.message).toContain('payment');
    });

    it('should start charging successfully when valid & paid', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        paymentStatus: 'completed',
        status: 'reserved',
        connectorId: '1',
        chargerId: 'charger-1',
        amount: 200,
        energy: 10,
        update: mockBookingUpdate,
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockConnectorFindOne.mockResolvedValue({ status: 'Preparing' });

      const reply = fakeReply();
      const res = await api.startCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      if (!res.success) {
        console.log('Start charging error:', res);
        console.log('Logger error calls:', (api as any)._logger.error.mock.calls);
      }
      expect(res.success).toBe(true);
      expect(mockBookingUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', isLive: true }));
    });
  });

  describe('3. GET /data/ev/charging/:bookingId/live', () => {
    it('should reject unauthorized user from viewing live session (403)', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-other',
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      const reply = fakeReply();
      const res = await api.getLiveCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(reply.code).toHaveBeenCalledWith(403);
    });

    it('should return live telemetry data using unified metrics', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        status: 'active',
        isLive: true,
        unitsConsumed: 5,
        unitsEntitled: 10,
        ratePerKwh: 15,
        startTime: new Date(),
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);

      const reply = fakeReply();
      const res = await api.getLiveCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(res.success).toBe(true);
      expect(res.data.telemetry).toBeDefined();
      expect(res.data.telemetry.isLive).toBe(true);
    });
  });

  describe('4. POST /data/ev/charging/:bookingId/pause', () => {
    it('should pause active charging session and broadcast live update', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        status: 'active',
        isPaused: false,
        chargerId: 'charger-1',
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockTransactionFindOne.mockResolvedValue({ transactionId: 'tx-123' });

      const reply = fakeReply();
      const res = await api.pauseCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(res.success).toBe(true);
      expect(res.data.isPaused).toBe(true);
      expect((api as any).broadcastLiveChargingUpdate).toHaveBeenCalledWith('booking-1');
    });
  });

  describe('5. POST /data/ev/charging/:bookingId/resume', () => {
    it('should resume paused charging session and broadcast live update', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        status: 'active',
        isPaused: true,
        chargerId: 'charger-1',
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });

      const reply = fakeReply();
      const res = await api.resumeCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(res.success).toBe(true);
      expect(res.data.isPaused).toBe(false);
      expect((api as any).broadcastLiveChargingUpdate).toHaveBeenCalledWith('booking-1');
    });
  });

  describe('6. POST /data/ev/charging/:bookingId/stop', () => {
    it('should stop charging session, update booking, and compute refund', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        status: 'active',
        amountReserved: 236, // 200 base + 36 GST (18%)
        gstPercent: 18,
        ratePerKwh: 20,
        sessionCharge: 0,
        convenienceFee: 0,
        chargerId: 'charger-1',
        update: mockBookingUpdate,
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockTransactionFindOne.mockResolvedValue({ transactionId: 'tx-123' });

      const reply = fakeReply();
      const res = await api.stopCharging(fakeReq({ energy: 5 }, { bookingId: 'booking-1' }), reply);
      expect(res.success).toBe(true);
      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'completed', isLive: false }),
        expect.anything()
      );
    });

    it('should cancel booking and process refund if charger rejects start request', async () => {
      const mockBooking = {
        id: 'booking-start-fail',
        userId: 'user-1',
        paymentStatus: 'completed',
        status: 'confirmed',
        connectorId: '1',
        chargerId: 'charger-1',
        amount: 200,
        amountReserved: 200,
        update: mockBookingUpdate,
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      (api as any)._module.sendCall = vi.fn().mockResolvedValue({ status: 'Rejected' });

      const reply = fakeReply();
      const res = await api.startCharging(fakeReq({}, { bookingId: 'booking-start-fail' }), reply);
      expect(reply.code).toHaveBeenCalledWith(400);
      expect(res.success).toBe(false);
      expect(res.message).toContain('Charger rejected the start request');
      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'cancelled' }),
        expect.anything()
      );
    });

    it('should revert status to active and block stop/refund if charger rejects stop request', async () => {
      const mockBooking = {
        id: 'booking-stop-fail',
        userId: 'user-1',
        status: 'active',
        amountReserved: 236,
        gstPercent: 18,
        ratePerKwh: 20,
        chargerId: 'charger-1',
        update: mockBookingUpdate,
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockTransactionFindOne.mockResolvedValue({ transactionId: 'tx-123' });
      (api as any)._module.sendCall = vi.fn().mockResolvedValue({ status: 'Rejected' });

      const reply = fakeReply();
      const res = await api.stopCharging(fakeReq({ energy: 5 }, { bookingId: 'booking-stop-fail' }), reply);
      expect(reply.code).toHaveBeenCalledWith(400);
      expect(res.success).toBe(false);
      expect(res.message).toContain('Unable to stop charging');
      expect(mockBookingUpdate).toHaveBeenCalledWith({ status: 'active', isLive: true });
    });
  });
});
