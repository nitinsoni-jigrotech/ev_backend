// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * Comprehensive tests for EV App Data API
 * Coverage: Validation, edge cases, race conditions, error handling
 * 
 * Test Strategy:
 * 1. Schema validation (missing/invalid fields)
 * 2. Business logic validation (charger availability, booking conflicts)
 * 3. Edge cases (boundary values, empty results, null handling)
 * 4. Race conditions (concurrent bookings, wallet deductions)
 * 5. Error handling (404s, 400s, 409s, DB failures)
 * 6. Data integrity (refunds, payments, invoice generation)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Mock all Sequelize models ─────────────────────────────────────────────
const mockUserCreate = vi.fn();
const mockUserFindByPk = vi.fn();
const mockUserFindOne = vi.fn();
const mockUserFindAll = vi.fn();
const mockUserUpdate = vi.fn();

const mockStationCreate = vi.fn();
const mockStationFindByPk = vi.fn();
const mockStationFindOne = vi.fn();
const mockStationFindAll = vi.fn();
const mockStationUpdate = vi.fn();

const mockChargerCreate = vi.fn();
const mockChargerFindByPk = vi.fn();
const mockChargerFindAll = vi.fn();
const mockChargerUpdate = vi.fn();

const mockBookingCreate = vi.fn();
const mockBookingFindByPk = vi.fn();
const mockBookingFindOne = vi.fn();
const mockBookingFindAll = vi.fn();
const mockBookingUpdate = vi.fn();
const mockBookingDestroy = vi.fn();

const mockVehicleCreate = vi.fn();
const mockVehicleFindByPk = vi.fn();
const mockVehicleFindAll = vi.fn();
const mockVehicleUpdate = vi.fn();
const mockVehicleDestroy = vi.fn();

const mockOfferFindOne = vi.fn();
const mockOfferFindAll = vi.fn();
const mockOfferUpdate = vi.fn();

const mockWalletTransactionCreate = vi.fn();
const mockWalletTransactionFindAll = vi.fn();

const mockInvoiceCreate = vi.fn();
const mockInvoiceFindOne = vi.fn();
const mockInvoiceFindAll = vi.fn();

const mockRatingCreate = vi.fn();
const mockRatingFindAll = vi.fn();

const mockFavouriteCreate = vi.fn();
const mockFavouriteFindOne = vi.fn();
const mockFavouriteFindAll = vi.fn();
const mockFavouriteFindByPk = vi.fn();
const mockFavouriteDestroy = vi.fn();

const mockSupportTicketCreate = vi.fn();
const mockSupportTicketFindByPk = vi.fn();
const mockSupportTicketFindAll = vi.fn();
const mockSupportTicketUpdate = vi.fn();

// Mock implementation that returns chainable objects
const createMockInstance = (data: any) => ({
  ...data,
  toJSON: () => data,
  update: vi.fn().mockResolvedValue({ ...data }),
  destroy: vi.fn().mockResolvedValue(true),
  save: vi.fn().mockResolvedValue(data),
});

vi.mock('../../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    create: (...args: any[]) => mockUserCreate(...args),
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    findOne: (...args: any[]) => mockUserFindOne(...args),
    findAll: (...args: any[]) => mockUserFindAll(...args),
    update: (...args: any[]) => mockUserUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: {
    create: (...args: any[]) => mockStationCreate(...args),
    findByPk: (...args: any[]) => mockStationFindByPk(...args),
    findOne: (...args: any[]) => mockStationFindOne(...args),
    findAll: (...args: any[]) => mockStationFindAll(...args),
    update: (...args: any[]) => mockStationUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: {
    create: (...args: any[]) => mockChargerCreate(...args),
    findByPk: (...args: any[]) => mockChargerFindByPk(...args),
    findAll: (...args: any[]) => mockChargerFindAll(...args),
    update: (...args: any[]) => mockChargerUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    create: (...args: any[]) => mockBookingCreate(...args),
    findByPk: (...args: any[]) => mockBookingFindByPk(...args),
    findOne: (...args: any[]) => mockBookingFindOne(...args),
    findAll: (...args: any[]) => mockBookingFindAll(...args),
    update: (...args: any[]) => mockBookingUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: {
    create: (...args: any[]) => mockVehicleCreate(...args),
    findByPk: (...args: any[]) => mockVehicleFindByPk(...args),
    findAll: (...args: any[]) => mockVehicleFindAll(...args),
    update: (...args: any[]) => mockVehicleUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Offer.js', () => ({
  Offer: {
    findOne: (...args: any[]) => mockOfferFindOne(...args),
    findAll: (...args: any[]) => mockOfferFindAll(...args),
    update: (...args: any[]) => mockOfferUpdate(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: {
    create: (...args: any[]) => mockWalletTransactionCreate(...args),
    findAll: (...args: any[]) => mockWalletTransactionFindAll(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Invoice.js', () => ({
  Invoice: {
    create: (...args: any[]) => mockInvoiceCreate(...args),
    findOne: (...args: any[]) => mockInvoiceFindOne(...args),
    findAll: (...args: any[]) => mockInvoiceFindAll(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Rating.js', () => ({
  Rating: {
    create: (...args: any[]) => mockRatingCreate(...args),
    findAll: (...args: any[]) => mockRatingFindAll(...args),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/Favourite.js', () => ({
  Favourite: {
    create: (...args: any[]) => mockFavouriteCreate(...args),
    findOne: (...args: any[]) => mockFavouriteFindOne(...args),
    findAll: (...args: any[]) => mockFavouriteFindAll(...args),
    findByPk: (...args: any[]) => mockFavouriteFindByPk(...args),
    count: vi.fn().mockResolvedValue(0),
  },
}));

vi.mock('../../../../dal/layers/sequelize/model/SupportTicket.js', () => ({
  SupportTicket: {
    create: (...args: any[]) => mockSupportTicketCreate(...args),
    findByPk: (...args: any[]) => mockSupportTicketFindByPk(...args),
    findAll: (...args: any[]) => mockSupportTicketFindAll(...args),
    update: (...args: any[]) => mockSupportTicketUpdate(...args),
  },
}));

// Import the API class (after mocks)
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

function fakeRequest(body: any = {}, params: any = {}, query: any = {}): any {
  return { body, params, query };
}

function createApi(): EvAppDataApi {
  const api = Object.create(EvAppDataApi.prototype);
  return api;
}

// ══════════════════════════════════════════════════════════════════════════════
// BOOKING TESTS - Validation, Race Conditions, Error Handling
// ══════════════════════════════════════════════════════════════════════════════

describe('Booking API - Comprehensive Tests', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /data/ev/bookings - Create Booking', () => {
    const validBookingData = {
      userId: 'user-1',
      stationId: 'station-1',
      chargerId: 'charger-1',
      vehicleId: 'vehicle-1',
      startTime: new Date(Date.now() + 3600000).toISOString(),
      connectorType: 'CCS2',
      power: 150,
      estimatedStayMinutes: 60,
    };

    it('should create a booking successfully with valid data', async () => {
      const mockCharger = createMockInstance({
        id: 'charger-1',
        status: 'online',
        power: 150,
        connectorType: 'CCS2',
        name: 'A1',
      });
      const mockStation = createMockInstance({
        id: 'station-1',
        name: 'Test Station',
        pricePerUnit: 10,
      });
      const mockBooking = createMockInstance({
        id: 'booking-1',
        ...validBookingData,
        status: 'confirmed',
        amount: 150,
      });

      mockChargerFindByPk.mockResolvedValue(mockCharger);
      mockStationFindByPk.mockResolvedValue(mockStation);
      mockBookingCreate.mockResolvedValue(mockBooking);

      const result = await (api as any).createBooking(fakeRequest(validBookingData));

      expect(result.message).toBe('Booking confirmed');
      expect(result.booking).toBeDefined();
      expect(mockBookingCreate).toHaveBeenCalledOnce();
    });

    it('should reject booking when charger is offline', async () => {
      const mockCharger = createMockInstance({
        id: 'charger-1',
        status: 'inactive',
      });

      mockChargerFindByPk.mockResolvedValue(mockCharger);

      await expect(
        (api as any).createBooking(fakeRequest(validBookingData))
      ).rejects.toMatchObject({
        message: 'Charger not available',
        statusCode: 400,
      });

      expect(mockBookingCreate).not.toHaveBeenCalled();
    });

    it('should reject booking when charger does not exist', async () => {
      mockChargerFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).createBooking(fakeRequest(validBookingData))
      ).rejects.toMatchObject({
        message: 'Charger not available',
        statusCode: 400,
      });
    });

    it('should apply offer discount correctly', async () => {
      const mockCharger = createMockInstance({ id: 'charger-1', status: 'online' });
      const mockStation = createMockInstance({ id: 'station-1', pricePerUnit: 10 });
      const mockOffer = createMockInstance({
        id: 'offer-1',
        code: 'SAVE50',
        discountType: 'percentage',
        value: 50,
        maxUses: 0,
        usedCount: 0,
        status: 'active',
      });

      mockChargerFindByPk.mockResolvedValue(mockCharger);
      mockStationFindByPk.mockResolvedValue(mockStation);
      mockOfferFindOne.mockResolvedValue(mockOffer);
      mockBookingCreate.mockResolvedValue(createMockInstance({ id: 'booking-1' }));

      const bookingWithOffer = {
        ...validBookingData,
        offerCode: 'SAVE50',
        amount: 100,
      };

      await (api as any).createBooking(fakeRequest(bookingWithOffer));

      const createCall = mockBookingCreate.mock.calls[0][0];
      // 50% discount: 100 -> 50
      expect(createCall.amount).toBe(50);
      expect(mockOffer.update).toHaveBeenCalledWith({ usedCount: 1 });
    });
