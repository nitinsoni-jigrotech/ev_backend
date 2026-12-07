import { describe, it, expect, vi } from 'vitest';
import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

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

describe('Bookings List API Performance Test', () => {
  it('should format 10,000 bookings quickly', async () => {
    const evAppDataApi = new EvAppDataApi({
      config: { util: { swagger: {} } }
    } as any, { 
      route: vi.fn(),
      addSchema: vi.fn(),
      addHook: vi.fn(),
      register: vi.fn(),
      setErrorHandler: vi.fn()
    } as any, { 
      info: vi.fn(), 
      debug: vi.fn(), 
      error: vi.fn(),
      getSubLogger: vi.fn().mockReturnValue({ info: vi.fn(), debug: vi.fn(), error: vi.fn() })
    } as any);

    (evAppDataApi as any).getUserId = vi.fn().mockReturnValue('mock-user-id');
    
    // We will bypass DB loading and just test the mapping CPU performance
    (evAppDataApi as any).loadBookingCards = vi.fn().mockImplementation(async (bookings: any[]) => {
      return bookings.map((b: any) => (EvAppDataApi as any).toBookingCard(b));
    });

    const mockRequest = {
      query: { status: 'all', limit: '10000', page: '1' },
      protocol: 'http',
      headers: { host: 'localhost:3000' }
    };

    // Generate 10,000 dummy bookings
    const mockBookings = Array.from({ length: 10000 }).map((_, i) => ({
      toJSON: function() { return this; },
      id: `book-${i}`,
      stationId: `station-${i % 100}`,
      status: i % 2 === 0 ? 'completed' : 'upcoming',
      startTime: new Date().toISOString(),
      connectorType: 'CCS2',
      power: 150,
      energy: 50,
      amount: 1000,
    }));

    mockBookingFindAndCountAll.mockResolvedValue({
      rows: mockBookings,
      count: 10000
    });

    const startTime = performance.now();
    
    // Run the function
    const res = await evAppDataApi.getUserBookings(mockRequest as any);
    
    const endTime = performance.now();
    const duration = endTime - startTime;

    console.log(`Formatted 10,000 bookings in ${duration.toFixed(2)} ms`);
    
    expect(res.data.length).toBe(10000);
    // Standard expectation: should map 10,000 items in less than 500ms
    expect(duration).toBeLessThan(500); 
  });
});
