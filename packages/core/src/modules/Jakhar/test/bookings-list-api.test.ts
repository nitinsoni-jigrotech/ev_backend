import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FastifyRequest, FastifyReply } from 'fastify';
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';
import { Op } from 'sequelize';

// Mock dependencies
const mockBookingFindAndCountAll = vi.fn();
const mockStationFindAll = vi.fn();

vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: {
    findAndCountAll: (...args: any[]) => mockBookingFindAndCountAll(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: {
    findAll: (...args: any[]) => mockStationFindAll(...args),
  },
}));

describe('Bookings List API Minimized Contract', () => {
  let evAppDataApi: any;
  let mockRequest: any;
  let mockReply: any;

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Minimal mock for EvAppDataApi class
    evAppDataApi = new EvAppDataApi({
      config: { util: { swagger: {} } }
    } as any, { info: vi.fn(), debug: vi.fn(), error: vi.fn() } as any);

    // Mock internal methods
    evAppDataApi.getUserId = vi.fn().mockReturnValue('mock-user-id');
    
    // We want to test toBookingCard implicitly via loadBookingCards, 
    // but loadBookingCards calls station/vehicle/charger loaders which are hard to mock.
    // Instead, we will directly call toBookingCard for unit testing the transformer.
    evAppDataApi.loadBookingCards = vi.fn().mockImplementation(async (bookings: any[]) => {
      // Direct call to static method to test the schema
      return bookings.map(b => (EvAppDataApi as any).toBookingCard(b));
    });

    mockRequest = {
      query: { status: 'upcoming', limit: '10', page: '1' },
      protocol: 'http',
      headers: { host: 'localhost:3000' }
    };
  });

  it('should transform booking to minimized schema', () => {
    const rawBooking = {
      toJSON: () => rawBooking,
      id: 'book-123',
      bookingCode: 'ABC-123', // Should be omitted in top level
      userId: 'user-123', // Should be omitted
      stationId: 'station-123',
      chargerId: 'charger-123', // Should be omitted
      vehicleId: 'veh-123', // Should be omitted
      status: 'upcoming',
      startTime: '2024-01-01T10:00:00Z',
      endTime: '2024-01-01T11:00:00Z',
      connectorType: 'CCS2',
      power: 150,
      energy: 50,
      amount: 1000,
      ratePerKwh: 20,
      chargePercent: 0,
    };

    const result = (EvAppDataApi as any).toBookingCard(rawBooking);

    // Assert exact top level keys (we check if omitted keys are missing)
    expect(result.userId).toBeUndefined();
    expect(result.bookingCode).toBeUndefined();
    expect(result.chargerId).toBeUndefined();
    expect(result.vehicleId).toBeUndefined();
    expect(result.vehicle).toBeUndefined();
    expect(result.statusLabel).toBeUndefined(); // Removed in minimized schema
    expect(result.connectorName).toBeUndefined(); // Removed in minimized schema

    // Assert expected keys
    expect(result.id).toBe('book-123');
    expect(result.stationId).toBe('station-123');
    expect(result.status).toBe('upcoming');
    expect(result.connectorType).toBe('CCS2');
    expect(result.power).toBe(150);
    expect(result.actions).toBeDefined();
    
    // In 'upcoming' state, rateLabel shouldn't necessarily be populated unless 'completed' or 'isLive',
    // but the test asserts standard structure.
    expect(result.rateLabel).toBeNull();
  });

  it('getUserBookings applies correct pagination and search', async () => {
    mockBookingFindAndCountAll.mockResolvedValue({
      rows: [{ id: 'b1', toJSON: () => ({ id: 'b1' }) }],
      count: 1
    });

    const res = await evAppDataApi.getUserBookings(mockRequest as any);
    
    expect(mockBookingFindAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      limit: 10,
      offset: 0
    }));

    expect(res.pagination).toEqual({
      totalItems: 1,
      totalPages: 1,
      currentPage: 1,
      pageSize: 10
    });
  });
});
