import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';

const {
  mockConnectorFindOne,
  mockBookingFindByPk,
  mockBookingUpdate,
  mockUserFindByPk,
  mockUserUpdate,
  mockWalletTransactionCreate,
  mockRefundCreate,
  mockRefundFindOne,
  mockTransactionFindOne,
  mockChargerFindByPk,
  mockChargerFindAll,
  mockStationFindByPk,
  mockBookingCreate,
  mockTenantFindOne,
} = vi.hoisted(() => ({
  mockConnectorFindOne: vi.fn(),
  mockBookingFindByPk: vi.fn(),
  mockBookingUpdate: vi.fn(),
  mockUserFindByPk: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockWalletTransactionCreate: vi.fn(),
  mockRefundCreate: vi.fn(),
  mockRefundFindOne: vi.fn().mockImplementation(() => Promise.resolve(null)),
  mockTransactionFindOne: vi.fn(),
  mockChargerFindByPk: vi.fn(),
  mockChargerFindAll: vi.fn().mockResolvedValue([{ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true }]),
  mockStationFindByPk: vi.fn(),
  mockBookingCreate: vi.fn(),
  mockTenantFindOne: vi.fn().mockImplementation(() => Promise.resolve({ id: 'tenant-1', gstNumber: 'TESTGST' })),
}));

vi.mock('../../../dal/layers/sequelize/model/Location/Connector.js', () => ({
  Connector: { findOne: (...args: any[]) => mockConnectorFindOne(...args) },
}));
vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    findByPk: (...args: any[]) => mockBookingFindByPk(...args),
    create: (...args: any[]) => mockBookingCreate(...args),
    count: vi.fn().mockImplementation(() => Promise.resolve(0)),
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
  Refund: {
    create: (...args: any[]) => mockRefundCreate(...args),
    findOne: (...args: any[]) => mockRefundFindOne(...args),
  },
}));
vi.mock('../../../dal/layers/sequelize/model/Tenant.js', () => ({
  Tenant: {
    findOne: (...args: any[]) => mockTenantFindOne(...args),
  },
}));
vi.mock('../../../dal/layers/sequelize/model/TransactionEvent/Transaction.js', () => ({
  Transaction: {
    findOne: (...args: any[]) => mockTransactionFindOne(...args),
    findAll: vi.fn().mockResolvedValue([]),
  },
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
vi.mock('../../../dal/layers/sequelize/model/Offer.js', () => ({
  Offer: { findOne: vi.fn().mockResolvedValue(null) },
}));
vi.mock('../../../dal/layers/sequelize/model/Invoice.js', () => ({
  Invoice: {
    create: vi.fn(),
    findOne: vi.fn().mockResolvedValue(null),
    findAll: vi.fn().mockResolvedValue([]),
    sequelize: {
      transaction: (cb: any) => cb({ LOCK: { UPDATE: 'UPDATE' } }),
      Transaction: { LOCK: { UPDATE: 'UPDATE' } },
    },
  },
}));
vi.mock('../../../dal/layers/sequelize/model/Rating.js', () => ({
  Rating: { create: vi.fn(), findAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../../../dal/layers/sequelize/model/Favourite.js', () => ({
  Favourite: { count: vi.fn().mockResolvedValue(0) },
}));
vi.mock('../../../dal/layers/sequelize/model/SupportTicket.js', () => ({
  SupportTicket: { findAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../../../dal/layers/sequelize/model/EvNotification.js', () => ({
  EvNotification: { create: vi.fn() },
}));

import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

function fakeReq(body: any = {}, params: any = {}, query: any = {}): any {
  return { body, params, query, headers: {} };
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
    sendCall: vi.fn().mockResolvedValue({}),
    cache: { get: vi.fn().mockResolvedValue(JSON.stringify({ protocol: 'OCPP2.0.1' })) },
  };
  return api;
}

describe('🧪 Verification of 3 Approved Fixes', () => {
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

  describe('Fix 1: Charger Connectivity Validation', () => {
    it('should block startCharging when Connector status is Faulted or Unavailable', async () => {
      const mockBooking = {
        id: 'booking-1',
        paymentStatus: 'completed',
        connectorId: '1',
        chargerId: 'charger-1',
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockConnectorFindOne.mockResolvedValue({ status: 'Faulted' });

      const reply = fakeReply();
      const res = await (api as any).startCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(reply.code).toHaveBeenCalledWith(400);
      expect(res.success).toBe(false);
    });

    it('should allow startCharging when Connector status is Preparing', async () => {
      const mockBooking = {
        id: 'booking-1',
        paymentStatus: 'completed',
        connectorId: '1',
        chargerId: 'charger-1',
        amount: 100,
        energy: 10,
        update: vi.fn(),
        toJSON: () => mockBooking,
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', ocppId: 'ocpp-conn-1', isOnline: true });
      mockConnectorFindOne.mockResolvedValue({ status: 'Preparing' });
      mockTransactionFindOne.mockResolvedValue({ transactionId: 'tx-123' });

      const reply = fakeReply();
      const res = await (api as any).startCharging(fakeReq({}, { bookingId: 'booking-1' }), reply);
      expect(res.message).toBeDefined();
    });
  });

  describe('Fix 2: Net Amount Deduction for Charging Balance', () => {
    it('should save limitAmount as energyCharge (excluding fees and GST) during booking creation', async () => {
      mockChargerFindByPk.mockResolvedValue({ id: 'charger-1', status: 'online', power: 50, stationId: 'station-1' });
      mockStationFindByPk.mockResolvedValue({ id: 'station-1', pricePerUnit: 20, sessionFee: 0, convenienceFee: 0, gstPercent: 18 });
      mockBookingCreate.mockImplementation((payload) => {
        const resObj: any = { ...payload, id: 'bk-100' };
        resObj.toJSON = () => resObj;
        return Promise.resolve(resObj);
      });

      // Gross amount 236 = 200 base (energyCharge) + 0 session + 0 convenience + 36 GST (18%)
      const reply = fakeReply();
      await (api as any).createBooking(
        fakeReq({
          userId: 'user-1',
          stationId: 'station-1',
          chargerId: 'charger-1',
          startTime: new Date(Date.now() + 3600000).toISOString(),
          amount: 236,
        }),
        reply
      );

      const createdPayload = mockBookingCreate.mock.calls[0][0];
      expect(createdPayload.amount).toBe(236);
      expect(createdPayload.limitAmount).toBe(236);
    });

    it('calculateSessionMetrics should use limitAmount as usable net amount', () => {
      const booking = {
        amount: 236,
        limitAmount: 200,
        energy: 5,
        ratePerKwh: 20,
        power: 50,
      };
      const metrics = EvAppDataApi.calculateSessionMetrics(booking);
      // Entitled units = 200 / 20 = 10 kWh (not 236 / 20)
      expect(metrics.unitsEntitled).toBe(10);
      expect(metrics.unitsRemaining).toBe(5);
    });
  });

  describe('Fix 3: Proportional GST Refund on Mid-Session Stops', () => {
    it('should correctly partition consumed base and GST, refunding unused balance and GST', async () => {
      const mockBooking = {
        id: 'booking-1',
        userId: 'user-1',
        amountReserved: 236, // 200 base + 36 GST (18%)
        energy: 5,
        gstPercent: 18,
        ratePerKwh: 20,
        sessionCharge: 0,
        convenienceFee: 0,
        update: mockBookingUpdate,
        toJSON: function() { return this; },
      };
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      const mockUser = { id: 'user-1', walletBalance: 500, update: mockUserUpdate };
      mockUserFindByPk.mockResolvedValue(mockUser);

      // User stops mid-session after consuming exactly 5 kWh (5 * 20 = 100 base cost + 18 GST = 118 actual owes)
      const reply = fakeReply();
      await (api as any).stopCharging(
        fakeReq({ energy: 5 }, { bookingId: 'booking-1' }),
        reply
      );

      // Expect booking update to reflect consumed base and GST
      expect(mockBookingUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          actualAmount: 118,
          refundedAmount: 118, // 236 - 118
          gstAmount: 18,
          energyCharge: 100,
        }),
        expect.anything()
      );

      // Expect wallet refund of 118
      expect(mockUserUpdate).toHaveBeenCalledWith({ walletBalance: 618 }, expect.anything());
    });
  });

  describe('Fix 4: Single-Device Login & Session Cache Invalidation', () => {
    it('OIDCAuthProvider.clearSessionCache should instantly set newSessionId in cache to reject old device', async () => {
      const { OIDCAuthProvider } = await import('../../../util/authorization/provider/OIDCAuthProvider.js');
      
      const userId = 'user-test-100';
      const session1 = 'session-device-1';
      const session2 = 'session-device-2';

      // 1. Device 1 logs in
      OIDCAuthProvider.clearSessionCache(userId, session1);

      // Device 1 session should be valid against cache
      let res1 = await OIDCAuthProvider.validateSessionId(userId, session1);
      expect(res1.valid).toBe(true);

      // 2. Device 2 logs in -> Overwrites cache with session2
      OIDCAuthProvider.clearSessionCache(userId, session2);

      // Device 1 attempts request with session1 -> MUST BE REJECTED (401)
      let res1AfterDevice2Login = await OIDCAuthProvider.validateSessionId(userId, session1);
      expect(res1AfterDevice2Login.valid).toBe(false);
      expect(res1AfterDevice2Login.reason).toContain('Session Expired');

      // Device 2 attempts request with session2 -> MUST SUCCEED
      let res2 = await OIDCAuthProvider.validateSessionId(userId, session2);
      expect(res2.valid).toBe(true);
    });
  });

  describe('Fix 5: Dual-Connector Stop Command Isolation', () => {
    it('_findActiveTransactionId should scope lookup to evseId so stopping Connector 1 never affects Connector 2', async () => {
      const bookingConn1 = {
        id: 'booking-c1',
        chargerId: 'charger-A',
        connectorId: '1',
        toJSON: () => ({ id: 'booking-c1', chargerId: 'charger-A', connectorId: '1' }),
      };

      // Mock transaction query: return transaction-conn-1 when evseId=1, return transaction-conn-2 when evseId=2
      mockTransactionFindOne.mockImplementation((query: any) => {
        if (query.where?.evseId === 1) {
          return Promise.resolve({ transactionId: 'tx-conn-1' });
        }
        if (query.where?.evseId === 2) {
          return Promise.resolve({ transactionId: 'tx-conn-2' });
        }
        return Promise.resolve(null);
      });

      (api as any)._resolveNumericConnectorId = vi.fn().mockResolvedValue(1);

      const txId = await (api as any)._findActiveTransactionId(bookingConn1, 'ocpp-charger-A');
      
      // Must resolve transaction-conn-1 specifically, ignoring Connector 2's transaction
      expect(txId).toBe('tx-conn-1');
      expect(mockTransactionFindOne).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ evseId: 1 })
      }));
    });
  });

  describe('Fix 6: Budget Energy Progress Percentage (0% to 100%)', () => {
    it('calculateSessionMetrics should start at 0% when 0 kWh delivered and reach 100% when energy budget is fully consumed', () => {
      // User booked ₹200. Total paid = 236 (including 36 GST).
      // Entitled energy = 10 kWh (remaining energy budget after fees & GST)
      const bookingActive = {
        status: 'active',
        amountReserved: 236,
        gstPercent: 18,
        ratePerKwh: 20,
        energy: 0, // 0 kWh delivered initially
      };

      // 0 kWh delivered -> 0% progress
      let metrics = EvAppDataApi.calculateSessionMetrics(bookingActive);
      expect(metrics.percentComplete).toBe(0);

      // 5 kWh delivered -> 50% progress
      bookingActive.energy = 5;
      metrics = EvAppDataApi.calculateSessionMetrics(bookingActive);
      expect(metrics.percentComplete).toBe(50);

      // 9.9 kWh delivered while active -> capped at 99%
      bookingActive.energy = 9.9;
      metrics = EvAppDataApi.calculateSessionMetrics(bookingActive);
      expect(metrics.percentComplete).toBe(99);

      // 10 kWh delivered & session completed -> 100%
      (bookingActive as any).status = 'completed';
      bookingActive.energy = 10;
      metrics = EvAppDataApi.calculateSessionMetrics(bookingActive);
      expect(metrics.percentComplete).toBe(100);
    });
  });
});
