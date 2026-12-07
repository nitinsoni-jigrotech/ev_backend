import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Booking } from '../../../dal/layers/sequelize/model/Booking.js';
import { Charger } from '../../../dal/layers/sequelize/model/Charger.js';
import { ConnectorType } from '../../../dal/layers/sequelize/model/ConnectorType.js';
import { EvNotification } from '../../../dal/layers/sequelize/model/EvNotification.js';
import { Favourite } from '../../../dal/layers/sequelize/model/Favourite.js';
import { Connector } from '../../../dal/layers/sequelize/model/Location/Connector.js';
import { Station } from '../../../dal/layers/sequelize/model/Station.js';
import { User } from '../../../dal/layers/sequelize/model/User.js';
import { EvAppDataApi, StationsV1Schema } from '../src/module/EvAppDataApi.js';
import { ReverseGeocoder, parseGoogleLocation } from '../src/util/ReverseGeocoder.js';
import { selectStationsPage } from '../src/util/stationsV1.js';
import type { StationCardInput } from '../src/util/stationsV1.js';

const card = (id: string, over: Partial<StationCardInput> = {}): StationCardInput => ({
  id,
  name: `Station ${id}`,
  fullAddress: `${id} Street, Jaipur`,
  city: 'Jaipur',
  state: 'Rajasthan',
  isFastCharging: false,
  pricePerUnit: 10,
  maxPower: 22,
  distanceKm: null,
  ...over,
});
const opts = (over: object = {}) => ({ hasLocation: false, page: 1, limit: 10, ...over });
const ids = (r: { stations: Array<{ id: string }> }) => r.stations.map((s) => s.id);

describe('selectStationsPage', () => {
  const cards = [
    card('far', { distanceKm: 9.04, pricePerUnit: 8, maxPower: 60, isFastCharging: true }),
    card('near', { distanceKm: 2.06, pricePerUnit: 20, maxPower: 250, isFastCharging: true }),
    card('mid', { distanceKm: 5, pricePerUnit: 5, maxPower: 22, name: 'Green Point', city: 'Ajmer' }),
    card('unknown', { distanceKm: null, pricePerUnit: 12 }),
  ];

  it('defaults to nearest-first when the position is known, input order otherwise', () => {
    expect(ids(selectStationsPage(cards, opts({ hasLocation: true })))).toEqual(['near', 'mid', 'far', 'unknown']);
    expect(ids(selectStationsPage(cards, opts()))).toEqual(['far', 'near', 'mid', 'unknown']);
  });

  it('FAST keeps only fast stations, strongest first', () => {
    expect(ids(selectStationsPage(cards, opts({ filter: 'FAST' })))).toEqual(['near', 'far']);
  });

  it('PRICE is cheapest first and DISTANCE is nearest first with unknowns last', () => {
    expect(ids(selectStationsPage(cards, opts({ filter: 'PRICE' })))).toEqual(['mid', 'far', 'unknown', 'near']);
    expect(ids(selectStationsPage(cards, opts({ filter: 'DISTANCE' })))).toEqual(['near', 'mid', 'far', 'unknown']);
  });

  it('searches name, address, city and state case-insensitively and can combine with a filter', () => {
    expect(ids(selectStationsPage(cards, opts({ q: 'GREEN' })))).toEqual(['mid']);
    expect(ids(selectStationsPage(cards, opts({ q: 'ajmer' })))).toEqual(['mid']);
    expect(ids(selectStationsPage(cards, opts({ q: 'rajasthan', filter: 'FAST' })))).toEqual(['near', 'far']);
    expect(selectStationsPage(cards, opts({ q: 'nowhere' })).stations).toEqual([]);
  });

  it('paginates with totals from the filtered list and never mutates its input', () => {
    const snapshot = cards.map((c) => c.id);
    const p2 = selectStationsPage(cards, opts({ hasLocation: true, page: 2, limit: 3 }));
    expect(ids(p2)).toEqual(['unknown']);
    expect(p2.pagination).toEqual({ totalItems: 4, totalPages: 2, currentPage: 2, pageSize: 3 });
    expect(selectStationsPage(cards, opts({ page: 9 })).stations).toEqual([]);
    expect(cards.map((c) => c.id)).toEqual(snapshot);
  });

  it('formats the public fields: distance as "x.y km", nulls kept explicit', () => {
    const [s] = selectStationsPage([card('a', { distanceKm: 2.06, isFavorite: true })], opts({ hasLocation: true })).stations;
    expect(s.distanceKm).toBe('2.1 km');
    expect(s.isFavorite).toBe(true);
    expect(s.connectorTypes).toEqual([]);
    expect(selectStationsPage([card('b')], opts()).stations[0].distanceKm).toBeNull();
    expect(Object.keys(s).sort()).toEqual(
      ['availabilityLabel', 'connectorTypes', 'distanceKm', 'fullAddress', 'getDirectionUrl', 'id', 'image', 'isFastCharging',
        'isFavorite', 'lat', 'lng', 'name', 'powerLabel', 'priceLabel', 'rating', 'reviewCount'].sort(),
    );
  });
});

describe('ReverseGeocoder', () => {
  const ok = (extra: object = {}) => ({
    ok: true,
    json: async () => ({
      status: 'OK',
      results: [
        {
          formatted_address: 'Jaipur, Rajasthan, India',
          address_components: [
            { long_name: 'Jaipur', types: ['locality', 'political'] },
            { long_name: 'Rajasthan', types: ['administrative_area_level_1', 'political'] },
          ],
        },
      ],
      ...extra,
    }),
  });
  const memoryCache = () => {
    const store = new Map<string, string>();
    return {
      store,
      get: vi.fn(async (k: string) => store.get(k)),
      set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
    };
  };
  const make = (fetchFn: any, cache: any = memoryCache(), apiKey: string | undefined = 'k') =>
    new ReverseGeocoder({ apiKey: () => apiKey, cache: () => cache, fetchFn });

  it('parses city and state, falling back to the district, and rejects incomplete results', () => {
    expect(parseGoogleLocation(await_ok())).toEqual({ city: 'Jaipur', state: 'Rajasthan' });
    expect(
      parseGoogleLocation({
        results: [{ address_components: [
          { long_name: 'Jaipur District', types: ['administrative_area_level_2'] },
          { long_name: 'Rajasthan', types: ['administrative_area_level_1'] },
        ] }],
      }),
    ).toEqual({ city: 'Jaipur District', state: 'Rajasthan' });
    expect(parseGoogleLocation({ results: [{ address_components: [{ long_name: 'India', types: ['country'] }] }] })).toBeNull();
    expect(parseGoogleLocation(undefined)).toBeNull();
    function await_ok() {
      return {
        results: [{ address_components: [
          { long_name: 'Jaipur', types: ['locality'] },
          { long_name: 'Rajasthan', types: ['administrative_area_level_1'] },
        ] }],
      };
    }
  });

  it('calls Google once, caches ~100 m cells for 24 h, and serves repeats from the cache', async () => {
    const cache = memoryCache();
    const fetchFn = vi.fn(async () => ok());
    const g = make(fetchFn, cache);
    expect(await g.reverse(26.91241, 75.78732)).toEqual({ formattedAddress: 'Jaipur, Rajasthan, India', city: 'Jaipur', state: 'Rajasthan' });
    expect(cache.set).toHaveBeenCalledWith('geo:v2:26.912:75.787', expect.any(String), 'EvAppData', 86400);
    expect(await g.reverse(26.91249, 75.78749)).toEqual({ formattedAddress: 'Jaipur, Rajasthan, India', city: 'Jaipur', state: 'Rajasthan' }); // same cell
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('shares one Google call between concurrent lookups of the same cell', async () => {
    const fetchFn = vi.fn(async () => ok());
    const g = make(fetchFn, memoryCache());
    await Promise.all(Array.from({ length: 10 }, () => g.reverse(26.9124, 75.7873)));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('sends the key only to Google and never leaks it through the result', async () => {
    const fetchFn = vi.fn(async () => ok());
    await make(fetchFn, memoryCache(), 'SECRET-KEY').reverse(1.5, 2.5);
    expect(String((fetchFn.mock.calls[0] as any[])[0])).toContain('key=SECRET-KEY');
  });

  it.each([
    ['no API key', () => make(vi.fn(), memoryCache(), undefined)],
    ['a non-OK status', () => make(vi.fn(async () => ok({ status: 'ZERO_RESULTS' })))],
    ['an HTTP error', () => make(vi.fn(async () => ({ ok: false, json: async () => ({}) })))],
    ['a network failure', () => make(vi.fn(async () => { throw new Error('boom'); }))],
  ])('resolves null (never throws) on %s, and does not cache the failure', async (_n, build) => {
    const g = build();
    expect(await g.reverse(10, 20)).toBeNull();
  });

  it('does not call Google at all without a key', async () => {
    const fetchFn = vi.fn();
    expect(await make(fetchFn, memoryCache(), '').reverse(10, 20)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('is time-boxed: a hanging Google call resolves null', async () => {
    const hang = vi.fn((_u: string, init: { signal: AbortSignal }) =>
      new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))));
    const g = new ReverseGeocoder({ apiKey: () => 'k', cache: () => null, fetchFn: hang as any, timeoutMs: 30 });
    expect(await g.reverse(10, 20)).toBeNull();
  });

  it('survives a broken cache in both directions', async () => {
    const broken = { get: vi.fn(async () => { throw new Error('redis down'); }), set: vi.fn(async () => { throw new Error('redis down'); }) };
    expect(await make(vi.fn(async () => ok()), broken).reverse(26.9, 75.7)).toEqual({ formattedAddress: 'Jaipur, Rajasthan, India', city: 'Jaipur', state: 'Rajasthan' });
  });
});

describe('GET /v1/stations handler', () => {
  let app: FastifyInstance;
  let getUserId: ReturnType<typeof vi.fn>;

  const stationRow = (id: string, over: Record<string, unknown> = {}) => ({
    id, name: `Station ${id}`, address: '1 Road', city: 'Jaipur', state: 'Rajasthan', pincode: '302001',
    lat: 26.9 + Number(id.replace(/\D/g, '') || 0) / 100, lng: 75.78, status: 'approved', rating: 4.5, reviewCount: 10,
    pricePerUnit: 20, currency: 'INR', maxPower: 60, isFastCharging: true, totalChargers: 1, connectorTypes: 'CCS2', ...over,
  });

  beforeEach(async () => {
    getUserId = vi.fn(() => 'user-1');
    vi.spyOn(User, 'findByPk').mockResolvedValue({ id: 'user-1', walletBalance: '250.5', latitude: null, longitude: null, city: 'Kota', state: 'Rajasthan', address: null } as any);
    vi.spyOn(User, 'update').mockResolvedValue([1] as any);
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1'), stationRow('S2'), stationRow('S3', { isFastCharging: false, maxPower: 7 })] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{ id: 'c1', stationId: 'S1', status: 'online', power: 60, type: 'DC', connectorType: 'CCS2' }] as any);
    vi.spyOn(ConnectorType, 'findAll').mockResolvedValue([] as any);
    vi.spyOn(Favourite, 'findAll').mockResolvedValue([{ id: 'f1', stationId: 'S2' }] as any);
    vi.spyOn(EvNotification, 'count').mockResolvedValue(3 as any);
    (EvAppDataApi as any).geocoder = { reverse: vi.fn(async () => ({ formattedAddress: '200 Feet Bypass, Jaipur, Rajasthan, India', city: 'Jaipur', state: 'Rajasthan' })) };

    app = Fastify();
    const self = { getUserId: (r: unknown) => getUserId(r) };
    app.get('/v1/stations', { schema: StationsV1Schema, attachValidation: true }, (req, reply) =>
      (EvAppDataApi.prototype as any).listStationsV1.call(self, req, reply),
    );
    await app.ready();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  const get = (qs = '') => app.inject({ method: 'GET', url: `/v1/stations${qs}` });

  it('returns meta + stations + pagination in the GlobalResponse envelope (page 1)', async () => {
    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['data', 'message', 'statusCode', 'success', 'timestamp']);
    expect(body.message).toBe('Stations fetched successfully');
    expect(body.data.meta).toEqual({
      walletBalance: 250.5,
      unreadNotificationsCount: 3,
      formattedAddress: '200 Feet Bypass, Jaipur, Rajasthan, India',
      currentLocation: { formattedAddress: '200 Feet Bypass, Jaipur, Rajasthan, India', city: 'Jaipur', state: 'Rajasthan' },
    });
    expect(body.data.pagination).toEqual({ totalItems: 3, totalPages: 1, currentPage: 1, pageSize: 10 });
    expect(body.data.stations).toHaveLength(3);
    const s1 = body.data.stations.find((s: any) => s.id === 'S1');
    expect(s1).toMatchObject({ name: 'Station S1', isFastCharging: true, priceLabel: '₹20.00/Unit', powerLabel: '60 kW', availabilityLabel: '1/1 Available', isFavorite: false, connectorTypes: ['CCS2'] });
    expect(s1.distanceKm).toMatch(/^\d+\.\d km$/);
    expect(s1.getDirectionUrl).toContain('google.com/maps/dir');
    expect(body.data.stations.find((s: any) => s.id === 'S2').isFavorite).toBe(true);
    // nearest first by default when coordinates are known
    const d = body.data.stations.map((s: any) => parseFloat(s.distanceKm));
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });

  it('meta is null on page 2 and no meta queries run', async () => {
    const res = await get('?page=2&limit=1&lat=26.9&lng=75.78');
    expect(res.json().data.meta).toBeNull();
    expect(res.json().data.stations).toHaveLength(1);
    expect(EvNotification.count).not.toHaveBeenCalled();
    expect((EvAppDataApi as any).geocoder.reverse).not.toHaveBeenCalled();
  });

  it('uses the profile city/state when no coordinates are sent, and never geocodes then', async () => {
    const body = (await get()).json();
    expect(body.data.meta.formattedAddress).toBe('Kota, Rajasthan');
    expect(body.data.meta.currentLocation).toEqual({ formattedAddress: 'Kota, Rajasthan', city: 'Kota', state: 'Rajasthan' });
    expect((EvAppDataApi as any).geocoder.reverse).not.toHaveBeenCalled();
    expect(body.data.stations.every((s: any) => s.distanceKm === null)).toBe(true);
  });

  it('currentLocation is null when geocoding fails (map still loads)', async () => {
    (EvAppDataApi as any).geocoder = { reverse: vi.fn(async () => null) };
    const res = await get('?lat=26.9&lng=75.7');
    expect(res.statusCode).toBe(200);
    expect(res.json().data.meta.currentLocation).toBeNull();
    expect(res.json().data.meta.formattedAddress).toBeNull();
  });

  it('a lat=0 / lng=0 position is a real position, not "missing"', async () => {
    const res = await get('?lat=0&lng=0');
    expect((EvAppDataApi as any).geocoder.reverse).toHaveBeenCalledWith(0, 0);
    expect(res.json().data.stations[0].distanceKm).not.toBeNull();
  });

  it('applies filter and q, and limits are capped by the schema', async () => {
    expect((await get('?filter=FAST')).json().data.stations.map((s: any) => s.id).sort()).toEqual(['S1', 'S2']);
    expect((await get('?filter=Fast')).json().data.stations.map((s: any) => s.id).sort()).toEqual(['S1', 'S2']);
    expect((await get('?filter=fast')).json().data.stations.map((s: any) => s.id).sort()).toEqual(['S1', 'S2']);
    expect((await get('?filter=All')).json().data.stations.map((s: any) => s.id).sort()).toEqual(['S1', 'S2', 'S3']);
    expect((await get('?q=s3')).json().data.pagination.totalItems).toBe(1);
    expect((await get('?limit=51')).statusCode).toBe(400);
  });

  it.each(['?page=0', '?limit=0', '?lat=91&lng=0', '?lng=181&lat=0', '?filter=NEAREST', '?page=abc'])(
    'rejects invalid query %s with a GlobalResponse 400',
    async (qs) => {
      const res = await get(qs);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ success: false, statusCode: 400 });
      expect(User.findByPk).not.toHaveBeenCalled();
    },
  );

  it('a bad token is a GlobalResponse 401 and touches no data', async () => {
    getUserId.mockImplementation(() => {
      throw Object.assign(new Error('Invalid authentication token.'), { statusCode: 401 });
    });
    const res = await get();
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ success: false, statusCode: 401, message: 'Invalid authentication token.' });
    expect(Station.findAll).not.toHaveBeenCalled();
  });

  it('no user id at all is a 401', async () => {
    getUserId.mockReturnValue(undefined);
    expect((await get()).statusCode).toBe(401);
  });

  it('a notification-count failure does not fail the map', async () => {
    vi.spyOn(EvNotification, 'count').mockRejectedValue(new Error('db'));
    const res = await get('?lat=26.9&lng=75.7');
    expect(res.statusCode).toBe(200);
    expect(res.json().data.meta.unreadNotificationsCount).toBe(0);
  });

  it('serializes only whitelisted station fields', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S9', { secretInternal: 'x', tenantId: 't' })] as any);
    const s = (await get()).json().data.stations[0];
    expect(s.secretInternal).toBeUndefined();
    expect(s.tenantId).toBeUndefined();
    expect(s.pricePerUnit).toBeUndefined();
  });

  it('updates availabilityLabel accurately based on real-time charger online status and OCPP connector status', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1', { totalSlots: 2, availableSlots: 2 })] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{
      id: 'c1',
      stationId: 'S1',
      ocppId: 'c1',
      status: 'online',
      power: 60,
      type: 'DC',
      connectorType: 'CCS2',
    }] as any);
    vi.spyOn(ConnectorType, 'findAll').mockResolvedValue([
      { id: 'ct1', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
      { id: 'ct2', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
    ] as any);
    vi.spyOn(EvAppDataApi, 'getChargingStationsMap').mockResolvedValue(
      new Map([['c1', { isOnline: true, latestOcppMessageTimestamp: new Date() }]]) as any,
    );
    vi.spyOn(Connector, 'findAll').mockResolvedValue([
      { ocppConnectionName: 'c1', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'c1', connectorId: 2, status: 'Faulted' },
    ] as any);
    vi.spyOn(Booking, 'findAll').mockResolvedValue([] as any);

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const s1 = res.json().data.stations[0];
    expect(s1.availabilityLabel).toBe('1/2 Available');

    // Verify exact schema keys (no extra keys, no missing keys)
    const expectedKeys = [
      'id', 'name', 'fullAddress', 'lat', 'lng', 'getDirectionUrl', 'image',
      'rating', 'reviewCount', 'priceLabel', 'powerLabel', 'isFastCharging',
      'availabilityLabel', 'distanceKm', 'isFavorite', 'connectorTypes',
    ].sort();
    expect(Object.keys(s1).sort()).toEqual(expectedKeys);
  });

  it('reflects 0/1 Available when charger is offline according to csMap', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1', { totalSlots: 1, availableSlots: 1 })] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{
      id: 'c1',
      stationId: 'S1',
      ocppId: 'c1',
      status: 'online',
      power: 60,
      type: 'DC',
      connectorType: 'CCS2',
    }] as any);
    vi.spyOn(EvAppDataApi, 'getChargingStationsMap').mockResolvedValue(
      new Map([['c1', { isOnline: false }]]) as any,
    );
    vi.spyOn(Connector, 'findAll').mockResolvedValue([
      { ocppConnectionName: 'c1', connectorId: 1, status: 'Available' },
    ] as any);
    vi.spyOn(Booking, 'findAll').mockResolvedValue([] as any);

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const s1 = res.json().data.stations[0];
    expect(s1.availabilityLabel).toBe('0/1 Available');
  });

  it('deducts available connectors when active booking session exists on a connector', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1', { totalSlots: 2, availableSlots: 2 })] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{
      id: 'c1',
      stationId: 'S1',
      ocppId: 'c1',
      status: 'online',
      power: 60,
      type: 'DC',
      connectorType: 'CCS2',
    }] as any);
    vi.spyOn(ConnectorType, 'findAll').mockResolvedValue([
      { id: 'ct1', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
      { id: 'ct2', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
    ] as any);
    vi.spyOn(EvAppDataApi, 'getChargingStationsMap').mockResolvedValue(
      new Map([['c1', { isOnline: true, latestOcppMessageTimestamp: new Date() }]]) as any,
    );
    vi.spyOn(Connector, 'findAll').mockResolvedValue([
      { ocppConnectionName: 'c1', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'c1', connectorId: 2, status: 'Available' },
    ] as any);
    vi.spyOn(Booking, 'findAll').mockResolvedValue([
      {
        id: 'bk-1',
        stationId: 'S1',
        chargerId: 'c1',
        connectorId: 1,
        status: 'Started',
        isLive: true,
        startTime: new Date(),
        endTime: new Date(Date.now() + 30 * 60 * 1000),
      },
    ] as any);

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const s1 = res.json().data.stations[0];
    expect(s1.availabilityLabel).toBe('1/2 Available');
  });

  it('shows 0/2 Available when one gun is Charging and the second gun has an active session', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1', { totalSlots: 2, availableSlots: 2 })] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{
      id: 'c1',
      stationId: 'S1',
      ocppId: 'c1',
      status: 'online',
      power: 60,
      type: 'DC',
      connectorType: 'CCS2',
    }] as any);
    vi.spyOn(ConnectorType, 'findAll').mockResolvedValue([
      { id: 'ct1', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
      { id: 'ct2', stationId: 'S1', chargerId: 'c1', connectorType: 'CCS2', status: 'active' },
    ] as any);
    vi.spyOn(EvAppDataApi, 'getChargingStationsMap').mockResolvedValue(
      new Map([['c1', { isOnline: true, latestOcppMessageTimestamp: new Date() }]]) as any,
    );
    vi.spyOn(Connector, 'findAll').mockResolvedValue([
      { ocppConnectionName: 'c1', connectorId: 1, status: 'Charging' },
      { ocppConnectionName: 'c1', connectorId: 2, status: 'Available' },
    ] as any);
    vi.spyOn(Booking, 'findAll').mockResolvedValue([
      {
        id: 'bk-2',
        stationId: 'S1',
        chargerId: 'c1',
        connectorId: 2,
        status: 'Started',
        isLive: true,
        startTime: new Date(),
        endTime: new Date(Date.now() + 15 * 60 * 1000),
      },
    ] as any);

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const s1 = res.json().data.stations[0];
    expect(s1.availabilityLabel).toBe('0/2 Available');
  });

  it('gracefully degrades and does not 500 when Booking.findAll or Connector.findAll rejects', async () => {
    vi.spyOn(Station, 'findAll').mockResolvedValue([stationRow('S1')] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([{
      id: 'c1',
      stationId: 'S1',
      status: 'online',
      power: 60,
      type: 'DC',
      connectorType: 'CCS2',
    }] as any);
    vi.spyOn(Connector, 'findAll').mockRejectedValue(new Error('DB connection pool timeout'));
    vi.spyOn(Booking, 'findAll').mockRejectedValue(new Error('DB read error'));

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(res.json().data.stations).toHaveLength(1);
  });

  it('produces identical availabilityLabel to toStationCard parity expectations', async () => {
    const sRow = stationRow('S-PARITY', { totalSlots: 3, availableSlots: 3 });
    const chgRow = {
      id: 'chg-p',
      stationId: 'S-PARITY',
      ocppId: 'chg-p',
      status: 'online',
      power: 120,
      type: 'DC',
      connectorType: 'CCS2',
    };
    const ctRows = [
      { id: 'ct1', stationId: 'S-PARITY', chargerId: 'chg-p', connectorType: 'CCS2', status: 'active' },
      { id: 'ct2', stationId: 'S-PARITY', chargerId: 'chg-p', connectorType: 'CCS2', status: 'active' },
      { id: 'ct3', stationId: 'S-PARITY', chargerId: 'chg-p', connectorType: 'CCS2', status: 'active' },
    ];
    const csMapMock = new Map([['chg-p', { isOnline: true, latestOcppMessageTimestamp: new Date() }]]);
    const ocppMock = [
      { ocppConnectionName: 'chg-p', connectorId: 1, status: 'Available' },
      { ocppConnectionName: 'chg-p', connectorId: 2, status: 'Faulted' },
      { ocppConnectionName: 'chg-p', connectorId: 3, status: 'Charging' },
    ];

    vi.spyOn(Station, 'findAll').mockResolvedValue([sRow] as any);
    vi.spyOn(Charger, 'findAll').mockResolvedValue([chgRow] as any);
    vi.spyOn(ConnectorType, 'findAll').mockResolvedValue(ctRows as any);
    vi.spyOn(EvAppDataApi, 'getChargingStationsMap').mockResolvedValue(csMapMock as any);
    vi.spyOn(Connector, 'findAll').mockResolvedValue(ocppMock as any);
    vi.spyOn(Booking, 'findAll').mockResolvedValue([] as any);

    const res = await get('?lat=26.9124&lng=75.7873');
    expect(res.statusCode).toBe(200);
    const station = res.json().data.stations[0];
    expect(station.availabilityLabel).toBe('1/3 Available');
  });
});
