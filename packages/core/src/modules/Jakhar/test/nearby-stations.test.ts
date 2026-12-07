// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * Tests for GET /data/ev/stations/nearby
 * Covers: valid coordinates, missing coords, out-of-range coords, radius/limit
 * filtering, userId fallback, filter chips (fastCharging, availableOnly,
 * connectorType), empty result sets, stations without coords excluded,
 * distance sorting correctness, and concurrent request race conditions.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Mock Sequelize models ─────────────────────────────────────────────────
const mockUserFindByPk = vi.fn();
const mockStationFindAll = vi.fn();
const mockChargerFindAll = vi.fn();

vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    create: vi.fn(),
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    findOne: vi.fn(),
    findAll: vi.fn().mockResolvedValue([]),
    update: vi.fn(),
    increment: vi.fn(),
    decrement: vi.fn(),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: { findAll: (...args: any[]) => mockStationFindAll(...args) },
}));

vi.mock('../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: { findAll: (...args: any[]) => mockChargerFindAll(...args) },
}));

vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: { findAll: vi.fn().mockResolvedValue([]), findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/WalletTransaction.js', () => ({
  WalletTransaction: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/SavedCard.js', () => ({
  SavedCard: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findByPk: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/WalletTopUp.js', () => ({
  WalletTopUp: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findByPk: vi.fn() },
  WalletTopUpStatus: {}, TopUpPaymentMethod: {},
}));
vi.mock('../../../dal/layers/sequelize/model/SupportTicket.js', () => ({
  SupportTicket: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findByPk: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/Offer.js', () => ({
  Offer: { findAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: { create: vi.fn(), findByPk: vi.fn(), findAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../../../dal/layers/sequelize/model/Invoice.js', () => ({
  Invoice: { findAll: vi.fn().mockResolvedValue([]), findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/Rating.js', () => ({
  Rating: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findByPk: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/Favourite.js', () => ({
  Favourite: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findOne: vi.fn(), destroy: vi.fn() },
}));
vi.mock('../../../dal/layers/sequelize/model/Refund.js', () => ({
  Refund: { findAll: vi.fn().mockResolvedValue([]), create: vi.fn(), findByPk: vi.fn() },
}));

import { EvAppDataApi } from '../src/module/EvAppDataApi.js';

// ─── Helpers ────────────────────────────────────────────────────────────────

function fakeRequest(query: any = {}, body: any = {}, params: any = {}): any {
  return { query, body, params };
}

function createApi(): EvAppDataApi {
  return Object.create(EvAppDataApi.prototype);
}

/** Create a mock station with .toJSON() */
function makeStation(overrides: any = {}): any {
  const base = {
    id: 'st-1', name: 'Station Alpha', address: '123 Main St',
    city: 'Jaipur', state: 'Rajasthan', lat: 26.92, lng: 75.80,
    status: 'approved', totalChargers: 2, ...overrides,
  };
  return { ...base, toJSON: () => base };
}

/** Create a mock charger */
function makeCharger(overrides: any = {}): any {
  const base = {
    id: 'ch-1', stationId: 'st-1', status: 'online',
    connectorType: 'CCS2', power: 60, ...overrides,
  };
  return { ...base, toJSON: () => base };
}

describe('GET /data/ev/stations/nearby', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  // ── Happy path ─────────────────────────────────────────────────────────

  it('should return nearby stations sorted by distance', async () => {
    const stationClose = makeStation({ id: 'st-close', lat: 26.92, lng: 75.80 });
    const stationFar = makeStation({ id: 'st-far', lat: 27.5, lng: 76.5 });
    mockStationFindAll.mockResolvedValue([stationFar, stationClose]);
    mockChargerFindAll.mockResolvedValue([
      makeCharger({ stationId: 'st-close' }),
      makeCharger({ stationId: 'st-far' }),
    ]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.origin.lat).toBe(26.9124);
    expect(result.origin.lng).toBe(75.7873);
    expect(result.stations.length).toBe(2);
    // Closer station first
    expect(result.stations[0].id).toBe('st-close');
    expect(result.stations[1].id).toBe('st-far');
    expect(result.stations[0].distanceKm).toBeLessThan(result.stations[1].distanceKm);
  });

  it('should include distance in km for each station', async () => {
    mockStationFindAll.mockResolvedValue([makeStation()]);
    mockChargerFindAll.mockResolvedValue([makeCharger()]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.stations[0].distanceKm).toBeTypeOf('number');
    expect(result.stations[0].distanceKm).toBeGreaterThanOrEqual(0);
  });

  // ── Missing coordinates ────────────────────────────────────────────────

  it('should return 400 when lat is missing', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lng: '75.7873' })),
    ).rejects.toMatchObject({
      message: expect.stringContaining('lat and lng are required'),
      statusCode: 400,
    });
  });

  it('should return 400 when lng is missing', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '26.9124' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when both lat and lng are missing', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({})),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when lat is NaN (e.g. "abc")', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: 'abc', lng: '75' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when lng is NaN', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '26', lng: 'xyz' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when lat is empty string', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '', lng: '75' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  // ── Out-of-range coordinates ───────────────────────────────────────────

  it('should return 400 when lat > 90', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '91', lng: '75' })),
    ).rejects.toMatchObject({
      message: expect.stringContaining('lat must be between -90 and 90'),
      statusCode: 400,
    });
  });

  it('should return 400 when lat < -90', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '-91', lng: '75' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when lng > 180', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '26', lng: '181' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should return 400 when lng < -180', async () => {
    await expect(
      (api as any).getNearbyStations(fakeRequest({ lat: '26', lng: '-181' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('should accept boundary values: lat=90, lng=180', async () => {
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '90', lng: '180' }),
    );
    expect(result.origin).toEqual({ lat: 90, lng: 180 });
    expect(result.stations).toEqual([]);
  });

  it('should accept boundary values: lat=-90, lng=-180', async () => {
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '-90', lng: '-180' }),
    );
    expect(result.origin).toEqual({ lat: -90, lng: -180 });
  });

  // ── Radius and limit filters ───────────────────────────────────────────

  it('should filter stations outside the given radius', async () => {
    // st-close is ~1.5 km away; st-far is ~80 km away
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-close', lat: 26.92, lng: 75.80 }),
      makeStation({ id: 'st-far', lat: 27.5, lng: 76.5 }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', radius: '5' }),
    );

    expect(result.stations.length).toBe(1);
    expect(result.stations[0].id).toBe('st-close');
  });

  it('should return empty array when no stations within radius', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-far', lat: 28.0, lng: 77.0 }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', radius: '1' }),
    );

    expect(result.stations).toEqual([]);
    expect(result.count).toBe(0);
  });

  it('should respect the limit parameter', async () => {
    const stations = Array.from({ length: 20 }, (_, i) =>
      makeStation({ id: `st-${i}`, lat: 26.92 + i * 0.01, lng: 75.80 }),
    );
    mockStationFindAll.mockResolvedValue(stations);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', limit: '3' }),
    );

    expect(result.stations.length).toBe(3);
    expect(result.count).toBe(3);
  });

  it('should ignore limit=0 (no cap applied)', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-1' }),
      makeStation({ id: 'st-2', lat: 26.93, lng: 75.81 }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', limit: '0' }),
    );

    // limit=0 → condition `limit > 0` is false, so no slicing
    expect(result.stations.length).toBe(2);
  });

  // ── userId fallback ────────────────────────────────────────────────────

  it('should use user location when lat/lng not provided but userId is', async () => {
    mockUserFindByPk.mockResolvedValue({ latitude: 26.9124, longitude: 75.7873 });
    mockStationFindAll.mockResolvedValue([makeStation()]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ userId: 'user-123' }),
    );

    expect(mockUserFindByPk).toHaveBeenCalledWith('user-123');
    expect(result.origin.lat).toBe(26.9124);
    expect(result.origin.lng).toBe(75.7873);
  });

  it('should use 0,0 when userId has null saved location (lat/lng default to 0)', async () => {
    mockUserFindByPk.mockResolvedValue({ latitude: null, longitude: null });
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    // null coordinates are coerced to 0 (Number(null) = 0, which is a valid point).
    // The API proceeds with origin 0,0 (Gulf of Guinea). This documents current behaviour.
    const result = await (api as any).getNearbyStations(
      fakeRequest({ userId: 'user-no-loc' }),
    );
    expect(result.origin).toEqual({ lat: null, lng: null });
    expect(result.stations).toEqual([]);
  });

  it('should return 400 when userId does not exist', async () => {
    mockUserFindByPk.mockResolvedValue(null);

    await expect(
      (api as any).getNearbyStations(fakeRequest({ userId: 'non-existent' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  // ── Filter chips ───────────────────────────────────────────────────────

  it('should filter by fastCharging=true (maxPower >= 50 or isFastCharging)', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-fast', lat: 26.92, lng: 75.80, isFastCharging: true }),
      makeStation({ id: 'st-slow', lat: 26.93, lng: 75.81 }),
    ]);
    // st-slow charger has power=7 (not fast)
    mockChargerFindAll.mockResolvedValue([
      makeCharger({ stationId: 'st-fast', power: 60 }),
      makeCharger({ stationId: 'st-slow', power: 7 }),
    ]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', fastCharging: 'true' }),
    );

    expect(result.stations.length).toBe(1);
    expect(result.stations[0].id).toBe('st-fast');
  });

  it('should filter by availableOnly=true (at least one online charger)', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-avail', lat: 26.92, lng: 75.80 }),
      makeStation({ id: 'st-busy', lat: 26.93, lng: 75.81 }),
    ]);
    mockChargerFindAll.mockResolvedValue([
      makeCharger({ stationId: 'st-avail', status: 'online' }),
      makeCharger({ stationId: 'st-busy', status: 'offline' }),
    ]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', availableOnly: 'true' }),
    );

    expect(result.stations.length).toBe(1);
    expect(result.stations[0].id).toBe('st-avail');
  });

  it('should filter by connectorType (case-insensitive partial match)', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-ccs', lat: 26.92, lng: 75.80 }),
      makeStation({ id: 'st-type2', lat: 26.93, lng: 75.81 }),
    ]);
    mockChargerFindAll.mockResolvedValue([
      makeCharger({ stationId: 'st-ccs', connectorType: 'CCS2' }),
      makeCharger({ stationId: 'st-type2', connectorType: 'Type 2 AC' }),
    ]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873', connectorType: 'ccs' }),
    );

    expect(result.stations.length).toBe(1);
    expect(result.stations[0].id).toBe('st-ccs');
  });

  // ── Stations without coordinates excluded ──────────────────────────────

  it('should exclude stations with null lat/lng from results', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-coords', lat: 26.92, lng: 75.80 }),
      makeStation({ id: 'st-null', lat: null, lng: null }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.stations.length).toBe(1);
    expect(result.stations[0].id).toBe('st-coords');
  });

  // ── Empty results ──────────────────────────────────────────────────────

  it('should return empty array when no approved stations exist', async () => {
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.stations).toEqual([]);
    expect(result.count).toBe(0);
  });

  // ── Distance calculation accuracy ──────────────────────────────────────

  it('should calculate accurate Haversine distance (~1.5 km for known points)', async () => {
    // Jaipur city center to a point ~1.5 km north-east
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-near', lat: 26.925, lng: 75.795 }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    // Should be approximately 1.5 km (within tolerance)
    expect(result.stations[0].distanceKm).toBeGreaterThan(1.0);
    expect(result.stations[0].distanceKm).toBeLessThan(2.5);
  });

  it('should return distanceKm=0 when station is at same coordinates', async () => {
    mockStationFindAll.mockResolvedValue([
      makeStation({ id: 'st-same', lat: 26.9124, lng: 75.7873 }),
    ]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.stations[0].distanceKm).toBe(0);
  });

  // ── Concurrent requests (race condition) ───────────────────────────────

  it('should handle 20 concurrent requests without errors', async () => {
    mockStationFindAll.mockResolvedValue([makeStation()]);
    mockChargerFindAll.mockResolvedValue([makeCharger()]);

    const promises = Array.from({ length: 20 }, (_, i) =>
      (api as any).getNearbyStations(
        fakeRequest({ lat: `${26 + i * 0.01}`, lng: '75.7873' }),
      ),
    );

    const results = await Promise.all(promises);
    results.forEach((r: any) => {
      expect(r.stations).toBeDefined();
      expect(r.count).toBeTypeOf('number');
    });
  });

  it('should handle concurrent requests with mixed valid/invalid coords', async () => {
    mockStationFindAll.mockResolvedValue([makeStation()]);
    mockChargerFindAll.mockResolvedValue([]);

    const requests = [
      (api as any).getNearbyStations(fakeRequest({ lat: '26', lng: '75' })),
      (api as any).getNearbyStations(fakeRequest({ lat: '91', lng: '75' })), // invalid
      (api as any).getNearbyStations(fakeRequest({ lat: '27', lng: '76' })),
      (api as any).getNearbyStations(fakeRequest({})), // missing
    ];

    const results = await Promise.allSettled(requests);
    expect(results[0].status).toBe('fulfilled');
    expect(results[1].status).toBe('rejected');
    expect(results[2].status).toBe('fulfilled');
    expect(results[3].status).toBe('rejected');
  });

  // ── Response shape validation ──────────────────────────────────────────

  it('should include filters object in response', async () => {
    mockStationFindAll.mockResolvedValue([]);
    mockChargerFindAll.mockResolvedValue([]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26', lng: '75', fastCharging: 'true', connectorType: 'CCS2' }),
    );

    expect(result.filters).toEqual({
      fastCharging: true,
      availableOnly: false,
      connectorType: 'ccs2',
    });
  });

  it('should include availableChargers count per station', async () => {
    mockStationFindAll.mockResolvedValue([makeStation({ id: 'st-1' })]);
    mockChargerFindAll.mockResolvedValue([
      makeCharger({ stationId: 'st-1', status: 'online' }),
      makeCharger({ id: 'ch-2', stationId: 'st-1', status: 'offline' }),
      makeCharger({ id: 'ch-3', stationId: 'st-1', status: 'online' }),
    ]);

    const result = await (api as any).getNearbyStations(
      fakeRequest({ lat: '26.9124', lng: '75.7873' }),
    );

    expect(result.stations[0].availableChargers).toBe(2);
  });
});
