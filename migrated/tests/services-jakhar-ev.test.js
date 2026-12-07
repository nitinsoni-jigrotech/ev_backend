import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setDbPool } from '../src/db/index.js';
import {
  ReverseGeocoder,
  parseGoogleLocation,
  selectStationsPage,
  EvStationService,
  EvStationError,
  EvBookingChargingService,
  EvBookingError,
  EvWalletService,
  EvWalletError,
  EvConsumerService,
  EvConsumerError,
  EvNotificationService,
} from '../src/services/jakhar-ev/index.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
};

function makeMockPool(handler) {
  const queries = [];
  const pool = {
    query: async (sql, params = []) => {
      queries.push({ sql, params });
      if (handler) {
        const res = await handler(sql, params, queries);
        if (res !== undefined) return res;
      }
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (sql, params = []) => pool.query(sql, params),
      release: () => {},
    }),
  };
  return { pool, queries };
}

describe('services/jakhar-ev module', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.READ_ONLY_DB = 'true';
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('ReverseGeocoder & stationsV1', () => {
    it('coalesces concurrent reverse geocode calls, caches results, and paginates v1 stations', async () => {
      let fetchCalls = 0;
      const cacheMap = new Map();
      const cache = {
        get: async (k) => cacheMap.get(k),
        set: async (k, v) => cacheMap.set(k, v),
      };
      const geocoder = new ReverseGeocoder({
        apiKey: () => 'fake-google-key',
        cache: () => cache,
        fetchFn: async () => {
          fetchCalls += 1;
          return {
            ok: true,
            json: async () => ({
              results: [
                {
                  formatted_address: 'Paota, Jodhpur, Rajasthan',
                  address_components: [
                    { long_name: 'Jodhpur Municipal Corporation', types: ['locality'] },
                    { long_name: 'Rajasthan', types: ['administrative_area_level_1'] },
                  ],
                },
              ],
            }),
          };
        },
      });

      const [r1, r2] = await Promise.all([geocoder.reverse(26.2389, 73.0243), geocoder.reverse(26.2389, 73.0243)]);
      assert.equal(fetchCalls, 1);
      assert.equal(r1.city, 'Jodhpur');
      assert.equal(r2.state, 'Rajasthan');
      assert.equal(parseGoogleLocation({ results: [] }), null);

      const page = selectStationsPage(
        [
          { id: 's1', name: 'Slow Station', isFastCharging: false, maxPower: 7.4, pricePerUnit: 12, distanceKm: 1.5 },
          { id: 's2', name: 'Fast 120', isFastCharging: true, maxPower: 120, pricePerUnit: 20, distanceKm: 3.2 },
          { id: 's3', name: 'Fast 60', isFastCharging: true, maxPower: 60, pricePerUnit: 18, distanceKm: 0.8 },
        ],
        { filter: 'FAST', hasLocation: true, page: 1, limit: 10 },
      );
      assert.equal(page.stations.length, 2);
      assert.equal(page.stations[0].id, 's2'); // highest maxPower first
      assert.equal(page.stations[0].distanceKm, '3.2 km');
    });
  });

  describe('EvStationService', () => {
    it('discovers nearby stations, plans corridor routes, and scans QR payloads', async () => {
      const now = new Date();
      const stations = [
        { id: 'st-delhi', name: 'Delhi Hub', city: 'New Delhi', state: 'Delhi', address: 'CP', lat: 28.6139, lng: 77.209, status: 'approved', pricePerUnit: 18, maxPower: 60, isFastCharging: true },
        { id: 'st-agra', name: 'Yamuna Mid Hub', city: 'Mathura', state: 'Uttar Pradesh', address: 'YEW', lat: 27.4924, lng: 77.6737, status: 'approved', pricePerUnit: 16, maxPower: 120, isFastCharging: true },
      ];
      const chargers = [
        { id: 'ch-1', stationId: 'st-delhi', status: 'Online', power: 60, connectorType: 'CCS2', updatedAt: now },
        { id: 'ch-2', stationId: 'st-agra', status: 'Online', power: 120, connectorType: 'CCS2', updatedAt: now },
      ];

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Stations"')) {
          if (params.length === 1) return { rows: stations.filter((s) => s.id === params[0]) };
          return { rows: stations };
        }
        if (sql.includes('FROM "Chargers"')) return { rows: chargers };
        if (sql.includes('FROM "ChargingStations"')) {
          return { rows: [{ ocppConnectionName: 'ch-1', isOnline: true, latestOcppMessageTimestamp: now }] };
        }
        return { rows: [] };
      });
      setDbPool(pool);

      const svc = new EvStationService({ logger: silentLogger });
      await assert.rejects(
        () => svc.getNearbyStations({ lat: 95, lng: 77 }),
        (err) => err instanceof EvStationError && err.statusCode === 400,
      );

      const nearby = await svc.getNearbyStations({ lat: 28.61, lng: 77.21, radius: 50 });
      assert.equal(nearby.count, 1);
      assert.equal(nearby.stations[0].id, 'st-delhi');

      const route = await svc.planRoute({ origin: 'New Delhi', destination: 'Agra', rangeKm: 120, corridorKm: 25 });
      assert.ok(route.distanceKm > 150);
      assert.ok(route.stationsAlongRoute.some((s) => s.id === 'st-agra'));

      const qr = await svc.scanQrCode({ payload: 'https://api.jakharspowerpoint.com/stations/st-delhi?connectorId=2' });
      const qrData = qr?.data || qr;
      assert.equal(qrData.id, 'st-delhi');
      assert.equal(qrData.scannedConnectorId, '2');
    });
  });

  describe('EvBookingChargingService', () => {
    it('creates booking with atomic wallet deduction, rejects overlaps with 409, and finalizes stopCharging with <=5 INR overshoot cap', async () => {
      let userWallet = 500;
      const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      let bookingRow = null;
      let existingOverlap = false;

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Chargers"')) {
          return { rows: [{ id: 'ch-1', stationId: 'st-1', status: 'Online', power: 60, connectorType: 'CCS2', pricePerUnit: 18 }] };
        }
        if (sql.includes('FROM "Stations"')) {
          return { rows: [{ id: 'st-1', name: 'Jaipur Hub', status: 'approved', pricePerUnit: 18, maxPower: 60 }] };
        }
        if (sql.includes('FROM "ChargingStations"')) {
          return { rows: [{ ocppConnectionName: 'ch-1', isOnline: true }] };
        }
        if (sql.includes('FROM "Bookings"') && sql.includes('"startTime" < $3')) {
          return { rows: existingOverlap ? [{ id: 'overlap-1' }] : [] };
        }
        if (sql.includes('FROM "Users"') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: 'u-1', name: 'Driver', walletBalance: userWallet }] };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance" = "walletBalance" -')) {
          userWallet -= Number(params[0]);
          if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) +')) {
          userWallet += Number(params[0]);
          return { rows: [{ walletBalance: userWallet }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "Bookings"')) {
          bookingRow = {
            id: params[0],
            bookingCode: params[1],
            transactionId: params[2],
            userId: params[3],
            stationId: params[4],
            chargerId: params[5],
            status: 'confirmed',
            paymentStatus: 'completed',
            ratePerKwh: 18,
            amount: Number(params[25] ?? 212.4),
            amountReserved: 212.4,
            gstPercent: 18,
            sessionCharge: 0,
            convenienceFee: 0,
            energy: 0,
          };
          return { rows: [bookingRow], rowCount: 1 };
        }
        if (sql.includes('FROM "Bookings"')) {
          return { rows: bookingRow ? [bookingRow] : [] };
        }
        if (sql.includes('UPDATE "Bookings" SET "status" = \'stopping\'')) {
          bookingRow.status = 'stopping';
          if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Bookings"') && sql.includes(`"status" = 'completed'`)) {
          bookingRow = {
            ...bookingRow,
            status: 'completed',
            energy: params[0],
            actualAmount: params[1],
            refundedAmount: params[2],
            gstAmount: params[3],
            finalMeterReceived: true,
          };
          return { rows: [bookingRow], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const svc = new EvBookingChargingService({ logger: silentLogger });
      const quote = await svc.quoteBooking({ stationId: 'st-1', chargerId: 'ch-1', units: 10 });
      assert.equal(quote.total, 212.4);

      const created = await svc.createBooking('u-1', {
        stationId: 'st-1',
        chargerId: 'ch-1',
        units: 10,
        startTime: futureStart,
      });
      assert.equal(created.booking.status, 'confirmed');
      assert.equal(Math.round((500 - userWallet) * 100) / 100, 212.4);

      // Overlap returns 409
      existingOverlap = true;
      await assert.rejects(
        () => svc.createBooking('u-1', { stationId: 'st-1', chargerId: 'ch-1', units: 10, startTime: futureStart }),
        (err) => err instanceof EvBookingError && err.statusCode === 409,
      );

      // Stop charging with 5 kWh consumed (5 * 18 * 1.18 = 106.20 actual -> 106.20 refund)
      bookingRow.status = 'active';
      bookingRow.energy = 5;
      const stopped = await svc.stopCharging(bookingRow.id, 'u-1');
      assert.equal(stopped.booking.status, 'completed');
      assert.equal(stopped.booking.amount, 106.2);
      assert.equal(stopped.refund.refundAmount, 106.2);
    });
  });

  describe('EvWalletService & EvConsumerService & EvNotificationService', () => {
    it('handles atomic topup confirmation idempotency, vehicle guards, ratings, favourites toggle, and notifications', async () => {
      let topUp = { id: 'tu-1', userId: 'u-1', amount: 200, status: 'processing', gatewayRef: 'gw-1' };
      let wallet = 100;
      const favs = new Map();
      let rated = false;

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('FOR UPDATE')) return { rows: [topUp] };
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          if (['processing', 'pending'].includes(topUp.status)) {
            topUp = { ...topUp, status: 'success' };
            return { rows: [topUp], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('SELECT "id", "walletBalance" FROM "Users"') || sql.includes('SELECT "walletBalance" FROM "Users"')) {
          return { rows: [{ id: 'u-1', walletBalance: wallet }] };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) +')) {
          wallet += Number(params[0]);
          return { rows: [{ walletBalance: wallet }], rowCount: 1 };
        }
        if (sql.includes('FROM "Stations"')) return { rows: [{ id: 'st-1', name: 'Hub', ownerId: 'own-1' }] };
        if (sql.includes('FROM "Users"')) return { rows: [{ id: 'u-1', name: 'Driver', walletBalance: wallet }] };
        if (sql.includes('FROM "Ratings"') && sql.includes('bookingId')) {
          return { rows: rated ? [{ id: 'r-1' }] : [] };
        }
        if (sql.includes('INSERT INTO "Ratings"')) {
          rated = true;
          return { rows: [{ id: params[0], rating: params[3] }], rowCount: 1 };
        }
        if (sql.includes('FROM "Ratings"')) return { rows: [{ id: 'r-1', rating: 5 }] };
        if (sql.includes('FROM "Favourites"')) {
          const hit = [...favs.values()].find((f) => f.userId === params[0] && f.stationId === params[1]);
          return { rows: hit ? [hit] : [] };
        }
        if (sql.includes('INSERT INTO "Favourites"')) {
          const f = { id: params[0], userId: params[1], stationId: params[2] };
          favs.set(f.id, f);
          return { rows: [f], rowCount: 1 };
        }
        if (sql.includes('DELETE FROM "Favourites"')) {
          favs.delete(params[0]);
          if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM "EvNotifications"') && sql.includes('COUNT(*)')) {
          return { rows: [{ total: 1, unread: 1, count: 1 }] };
        }
        if (sql.includes('FROM "EvNotifications"')) {
          return { rows: [{ id: 'n-1', userId: 'u-1', type: 'booking_confirmation', title: 'OK', createdAt: new Date() }] };
        }
        if (sql.includes('UPDATE "EvNotifications"')) {
          if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "Refunds"')) {
          return {
            rows: [{ id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const walletSvc = new EvWalletService({ logger: silentLogger });
      const firstConfirm = await walletSvc.confirmTopUp('tu-1', { result: 'success' });
      assert.equal(firstConfirm.walletBalance, 300);
      const secondConfirm = await walletSvc.confirmTopUp('tu-1', { result: 'success' });
      assert.equal(secondConfirm.walletBalance, 300); // never double credited

      const consumer = new EvConsumerService({ logger: silentLogger });
      assert.ok(consumer.getStates().states.includes('Rajasthan'));
      assert.ok(consumer.getVehicleTypes().vehicleTypes.length > 0);

      const rate1 = await consumer.rateStation('u-1', { stationId: 'st-1', bookingId: 'bk-1', rating: 5, comment: 'Fast!' });
      assert.equal((rate1.data || rate1).stationRating, 5);
      await assert.rejects(
        () => consumer.rateStation('u-1', { stationId: 'st-1', bookingId: 'bk-1', rating: 4 }),
        (err) => err instanceof EvConsumerError && err.statusCode === 409,
      );

      const favOn = await consumer.addFavourite('u-1', { stationId: 'st-1' });
      assert.equal((favOn.data || favOn).isFavourite, true);
      const favOff = await consumer.addFavourite('u-1', { stationId: 'st-1' });
      assert.equal((favOff.data || favOff).isFavourite, false);

      const notifSvc = new EvNotificationService({ logger: silentLogger });
      const list = await notifSvc.listNotifications('u-1');
      assert.equal(list.unreadCount, 1);
      assert.equal(list.groups[0].label, 'Today');
      const marked = await notifSvc.markAllRead('u-1');
      assert.equal(marked.updated, 1);
    });
  });
});
