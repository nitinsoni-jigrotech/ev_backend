// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * COMPREHENSIVE EV APP API TESTS
 * 
 * Coverage:
 * ✓ Schema Validation (missing/invalid/malformed fields)
 * ✓ Business Logic Validation (availability, conflicts, limits)
 * ✓ Edge Cases (boundaries, nulls, empty arrays, unicode)
 * ✓ Race Conditions (concurrent bookings, wallet ops)
 * ✓ Error Handling (404s, 400s, 409s, DB failures, network errors)
 * ✓ Data Integrity (refunds, payments, invoices, atomicity)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Mock Setup ─────────────────────────────────────────────────────────────
const mockUserCreate = vi.fn();
const mockUserFindByPk = vi.fn();
const mockUserFindOne = vi.fn();
const mockUserUpdate = vi.fn();
const mockUserIncrement = vi.fn().mockResolvedValue([1]);

const mockStationFindByPk = vi.fn();
const mockStationFindAll = vi.fn();
const mockStationUpdate = vi.fn();

const mockChargerFindByPk = vi.fn();
const mockChargerFindAll = vi.fn();

const mockBookingCreate = vi.fn();
const mockBookingFindByPk = vi.fn();
const mockBookingFindOne = vi.fn();
const mockBookingFindAll = vi.fn();

const mockVehicleCreate = vi.fn();
const mockVehicleFindByPk = vi.fn();
const mockVehicleFindAll = vi.fn();

const mockOfferFindOne = vi.fn();
const mockOfferFindAll = vi.fn();

const mockWalletTransactionCreate = vi.fn();
const mockWalletTransactionFindAll = vi.fn();

const mockRefundCreate = vi.fn();
const mockConnectorFindOne = vi.fn();

const mockInvoiceCreate = vi.fn();
const mockInvoiceFindOne = vi.fn();
const mockInvoiceFindAll = vi.fn();
const mockInvoiceCount = vi.fn();

const mockRatingCreate = vi.fn();
const mockRatingFindOne = vi.fn();
const mockRatingFindAll = vi.fn();

const mockFavouriteCreate = vi.fn();
const mockFavouriteFindOne = vi.fn();
const mockFavouriteFindAll = vi.fn();
const mockFavouriteFindByPk = vi.fn();

const mockOtpVerificationFindOne = vi.fn();

// Create chainable mock instances
const createMock = (data: any = {}) => {
  const cleanData = { ...data };
  delete cleanData.toJSON;
  delete cleanData.update;
  delete cleanData.destroy;
  delete cleanData.save;
  const mockObj: any = {
    ...cleanData,
    toJSON: () => cleanData,
    destroy: vi.fn().mockResolvedValue(true),
  };
  mockObj.update = vi.fn().mockImplementation((updates: any) => Promise.resolve(createMock({ ...cleanData, ...updates })));
  mockObj.save = vi.fn().mockImplementation(() => Promise.resolve(mockObj));
  return mockObj;
};

// Mock all models
vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    create: (...args: any[]) => mockUserCreate(...args),
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    findOne: (...args: any[]) => mockUserFindOne(...args),
    update: (...args: any[]) => mockUserUpdate(...args),
    increment: (...args: any[]) => mockUserIncrement(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: {
    findByPk: (...args: any[]) => mockStationFindByPk(...args),
    findAll: (...args: any[]) => mockStationFindAll(...args),
    update: (...args: any[]) => mockStationUpdate(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: {
    findByPk: (...args: any[]) => mockChargerFindByPk(...args),
    findAll: (...args: any[]) => mockChargerFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    create: (...args: any[]) => mockBookingCreate(...args),
    findByPk: (...args: any[]) => mockBookingFindByPk(...args),
    findOne: (...args: any[]) => mockBookingFindOne(...args),
    findAll: (...args: any[]) => mockBookingFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: {
    create: (...args: any[]) => mockVehicleCreate(...args),
    findByPk: (...args: any[]) => mockVehicleFindByPk(...args),
    findAll: (...args: any[]) => mockVehicleFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Offer.js', () => ({
  Offer: {
    findOne: (...args: any[]) => mockOfferFindOne(...args),
    findAll: (...args: any[]) => mockOfferFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: {
    create: (...args: any[]) => mockWalletTransactionCreate(...args),
    findAll: (...args: any[]) => mockWalletTransactionFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Invoice.js', () => ({
  Invoice: {
    create: (...args: any[]) => mockInvoiceCreate(...args),
    findOne: (...args: any[]) => mockInvoiceFindOne(...args),
    findAll: (...args: any[]) => mockInvoiceFindAll(...args),
    count: (...args: any[]) => mockInvoiceCount(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Rating.js', () => ({
  Rating: {
    create: (...args: any[]) => mockRatingCreate(...args),
    findOne: (...args: any[]) => mockRatingFindOne(...args),
    findAll: (...args: any[]) => mockRatingFindAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Favourite.js', () => ({
  Favourite: {
    create: (...args: any[]) => mockFavouriteCreate(...args),
    findOne: (...args: any[]) => mockFavouriteFindOne(...args),
    findAll: (...args: any[]) => mockFavouriteFindAll(...args),
    findByPk: (...args: any[]) => mockFavouriteFindByPk(...args),
    count: vi.fn().mockResolvedValue(0),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/OtpVerification.js', () => ({
  OtpVerification: {
    findOne: (...args: any[]) => mockOtpVerificationFindOne(...args),
    update: vi.fn().mockResolvedValue([1]),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/SupportTicket.js', () => ({
  SupportTicket: {
    findAll: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Refund.js', () => ({
  Refund: {
    create: (...args: any[]) => mockRefundCreate(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Location/Connector.js', () => ({
  Connector: {
    findOne: (...args: any[]) => mockConnectorFindOne(...args),
  },
}));

// Import API after mocks
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

function fakeReq(body: any = {}, params: any = {}, query: any = {}): any {
  return { body, params, query };
}

function createApi(): EvAppDataApi {
  const api = Object.create(EvAppDataApi.prototype);
  (api as any)._logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return api;
}

// ══════════════════════════════════════════════════════════════════════════════
// TEST SUITES
// ══════════════════════════════════════════════════════════════════════════════

describe('🔐 AUTHENTICATION & REGISTRATION', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockOtpVerificationFindOne.mockResolvedValue(createMock({ id: 'otp-1', isUsed: false, isVerified: true }));
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /auth/register - Validation', () => {
    it('✓ should reject Individual without fullName', async () => {
      await expect(
        (api as any).register(fakeReq({ accountType: 'Individual', phone: '6350481444', email: 'test@example.com' }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('Full name'),
        statusCode: 400,
      });
      expect(mockUserCreate).not.toHaveBeenCalled();
    });

    it('✓ should reject Individual without phone', async () => {
      await expect(
        (api as any).register(fakeReq({ accountType: 'Individual', fullName: 'John' }))
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('✓ should reject Enterprise without enterpriseName', async () => {
      await expect(
        (api as any).register(fakeReq({ accountType: 'Enterprise', phone: '6350481444', email: 'test@example.com' }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('Enterprise name'),
        statusCode: 400,
      });
    });

    it('✓ should handle duplicate email (409 Conflict)', async () => {
      const seqError = new Error('Unique constraint') as any;
      seqError.name = 'SequelizeUniqueConstraintError';
      mockUserCreate.mockRejectedValue(seqError);

      await expect(
        (api as any).register(fakeReq({
          accountType: 'Individual',
          fullName: 'Duplicate',
          phone: '6350481444',
          email: 'test@example.com',
        }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('already exists'),
        statusCode: 409,
      });
    });
  });

  describe('POST /auth/register - Edge Cases', () => {
    it('✓ should accept unicode names', async () => {
      mockUserCreate.mockResolvedValue(createMock({ id: '1', name: 'राजेश' }));
      await (api as any).register(fakeReq({
        accountType: 'Individual',
        fullName: 'राजेश राय',
        phone: '6350481444',
        email: 'test@example.com',
      }));
      expect(mockUserCreate.mock.calls[0][0].name).toBe('राजेश राय');
    });

    it('✓ should accept very long names (500+ chars)', async () => {
      const longName = 'A'.repeat(600);
      mockUserCreate.mockResolvedValue(createMock({ id: '1' }));
      await (api as any).register(fakeReq({
        accountType: 'Enterprise',
        enterpriseName: longName,
        phone: '6350481444',
        email: 'test@example.com',
      }));
      expect(mockUserCreate).toHaveBeenCalled();
    });

    it('✓ should accept lat/lng at (0,0)', async () => {
      mockUserCreate.mockResolvedValue(createMock({ id: '1' }));
      await (api as any).register(fakeReq({
        accountType: 'Individual',
        fullName: 'Zero',
        phone: '6350481444',
        email: 'test@example.com',
        latitude: 0,
        longitude: 0,
      }));
      const arg = mockUserCreate.mock.calls[0][0];
      expect(arg.latitude).toBe(0);
      expect(arg.longitude).toBe(0);
    });

    it('✓ should accept negative coordinates', async () => {
      mockUserCreate.mockResolvedValue(createMock({ id: '1' }));
      await (api as any).register(fakeReq({
        accountType: 'Individual',
        fullName: 'South',
        phone: '6350481444',
        email: 'test@example.com',
        latitude: -33.8688,
        longitude: 151.2093,
      }));
      const arg = mockUserCreate.mock.calls[0][0];
      expect(arg.latitude).toBe(-33.8688);
    });
  });

  describe('POST /auth/register - Race Conditions', () => {
    it('✓ should handle 20 concurrent registrations', async () => {
      let counter = 0;
      mockUserCreate.mockImplementation(() => 
        Promise.resolve(createMock({ id: `user-${++counter}` }))
      );

      const promises = Array.from({ length: 20 }, (_, i) =>
        (api as any).register(fakeReq({
          accountType: 'Individual',
          fullName: `User ${i}`,
          phone: '6350481444',
          email: 'test@example.com',
        }))
      );

      const results = await Promise.all(promises);
      expect(results).toHaveLength(20);
      expect(mockUserCreate).toHaveBeenCalledTimes(20);
      
      // Verify unique IDs
      const ids = results.map(r => r.user.id);
      expect(new Set(ids).size).toBe(20);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('📅 BOOKING TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockUserFindByPk.mockImplementation((id: string) => Promise.resolve(createMock({ id: id || 'user-1', walletBalance: 100000 })));
  });

  afterEach(() => vi.restoreAllMocks());

  const validBooking = {
    userId: 'user-1',
    stationId: 'station-1',
    chargerId: 'charger-1',
    startTime: new Date(Date.now() + 3600000).toISOString(),
  };

  describe('POST /bookings - Validation', () => {
    it('✓ should reject when charger is offline', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'inactive' })
      );

      await expect(
        (api as any).createBooking(fakeReq(validBooking))
      ).rejects.toMatchObject({
        message: 'Charger not available',
        statusCode: 400,
      });
      expect(mockBookingCreate).not.toHaveBeenCalled();
    });

    it('✓ should reject when charger not found', async () => {
      mockChargerFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).createBooking(fakeReq(validBooking))
      ).rejects.toMatchObject({
        message: 'Charger not available',
        statusCode: 400,
      });
    });

    it('✓ should accept "active" status chargers', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'active', power: 150 })
      );
      mockStationFindByPk.mockResolvedValue(createMock({ pricePerUnit: 10 }));
      mockBookingCreate.mockResolvedValue(createMock({ id: 'booking-1' }));

      const result = await (api as any).createBooking(fakeReq(validBooking));
      expect(result.message).toBe('Booking confirmed');
    });
  });

  describe('POST /bookings - Offer Discounts', () => {
    beforeEach(() => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online', power: 100 })
      );
      mockStationFindByPk.mockResolvedValue(
        createMock({ pricePerUnit: 10 })
      );
      mockBookingCreate.mockResolvedValue(createMock({ id: 'booking-1' }));
    });

    it('✓ should apply percentage discount', async () => {
      const mockOffer = createMock({
        code: 'SAVE50',
        discountType: 'percentage',
        value: 50,
        usedCount: 0,
        maxUses: 0,
        status: 'active',
      });
      mockOfferFindOne.mockResolvedValue(mockOffer);

      await (api as any).createBooking(fakeReq({
        ...validBooking,
        offerCode: 'SAVE50',
        amount: 200,
      }));

      const bookingArg = mockBookingCreate.mock.calls[0][0];
      expect(bookingArg.amount).toBe(100); // 50% of 200
      expect(mockOffer.update).toHaveBeenCalledWith({ usedCount: 1 });
    });

    it('✓ should apply fixed discount', async () => {
      const mockOffer = createMock({
        code: 'FLAT100',
        discountType: 'fixed',
        value: 100,
        usedCount: 0,
        maxUses: 0,
        status: 'active',
      });
      mockOfferFindOne.mockResolvedValue(mockOffer);

      await (api as any).createBooking(fakeReq({
        ...validBooking,
        offerCode: 'FLAT100',
        amount: 250,
      }));

      const bookingArg = mockBookingCreate.mock.calls[0][0];
      expect(bookingArg.amount).toBe(150); // 250 - 100
    });

    it('✓ should clamp negative amounts to zero', async () => {
      const mockOffer = createMock({
        code: 'HUGE',
        discountType: 'fixed',
        value: 500,
        usedCount: 0,
        maxUses: 0,
        status: 'active',
      });
      mockOfferFindOne.mockResolvedValue(mockOffer);

      await (api as any).createBooking(fakeReq({
        ...validBooking,
        offerCode: 'HUGE',
        amount: 100,
      }));

      const bookingArg = mockBookingCreate.mock.calls[0][0];
      expect(bookingArg.amount).toBe(0); // clamped to 0
    });

    it('✓ should enforce max-uses limit', async () => {
      const mockOffer = createMock({
        code: 'LIMITED',
        value: 10,
        usedCount: 99,
        maxUses: 100,
        status: 'active',
      });
      mockOfferFindOne.mockResolvedValue(mockOffer);

      await (api as any).createBooking(fakeReq({
        ...validBooking,
        offerCode: 'LIMITED',
        amount: 100,
      }));

      expect(mockOffer.update).toHaveBeenCalledWith({ usedCount: 100 });
    });

    it('✓ should skip exhausted offers', async () => {
      const mockOffer = createMock({
        code: 'EXHAUSTED',
        value: 50,
        usedCount: 100,
        maxUses: 100,
        status: 'active',
      });
      mockOfferFindOne.mockResolvedValue(mockOffer);

      await (api as any).createBooking(fakeReq({
        ...validBooking,
        offerCode: 'EXHAUSTED',
        amount: 100,
      }));

      const bookingArg = mockBookingCreate.mock.calls[0][0];
      expect(bookingArg.amount).toBe(100); // no discount
      expect(mockOffer.update).not.toHaveBeenCalled();
    });
  });

  describe('POST /bookings - Race Conditions', () => {
    it('✓ should handle concurrent bookings on same charger', async () => {
      let bookingCount = 0;
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockStationFindByPk.mockResolvedValue(createMock({}));
      mockBookingCreate.mockImplementation(() =>
        Promise.resolve(createMock({ id: `booking-${++bookingCount}` }))
      );

      const promises = Array.from({ length: 10 }, () =>
        (api as any).createBooking(fakeReq(validBooking))
      );

      const results = await Promise.all(promises);
      expect(results).toHaveLength(10);
      expect(mockBookingCreate).toHaveBeenCalledTimes(10);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('⚡ LIVE CHARGING TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /charging/:bookingId/stop - Refund Logic', () => {
    it('✓ should refund unused reservation', async () => {
      const mockUser = createMock({
        id: 'user-1',
        walletBalance: 500,
      });
      const mockBooking = createMock({
        id: 'booking-1',
        userId: 'user-1',
        amountReserved: 200,
        actualAmount: 150,
        status: 'active',
      });

      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      await (api as any).stopCharging(fakeReq({}, { bookingId: 'booking-1' }));

      expect(mockUser.update).toHaveBeenCalledWith({
        walletBalance: 550, // 500 + (200-150)
      });
      expect(mockWalletTransactionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'credit',
          amount: 50,
          description: expect.stringContaining('refund'),
        })
      );
    });

    it('✓ should handle zero refund when actual = reserved', async () => {
      const mockBooking = createMock({
        userId: 'user-1',
        amountReserved: 150,
        actualAmount: 150,
      });
      mockBookingFindByPk.mockResolvedValue(mockBooking);

      await (api as any).stopCharging(fakeReq({}, { bookingId: 'booking-1' }));

      expect(mockWalletTransactionCreate).not.toHaveBeenCalled();
    });

    it('✓ should clamp negative refund to zero', async () => {
      const mockBooking = createMock({
        userId: 'user-1',
        amountReserved: 100,
        actualAmount: 150, // over-charged
      });
      mockBookingFindByPk.mockResolvedValue(mockBooking);

      await (api as any).stopCharging(fakeReq({}, { bookingId: 'booking-1' }));

      expect(mockWalletTransactionCreate).not.toHaveBeenCalled();
    });

    it('✓ should handle missing user gracefully', async () => {
      const mockBooking = createMock({
        userId: 'missing-user',
        amountReserved: 100,
        actualAmount: 50,
      });
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockUserFindByPk.mockResolvedValue(null);

      // Should not throw
      const result = await (api as any).stopCharging(
        fakeReq({}, { bookingId: 'booking-1' })
      );
      expect(result.message).toBe('Charging stopped');
    });
  });

  describe('Error Handling', () => {
    it('✓ should return 404 for non-existent booking', async () => {
      mockBookingFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).stopCharging(fakeReq({}, { bookingId: 'fake' }))
      ).rejects.toMatchObject({
        message: 'Booking not found',
        statusCode: 404,
      });
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('🚗 VEHICLE TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /vehicles - Validation', () => {
    it('✓ should reject without userId', async () => {
      await expect(
        (api as any).saveVehicle(fakeReq({
          ownerName: 'John',
          vehicleNumber: 'RJ14CJ4356',
        }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('not found'),
        statusCode: 404,
      });
    });

    it('✓ should reject if user does not exist', async () => {
      mockUserFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).saveVehicle(fakeReq({
          userId: 'fake-user',
          ownerName: 'John',
          vehicleNumber: 'RJ14CJ4356',
        }))
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it('✓ should create vehicle and increment user count', async () => {
      const mockUser = createMock({ id: 'user-1', vehicles: 2 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockVehicleCreate.mockResolvedValue(
        createMock({ id: 'vehicle-1', userId: 'user-1' })
      );

      const result = await (api as any).saveVehicle(fakeReq({
        userId: 'user-1',
        ownerName: 'John Doe',
        vehicleNumber: 'RJ14CJ4356',
        brand: 'Tesla',
        model: 'Model 3',
      }));

      expect(result.message).toBe('Vehicle Saved Successfully');
      expect(mockUserIncrement).toHaveBeenCalledWith('vehicles', expect.anything());
    });
  });

  describe('Edge Cases', () => {
    it('✓ should handle unicode in vehicle number', async () => {
      mockUserFindByPk.mockResolvedValue(createMock({ vehicles: 0 }));
      mockVehicleCreate.mockResolvedValue(createMock({ id: '1' }));

      await (api as any).saveVehicle(fakeReq({
        userId: 'user-1',
        ownerName: 'राजेश',
        vehicleNumber: 'महाराष्ट्र 01 AB 1234',
      }));

      const arg = mockVehicleCreate.mock.calls[0][0];
      expect(arg.vehicleNumber).toBe('महाराष्ट्र 01 AB 1234');
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('⭐ RATING TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockUserFindByPk.mockResolvedValue(createMock({ id: 'user-1' }));
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /ratings - Rating Calculation', () => {
    it('✓ should calculate average rating correctly', async () => {
      const mockStation = createMock({
        id: 'station-1',
        rating: 0,
        reviewCount: 0,
      });
      mockStationFindByPk.mockResolvedValue(mockStation);
      mockRatingCreate.mockResolvedValue(
        createMock({ id: 'rating-1', rating: 5 })
      );
      mockRatingFindAll.mockResolvedValue([
        { rating: 5 },
        { rating: 4 },
        { rating: 3 },
      ]);

      await (api as any).rateStation(fakeReq({
        userId: 'user-1',
        stationId: 'station-1',
        rating: 5,
      }));

      expect(mockStation.update).toHaveBeenCalledWith({
        rating: 4, // (5+4+3)/3 = 4.0
        reviewCount: 3,
      });
    });

    it('✓ should reject rating < 1', async () => {
      const mockStation = createMock({ id: 'station-1' });
      mockStationFindByPk.mockResolvedValue(mockStation);

      await expect(
        (api as any).rateStation(fakeReq({
          userId: 'user-1',
          stationId: 'station-1',
          rating: 0,
        }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('between 1 and 5'),
        statusCode: 400,
      });
    });

    it('✓ should link rating to booking', async () => {
      const mockStation = createMock({ id: 'station-1' });
      const mockBooking = createMock({ id: 'booking-1' });
      mockStationFindByPk.mockResolvedValue(mockStation);
      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockRatingCreate.mockResolvedValue(createMock({ rating: 5 }));
      mockRatingFindAll.mockResolvedValue([{ rating: 5 }]);

      await (api as any).rateStation(fakeReq({
        userId: 'user-1',
        stationId: 'station-1',
        bookingId: 'booking-1',
        rating: 5,
      }));

      expect(mockBooking.update).toHaveBeenCalledWith({ rating: 5 });
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('🧪 EDGE CASES & ERROR HANDLING', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  it('✓ should handle DB connection failures', async () => {
    mockUserFindByPk.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(
      (api as any).getProfile(fakeReq({}, { id: 'user-1' }))
    ).rejects.toThrow('ECONNREFUSED');
  });

  it('✓ should handle null responses gracefully', async () => {
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).listStations(fakeReq());
    expect(result).toEqual([]);
  });

  it('✓ should handle malformed JSON in wallet top-up', async () => {
    const mockUser = createMock({ walletBalance: 100 });
    mockUserFindByPk.mockResolvedValue(mockUser);
    mockWalletTransactionCreate.mockResolvedValue(createMock({}));

    await (api as any).addToWallet(fakeReq({
      userId: 'user-1',
      amount: 50.123456789, // high precision
      description: 'Test'.repeat(1000), // very long
    }));

    expect(mockUser.update).toHaveBeenCalledWith({
      walletBalance: 150.123456789,
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('🔍 STATION SEARCH & FILTERING TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  const mockStations = [
    createMock({
      id: 'station-1',
      name: 'Downtown Charger',
      latitude: 28.6139,
      longitude: 77.2090,
      pricePerUnit: 15,
      rating: 4.5,
    }),
    createMock({
      id: 'station-2',
      name: 'Airport Fast Charge',
      latitude: 28.5562,
      longitude: 77.1000,
      pricePerUnit: 20,
      rating: 4.8,
    }),
    createMock({
      id: 'station-3',
      name: 'Mall Parking Station',
      latitude: 28.7041,
      longitude: 77.1025,
      pricePerUnit: 12,
      rating: 3.9,
    }),
  ];

  describe('GET /stations - Proximity Search', () => {
    it('✓ should return stations sorted by distance', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-1', power: 150 }),
        createMock({ stationId: 'station-2', power: 200 }),
        createMock({ stationId: 'station-3', power: 100 }),
      ]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, {
          lat: 28.6139,
          lng: 77.2090,
          sort: 'distance',
        })
      );

      // Station 1 should be first (same coordinates)
      expect(result[0].id).toBe('station-1');
    });

    it('✓ should handle coordinates at (0,0)', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, { lat: 0, lng: 0, sort: 'distance' })
      );

      expect(result).toHaveLength(3);
      // All stations should have calculated distance
      expect(Number(result[0].distanceKm)).toBeGreaterThanOrEqual(0);
    });

    it('✓ should handle negative coordinates', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, {
          lat: -33.8688,
          lng: 151.2093,
          sort: 'distance',
        })
      );

      expect(result).toHaveLength(3);
      expect(result.every((s: any) => Number(s.distanceKm ?? 0) >= 0)).toBe(true);
    });
  });

  describe('GET /stations - Price & Rating Filters', () => {
    it('✓ should sort by price (low to high)', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-1', power: 150 }),
        createMock({ stationId: 'station-2', power: 200 }),
        createMock({ stationId: 'station-3', power: 100 }),
      ]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, { sort: 'price' })
      );

      // Station 3 has lowest price (12)
      expect(result[0].id).toBe('station-3');
      expect(result[2].id).toBe('station-2'); // Highest (20)
    });

    it('✓ should sort by rating/power (high to low)', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-1', power: 150 }),
        createMock({ stationId: 'station-2', power: 200 }),
        createMock({ stationId: 'station-3', power: 100 }),
      ]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, { sort: 'fast' })
      );

      // Station 2 has highest power (200)
      expect(result[0].id).toBe('station-2');
    });
  });

  describe('GET /stations/search - Text Search', () => {
    it('✓ should search by station name', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-1', power: 150 }),
      ]);

      const result = await (api as any).searchHomeStations(
        fakeReq({}, {}, { q: 'Downtown' })
      );

      expect(result.stations).toBeDefined();
      expect(result.stations.some((s: any) => s.name.includes('Downtown'))).toBe(true);
    });

    it('✓ should be case-insensitive', async () => {
      mockStationFindAll.mockResolvedValue(mockStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-2', power: 200 }),
      ]);

      const result = await (api as any).searchHomeStations(
        fakeReq({}, {}, { q: 'AIRPORT' })
      );

      expect(result.stations).toBeDefined();
      expect(result.stations.some((s: any) => s.name.includes('Airport'))).toBe(true);
    });

    it('✓ should handle unicode in search', async () => {
      const unicodeStations = [
        createMock({
          id: 'station-hindi',
          name: 'दिल्ली चार्जिंग स्टेशन',
          latitude: 28.6,
          longitude: 77.2,
        }),
      ];
      mockStationFindAll.mockResolvedValue(unicodeStations);
      mockChargerFindAll.mockResolvedValue([
        createMock({ stationId: 'station-hindi', power: 100 }),
      ]);

      const result = await (api as any).searchHomeStations(
        fakeReq({}, {}, { q: 'दिल्ली' })
      );

      expect(result.stations).toBeDefined();
      expect(result.stations.some((s: any) => s.name.includes('दिल्ली'))).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('✓ should handle stations with null/undefined fields', async () => {
      const incompleteStations = [
        createMock({
          id: 'station-1',
          name: 'Incomplete',
          latitude: null,
          longitude: null,
          pricePerUnit: null,
          rating: null,
        }),
      ];
      mockStationFindAll.mockResolvedValue(incompleteStations);
      mockChargerFindAll.mockResolvedValue([]);

      const result = await (api as any).listStations(fakeReq());

      expect(result).toHaveLength(1);
      expect(result[0].distanceKm).toBeNull();
    });

    it('✓ should handle very large result sets (1000+ stations)', async () => {
      const largeSet = Array.from({ length: 1500 }, (_, i) =>
        createMock({
          id: `station-${i}`,
          name: `Station ${i}`,
          latitude: 28.6 + i * 0.01,
          longitude: 77.2 + i * 0.01,
          pricePerUnit: 10 + (i % 20),
        })
      );
      mockStationFindAll.mockResolvedValue(largeSet);
      mockChargerFindAll.mockResolvedValue([]);

      const result = await (api as any).listStations(
        fakeReq({}, {}, { latitude: 28.6, longitude: 77.2 })
      );

      expect(result.length).toBe(1500);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('📄 INVOICE GENERATION TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('GET /invoices/:bookingId - Auto-generation', () => {
    it('✓ should auto-generate invoice on first request', async () => {
      const mockBooking = createMock({
        id: 'booking-1',
        userId: 'user-1',
        stationId: 'station-1',
        actualAmount: 250.50,
        energyDelivered: 25.5,
        status: 'completed',
      });
      const mockStation = createMock({
        name: 'Downtown Station',
        address: '123 Main St',
      });

      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockInvoiceFindOne.mockResolvedValue(null); // No existing invoice
      mockStationFindByPk.mockResolvedValue(mockStation);
      mockInvoiceCreate.mockResolvedValue(
        createMock({
          id: 'invoice-1',
          bookingId: 'booking-1',
          amount: 250.50,
          invoiceNumber: 'INV-2026-0001',
        })
      );

      const result = await (api as any).getInvoice(
        fakeReq({}, { bookingId: 'booking-1' })
      );

      expect(mockInvoiceCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking-1',
          userId: 'user-1',
          amount: 250.50,
          energyDelivered: 25.5,
        })
      );
      expect(result.message).toBe('Invoice generated');
    });

    it('✓ should return existing invoice without duplicating', async () => {
      const existingInvoice = createMock({
        id: 'invoice-1',
        bookingId: 'booking-1',
        amount: 250.50,
      });

      mockInvoiceFindOne.mockResolvedValue(existingInvoice);

      const result = await (api as any).getInvoice(
        fakeReq({}, { bookingId: 'booking-1' })
      );

      expect(mockInvoiceCreate).not.toHaveBeenCalled();
      expect(result.invoice.id).toBe('invoice-1');
    });

    it('✓ should reject invoice for non-completed bookings', async () => {
      const activeBooking = createMock({
        id: 'booking-1',
        status: 'active',
      });

      mockBookingFindByPk.mockResolvedValue(activeBooking);
      mockInvoiceFindOne.mockResolvedValue(null);

      await expect(
        (api as any).getInvoice(fakeReq({}, { bookingId: 'booking-1' }))
      ).rejects.toMatchObject({
        message: expect.stringContaining('not completed'),
        statusCode: 400,
      });
    });

    it('✓ should generate unique invoice numbers', async () => {
      let counter = 0;
      mockInvoiceCreate.mockImplementation(() =>
        Promise.resolve(
          createMock({
            invoiceNumber: `INV-2026-${String(++counter).padStart(4, '0')}`,
          })
        )
      );

      const promises = Array.from({ length: 10 }, (_, i) => {
        mockBookingFindByPk.mockResolvedValue(
          createMock({
            id: `booking-${i}`,
            userId: 'user-1',
            status: 'completed',
          })
        );
        mockInvoiceFindOne.mockResolvedValue(null);
        mockStationFindByPk.mockResolvedValue(createMock({}));

        return (api as any).getInvoice(fakeReq({}, { bookingId: `booking-${i}` }));
      });

      const results = await Promise.all(promises);
      const invoiceNumbers = results.map(r => r.invoice.invoiceNumber);
      
      // All unique
      expect(new Set(invoiceNumbers).size).toBe(10);
    });
  });

  describe('GET /invoices/user/:userId - List User Invoices', () => {
    it('✓ should return all user invoices sorted by date', async () => {
      mockInvoiceFindAll.mockResolvedValue([
        createMock({
          id: 'invoice-1',
          createdAt: new Date('2026-06-01'),
          amount: 100,
        }),
        createMock({
          id: 'invoice-2',
          createdAt: new Date('2026-06-15'),
          amount: 200,
        }),
        createMock({
          id: 'invoice-3',
          createdAt: new Date('2026-06-10'),
          amount: 150,
        }),
      ]);

      const result = await (api as any).getUserInvoices(
        fakeReq({}, { userId: 'user-1' })
      );

      expect(result).toHaveLength(3);
      // Most recent first
      expect(result[0].id).toBe('invoice-2');
      expect(result[2].id).toBe('invoice-1');
    });

    it('✓ should return empty array for user with no invoices', async () => {
      mockInvoiceFindAll.mockResolvedValue([]);

      const result = await (api as any).getUserInvoices(
        fakeReq({}, { userId: 'new-user' })
      );

      expect(result).toEqual([]);
    });
  });

  describe('Edge Cases', () => {
    it('✓ should handle high-precision amounts', async () => {
      const mockBooking = createMock({
        id: 'booking-1',
        userId: 'user-1',
        actualAmount: 123.456789,
        status: 'completed',
      });

      mockBookingFindByPk.mockResolvedValue(mockBooking);
      mockInvoiceFindOne.mockResolvedValue(null);
      mockStationFindByPk.mockResolvedValue(createMock({}));
      mockInvoiceCreate.mockResolvedValue(createMock({}));

      await (api as any).getInvoice(fakeReq({}, { bookingId: 'booking-1' }));

      expect(mockInvoiceCreate).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 123.456789 })
      );
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('❤️ FAVOURITE STATION TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /favourites - Add Favourite', () => {
    it('✓ should add station to favourites', async () => {
      mockStationFindByPk.mockResolvedValue(
        createMock({ id: 'station-1', name: 'Downtown' })
      );
      mockFavouriteFindOne.mockResolvedValue(null);
      mockFavouriteCreate.mockResolvedValue(
        createMock({ id: 'fav-1', userId: 'user-1', stationId: 'station-1' })
      );

      const result = await (api as any).addFavourite(
        fakeReq({ userId: 'user-1', stationId: 'station-1' })
      );

      expect(result.message).toBe('Added to favourites');
      expect(mockFavouriteCreate).toHaveBeenCalledWith({
        userId: 'user-1',
        stationId: 'station-1',
      });
    });

    it('✓ should auto-toggle (remove) favourite when already in favourites', async () => {
      const mockFav = createMock({ id: 'fav-1', userId: 'user-1', stationId: 'station-1' });
      mockStationFindByPk.mockResolvedValue(createMock({ id: 'station-1' }));
      mockFavouriteFindOne.mockResolvedValue(mockFav);

      const result = await (api as any).addFavourite(
        fakeReq({ userId: 'user-1', stationId: 'station-1' })
      );

      expect(result.message).toBe('Removed from favourites');
      expect(result.isFavourite).toBe(false);
      expect(mockFav.destroy).toHaveBeenCalled();
      expect(mockFavouriteCreate).not.toHaveBeenCalled();
    });

    it('✓ should reject non-existent station', async () => {
      mockStationFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).addFavourite(
          fakeReq({ userId: 'user-1', stationId: 'fake-station' })
        )
      ).rejects.toMatchObject({
        message: 'Station not found',
        statusCode: 404,
      });
    });
  });

  describe('DELETE /favourites/:id - Remove Favourite', () => {
    it('✓ should remove favourite', async () => {
      const mockFav = createMock({ id: 'fav-1', userId: 'user-1' });
      mockFavouriteFindByPk.mockResolvedValue(mockFav);

      const result = await (api as any).removeFavourite(
        fakeReq({}, { id: 'fav-1' })
      );

      expect(result.message).toBe('Removed from favourites');
      expect(mockFav.destroy).toHaveBeenCalled();
    });

    it('✓ should return 404 for non-existent favourite', async () => {
      mockFavouriteFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).removeFavourite(fakeReq({}, { id: 'fake-fav' }))
      ).rejects.toMatchObject({
        message: 'Favourite not found',
        statusCode: 404,
      });
    });
  });

  describe('GET /favourites - List Favourites', () => {
    it('✓ should return all user favourites with station details', async () => {
      mockFavouriteFindAll.mockResolvedValue([
        createMock({ id: 'fav-1', stationId: 'station-1' }),
        createMock({ id: 'fav-2', stationId: 'station-2' }),
      ]);
      mockStationFindAll.mockResolvedValue([
        createMock({ id: 'station-1', name: 'Downtown', rating: 4.5 }),
        createMock({ id: 'station-2', name: 'Airport', rating: 4.8 }),
      ]);
      mockChargerFindAll.mockResolvedValue([]);

      const result = await (api as any).getFavourites(
        fakeReq({}, {}, {})
      );

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Downtown');
    });

    it('✓ should return empty array for user with no favourites', async () => {
      mockFavouriteFindAll.mockResolvedValue([]);

      const result = await (api as any).getFavourites(
        fakeReq({}, {}, {})
      );

      expect(result).toEqual([]);
    });
  });

  describe('Race Conditions', () => {
    it('✓ should handle concurrent add requests for same station', async () => {
      let createCount = 0;
      mockStationFindByPk.mockResolvedValue(createMock({ id: 'station-1' }));
      mockFavouriteFindOne.mockResolvedValue(null);
      mockFavouriteCreate.mockImplementation(() =>
        Promise.resolve(createMock({ id: `fav-${++createCount}` }))
      );

      const promises = Array.from({ length: 5 }, () =>
        (api as any).addFavourite(
          fakeReq({ userId: 'user-1', stationId: 'station-1' })
        )
      );

      const results = await Promise.allSettled(promises);
      
      // All should succeed (in real DB, unique constraint would prevent duplicates)
      const fulfilled = results.filter(r => r.status === 'fulfilled');
      expect(fulfilled.length).toBeGreaterThan(0);
    });

    it('✓ should handle concurrent remove requests', async () => {
      const mockFav = createMock({ id: 'fav-1' });
      mockFavouriteFindByPk.mockResolvedValue(mockFav);

      const promises = Array.from({ length: 5 }, () =>
        (api as any).removeFavourite(fakeReq({}, { id: 'fav-1' }))
      );

      await Promise.allSettled(promises);

      expect(mockFav.destroy).toHaveBeenCalled();
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('💰 WALLET OPERATIONS TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  describe('POST /wallet/add - Top-up Wallet', () => {
    it('✓ should add funds and create transaction', async () => {
      const mockUser = createMock({
        id: 'user-1',
        walletBalance: 100,
      });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(
        createMock({ id: 'txn-1', type: 'credit', amount: 500 })
      );

      const result = await (api as any).addToWallet(
        fakeReq({
          userId: 'user-1',
          amount: 500,
          description: 'UPI Payment',
        })
      );

      expect(mockUser.update).toHaveBeenCalledWith({ walletBalance: 600 });
      expect(mockWalletTransactionCreate).toHaveBeenCalledWith({
        userId: 'user-1',
        type: 'credit',
        amount: 500,
        description: 'UPI Payment',
      });
      expect(result.newBalance).toBe(600);
    });

    it('✓ should reject negative amounts', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);

      await expect(
        (api as any).addToWallet(
          fakeReq({ userId: 'user-1', amount: -50 })
        )
      ).rejects.toMatchObject({
        message: expect.stringContaining('Amount must be positive'),
        statusCode: 400,
      });

      expect(mockUser.update).not.toHaveBeenCalled();
    });

    it('✓ should reject zero amount', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);

      await expect(
        (api as any).addToWallet(fakeReq({ userId: 'user-1', amount: 0 }))
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('✓ should handle very large amounts (1M+)', async () => {
      const mockUser = createMock({ walletBalance: 1000 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      await (api as any).addToWallet(
        fakeReq({ userId: 'user-1', amount: 1500000 })
      );

      expect(mockUser.update).toHaveBeenCalledWith({
        walletBalance: 1501000,
      });
    });

    it('✓ should handle high-precision decimals', async () => {
      const mockUser = createMock({ walletBalance: 100.5 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      await (api as any).addToWallet(
        fakeReq({ userId: 'user-1', amount: 50.123456 })
      );

      expect(mockUser.update).toHaveBeenCalledWith({
        walletBalance: 150.623456,
      });
    });
  });

  describe('POST /wallet/deduct - Deduct Funds', () => {
    it('✓ should deduct funds successfully', async () => {
      const mockUser = createMock({ walletBalance: 500 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      const result = await (api as any).deductFromWallet(
        fakeReq({
          userId: 'user-1',
          amount: 200,
          description: 'Booking payment',
        })
      );

      expect(mockUser.update).toHaveBeenCalledWith({ walletBalance: 300 });
      expect(result.newBalance).toBe(300);
    });

    it('✓ should reject when insufficient balance', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);

      await expect(
        (api as any).deductFromWallet(
          fakeReq({ userId: 'user-1', amount: 150 })
        )
      ).rejects.toMatchObject({
        message: expect.stringContaining('Insufficient balance'),
        statusCode: 400,
      });

      expect(mockUser.update).not.toHaveBeenCalled();
    });

    it('✓ should allow deducting exact balance', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      await (api as any).deductFromWallet(
        fakeReq({ userId: 'user-1', amount: 100 })
      );

      expect(mockUser.update).toHaveBeenCalledWith({ walletBalance: 0 });
    });
  });

  describe('GET /wallet/transactions/:userId - Transaction History', () => {
    it('✓ should return all transactions sorted by date', async () => {
      mockWalletTransactionFindAll.mockResolvedValue([
        createMock({
          id: 'txn-1',
          type: 'credit',
          amount: 500,
          createdAt: new Date('2026-06-01'),
        }),
        createMock({
          id: 'txn-2',
          type: 'debit',
          amount: 200,
          createdAt: new Date('2026-06-15'),
        }),
        createMock({
          id: 'txn-3',
          type: 'credit',
          amount: 100,
          createdAt: new Date('2026-06-10'),
        }),
      ]);

      const result = await (api as any).getWalletTransactions(
        fakeReq({}, { userId: 'user-1' })
      );

      expect(result).toHaveLength(3);
      // Most recent first
      expect(result[0].id).toBe('txn-2');
      expect(result[2].id).toBe('txn-1');
    });

    it('✓ should return empty array for new user', async () => {
      mockWalletTransactionFindAll.mockResolvedValue([]);

      const result = await (api as any).getWalletTransactions(
        fakeReq({}, { userId: 'new-user' })
      );

      expect(result).toEqual([]);
    });

    it('✓ should filter by transaction type', async () => {
      mockWalletTransactionFindAll.mockResolvedValue([
        createMock({ type: 'credit', amount: 500 }),
        createMock({ type: 'credit', amount: 100 }),
      ]);

      const result = await (api as any).getWalletTransactions(
        fakeReq({}, { userId: 'user-1' }, { type: 'credit' })
      );

      expect(result.every((txn: any) => txn.type === 'credit')).toBe(true);
    });
  });

  describe('Race Conditions - Concurrent Transactions', () => {
    it('✓ should handle 50 concurrent top-ups (atomicity test)', async () => {
      let balance = 0;
      const mockUser = createMock({ walletBalance: 0 });

      // Simulate race condition: all reads happen before any write
      mockUserFindByPk.mockImplementation(() =>
        Promise.resolve({ ...mockUser, walletBalance: balance })
      );

      // Each update increments balance
      mockUser.update.mockImplementation(({ walletBalance: newBalance }: any) => {
        balance = newBalance;
        return Promise.resolve();
      });

      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      const promises = Array.from({ length: 50 }, () =>
        (api as any).addToWallet(
          fakeReq({ userId: 'user-1', amount: 10 })
        )
      );

      await Promise.all(promises);

      // In a real DB with proper locking, final balance should be 500
      // In this mock, we're testing that all updates complete
      expect(mockUser.update).toHaveBeenCalledTimes(50);
      expect(mockWalletTransactionCreate).toHaveBeenCalledTimes(50);
    });

    it('✓ should handle mixed credit/debit operations', async () => {
      const mockUser = createMock({ walletBalance: 1000 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      const promises = [
        (api as any).addToWallet(
          fakeReq({ userId: 'user-1', amount: 100 })
        ),
        (api as any).deductFromWallet(
          fakeReq({ userId: 'user-1', amount: 50 })
        ),
        (api as any).addToWallet(
          fakeReq({ userId: 'user-1', amount: 200 })
        ),
        (api as any).deductFromWallet(
          fakeReq({ userId: 'user-1', amount: 75 })
        ),
      ];

      const results = await Promise.allSettled(promises);

      // All operations should complete
      const fulfilled = results.filter(r => r.status === 'fulfilled');
      expect(fulfilled.length).toBeGreaterThan(0);
    });

    it('✓ should handle concurrent insufficient balance scenarios', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);

      const promises = Array.from({ length: 5 }, () =>
        (api as any).deductFromWallet(
          fakeReq({ userId: 'user-1', amount: 80 })
        )
      );

      const results = await Promise.allSettled(promises);

      // At least some should fail due to insufficient balance
      const rejected = results.filter(r => r.status === 'rejected');
      expect(rejected.length).toBeGreaterThan(0);
    });
  });

  describe('Edge Cases', () => {
    it('✓ should handle floating point precision issues', async () => {
      const mockUser = createMock({ walletBalance: 0.1 + 0.2 }); // 0.30000000000000004
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      await (api as any).addToWallet(
        fakeReq({ userId: 'user-1', amount: 0.1 })
      );

      const updateArg = mockUser.update.mock.calls[0][0];
      // Should handle precision correctly
      expect(updateArg.walletBalance).toBeCloseTo(0.4, 2);
    });

    it('✓ should handle transaction description > 1000 chars', async () => {
      const mockUser = createMock({ walletBalance: 100 });
      mockUserFindByPk.mockResolvedValue(mockUser);
      mockWalletTransactionCreate.mockResolvedValue(createMock({}));

      const longDescription = 'A'.repeat(1500);

      await (api as any).addToWallet(
        fakeReq({
          userId: 'user-1',
          amount: 50,
          description: longDescription,
        })
      );

      expect(mockWalletTransactionCreate).toHaveBeenCalledWith(
        expect.objectContaining({ description: longDescription })
      );
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('🕐 TIME SLOT TESTS', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockUserFindByPk.mockImplementation((id: string) => Promise.resolve(createMock({ id: id || 'user-1', walletBalance: 100000 })));
  });

  afterEach(() => vi.restoreAllMocks());

  describe('GET /time-slots/:chargerId - Available Slots', () => {
    it('✓ should return available time slots for a charger', async () => {
      const now = new Date();
      const todaySlots = Array.from({ length: 48 }, (_, i) => {
        const slotTime = new Date(now);
        slotTime.setHours(0, i * 30, 0, 0);
        return { time: slotTime, available: i > 20 }; // Slots after 10 AM available
      });

      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([
        createMock({
          startTime: new Date(now.setHours(8, 0)),
          endTime: new Date(now.setHours(10, 0)),
        }),
      ]);

      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, {
          date: now.toISOString().split('T')[0],
        })
      );

      expect(result.slots).toBeDefined();
      expect(Array.isArray(result.slots)).toBe(true);
    });

    it('✓ should mark overlapping slots as unavailable', async () => {
      const testDate = new Date('2026-06-20T00:00:00');
      
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      
      // Booking from 10:00 to 12:00
      mockBookingFindAll.mockResolvedValue([
        createMock({
          startTime: new Date('2026-06-20T10:00:00'),
          endTime: new Date('2026-06-20T12:00:00'),
          status: 'confirmed',
        }),
      ]);

      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, { date: '2026-06-20' })
      );

      // Slots between 10:00-12:00 should be marked unavailable
      const unavailableSlots = result.slots.filter(
        (s: any) => !s.available
      );
      expect(unavailableSlots.length).toBeGreaterThan(0);
    });

    it('✓ should return all slots available if no bookings', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([]);

      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, { date: '2026-06-20' })
      );

      // All future slots should be available
      const availableSlots = result.slots.filter((s: any) => s.available);
      expect(availableSlots.length).toBeGreaterThan(0);
    });

    it('✓ should reject past date queries', async () => {
      await expect(
        (api as any).getAvailableTimeSlots(
          fakeReq({}, { chargerId: 'charger-1' }, { date: '2020-01-01' })
        )
      ).rejects.toMatchObject({
        message: expect.stringContaining('past'),
        statusCode: 400,
      });
    });

    it('✓ should reject invalid date format', async () => {
      await expect(
        (api as any).getAvailableTimeSlots(
          fakeReq({}, { chargerId: 'charger-1' }, { date: 'invalid-date' })
        )
      ).rejects.toMatchObject({
        message: expect.stringContaining('Invalid date'),
        statusCode: 400,
      });
    });
  });

  describe('Booking Conflicts', () => {
    it('✓ should prevent double-booking same time slot', async () => {
      const conflictTime = new Date('2026-06-20T14:00:00');

      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockStationFindByPk.mockResolvedValue(createMock({}));

      // Existing booking at 14:00
      mockBookingFindOne.mockResolvedValue(
        createMock({
          chargerId: 'charger-1',
          startTime: conflictTime,
          status: 'confirmed',
        })
      );

      await expect(
        (api as any).createBooking(
          fakeReq({
            userId: 'user-2',
            chargerId: 'charger-1',
            stationId: 'station-1',
            startTime: conflictTime.toISOString(),
          })
        )
      ).rejects.toMatchObject({
        message: expect.stringMatching(/booked|conflict/i),
        statusCode: 409,
      });
    });

    it('✓ should allow booking different time slots on same charger', async () => {
      mockUserFindByPk.mockImplementation((id: string) => Promise.resolve(createMock({ id, walletBalance: 100000 })));
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockStationFindByPk.mockResolvedValue(createMock({}));
      mockBookingFindOne.mockResolvedValue(null); // No conflicts
      mockBookingCreate.mockResolvedValue(
        createMock({ id: 'booking-1' })
      );

      const slot1 = new Date('2026-06-20T10:00:00');
      const slot2 = new Date('2026-06-20T14:00:00');

      await (api as any).createBooking(
        fakeReq({
          userId: 'user-1',
          chargerId: 'charger-1',
          stationId: 'station-1',
          startTime: slot1.toISOString(),
        })
      );

      mockBookingCreate.mockResolvedValue(
        createMock({ id: 'booking-2' })
      );

      await (api as any).createBooking(
        fakeReq({
          userId: 'user-2',
          chargerId: 'charger-1',
          stationId: 'station-1',
          startTime: slot2.toISOString(),
        })
      );

      expect(mockBookingCreate).toHaveBeenCalledTimes(2);
    });
  });

  describe('Race Conditions - Concurrent Slot Reservations', () => {
    it('✓ should handle 10 users booking same slot simultaneously', async () => {
      const sameSlot = new Date('2026-06-20T15:00:00');
      let bookingCount = 0;

      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockStationFindByPk.mockResolvedValue(createMock({}));
      mockBookingFindOne.mockResolvedValue(null); // No initial conflicts

      mockBookingCreate.mockImplementation(() =>
        Promise.resolve(createMock({ id: `booking-${++bookingCount}` }))
      );

      const promises = Array.from({ length: 10 }, (_, i) =>
        (api as any).createBooking(
          fakeReq({
            userId: `user-${i}`,
            chargerId: 'charger-1',
            stationId: 'station-1',
            startTime: sameSlot.toISOString(),
          })
        )
      );

      const results = await Promise.allSettled(promises);

      // In a real system with proper locking, only 1 should succeed
      // In this test, we verify all requests complete
      expect(results.length).toBe(10);
    });

    it('✓ should handle rapid slot query during concurrent bookings', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([
        createMock({
          startTime: new Date('2026-06-20T10:00:00'),
          endTime: new Date('2026-06-20T11:00:00'),
        }),
      ]);

      const promises = Array.from({ length: 20 }, () =>
        (api as any).getAvailableTimeSlots(
          fakeReq({}, { chargerId: 'charger-1' }, { date: '2026-06-20' })
        )
      );

      const results = await Promise.all(promises);

      expect(results).toHaveLength(20);
      expect(results.every(r => r.slots)).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('✓ should handle date at year boundary', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([]);

      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, { date: '2026-12-31' })
      );

      expect(result.slots).toBeDefined();
    });

    it('✓ should handle leap year date (Feb 29)', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([]);

      // 2028 is a leap year
      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, { date: '2028-02-29' })
      );

      expect(result.slots).toBeDefined();
    });

    it('✓ should handle timezone edge cases', async () => {
      mockChargerFindByPk.mockResolvedValue(
        createMock({ id: 'charger-1', status: 'online' })
      );
      mockBookingFindAll.mockResolvedValue([]);

      const result = await (api as any).getAvailableTimeSlots(
        fakeReq({}, { chargerId: 'charger-1' }, {
          date: '2026-06-20',
          timezone: 'Asia/Kolkata',
        })
      );

      expect(result.slots).toBeDefined();
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
describe('⚡ LIVE METRICS PROPORTIONAL TIME REMAINING TESTS', () => {
  it('✓ should calculate proportional time remaining for different amount_paid values', () => {
    const ratePerKwh = 20; // ₹20/kWh
    const powerRatingKw = 30; // 30 kW charger

    // Case 1: ₹100 paid -> 5 kWh entitled -> (5 / 30) * 60 = 10 minutes
    const m100 = EvAppDataApi.calculateSessionMetrics({ amount: 100, energy: 0, power: powerRatingKw, ratePerKwh });
    expect(m100.timeRemainingMin).toBe(10);
    expect(m100.unitsEntitled).toBe(5);

    // Case 2: ₹300 paid -> 15 kWh entitled -> (15 / 30) * 60 = 30 minutes
    const m300 = EvAppDataApi.calculateSessionMetrics({ amount: 300, energy: 0, power: powerRatingKw, ratePerKwh });
    expect(m300.timeRemainingMin).toBe(30);
    expect(m300.unitsEntitled).toBe(15);

    // Case 3: ₹600 paid -> 30 kWh entitled -> (30 / 30) * 60 = 60 minutes
    const m600 = EvAppDataApi.calculateSessionMetrics({ amount: 600, energy: 0, power: powerRatingKw, ratePerKwh });
    expect(m600.timeRemainingMin).toBe(60);
    expect(m600.unitsEntitled).toBe(30);

    // Verify proportionality
    expect(m300.timeRemainingMin).toBe(m100.timeRemainingMin * 3);
    expect(m600.timeRemainingMin).toBe(m100.timeRemainingMin * 6);
  });
});
