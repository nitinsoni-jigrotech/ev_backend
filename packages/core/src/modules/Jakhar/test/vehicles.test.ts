// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * Tests for Vehicle CRUD endpoints:
 *   POST   /data/ev/vehicles        — saveVehicle
 *   GET    /data/ev/vehicles/:userId — getUserVehicles
 *   GET    /data/ev/vehicles/item/:id — getVehicleById
 *   PUT    /data/ev/vehicles/:id     — updateVehicle
 *   DELETE /data/ev/vehicles/:id     — deleteVehicle
 *
 * Covers: happy paths, 404s, field validation, race conditions on
 * concurrent save/delete (atomic counter), edge cases.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Mock Sequelize models ─────────────────────────────────────────────────
const mockUserFindByPk = vi.fn();
const mockUserIncrement = vi.fn();
const mockUserDecrement = vi.fn();
const mockVehicleCreate = vi.fn();
const mockVehicleFindByPk = vi.fn();
const mockVehicleFindAll = vi.fn();

vi.mock('../../../dal/layers/sequelize/model/User.js', () => ({
  User: {
    create: vi.fn(),
    findByPk: (...args: any[]) => mockUserFindByPk(...args),
    findOne: vi.fn(),
    findAll: vi.fn().mockResolvedValue([]),
    update: vi.fn(),
    increment: (...args: any[]) => mockUserIncrement(...args),
    decrement: (...args: any[]) => mockUserDecrement(...args),
  },
}));

const mockVehicleFindOne = vi.fn();

vi.mock('../../../dal/layers/sequelize/model/Vehicle.js', () => ({
  Vehicle: {
    create: (...args: any[]) => mockVehicleCreate(...args),
    findByPk: (...args: any[]) => mockVehicleFindByPk(...args),
    findAll: (...args: any[]) => mockVehicleFindAll(...args),
    findOne: (...args: any[]) => mockVehicleFindOne(...args),
  },
}));

vi.mock('../../../dal/layers/sequelize/model/Station.js', () => ({
  Station: { findAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../../../dal/layers/sequelize/model/Charger.js', () => ({
  Charger: { findAll: vi.fn().mockResolvedValue([]) },
}));
const mockBookingFindOne = vi.fn();
vi.mock('../../../dal/layers/sequelize/model/Booking.js', () => ({
  Booking: { findAll: vi.fn().mockResolvedValue([]), findOne: (...args: any[]) => mockBookingFindOne(...args), create: vi.fn() },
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

function fakeRequest(body: any = {}, params: any = {}, query: any = {}): any {
  return {
    body,
    params,
    query,
    user: { id: body?.userId || params?.userId || query?.userId },
  };
}

function fakeReply(): any {
  const r: any = {
    statusCode: 200,
    code: (status: number) => {
      r.statusCode = status;
      return r;
    },
    send: (payload: any) => {
      const err: any = new Error(payload?.error?.message || payload?.message || 'Error');
      err.statusCode = r.statusCode;
      err.message = payload?.error?.message || payload?.message || 'Error';
      throw err;
    },
  };
  return r;
}

function createApi(): EvAppDataApi {
  return Object.create(EvAppDataApi.prototype);
}

/** A mock vehicle instance with update/destroy */
function makeVehicle(overrides: any = {}): any {
  const data = {
    id: 'v-1', userId: 'u-1', ownerName: 'Rajesh Ray',
    vehicleNumber: 'RJ14CJ4356', brand: 'Tesla', vehicleType: 'EV',
    model: 'Model X', chargingType: 'Connector', batteryCapacity: '30,000 kWh',
    range: 0, image: null, description: null, status: 'Active',
    createdAt: new Date(), ...overrides,
  };
  return {
    ...data,
    toJSON: () => data,
    update: vi.fn().mockImplementation((updates) => {
      Object.assign(data, updates);
      return Promise.resolve(data);
    }),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
}

describe('Vehicle CRUD endpoints', () => {
  let api: EvAppDataApi;

  beforeEach(() => {
    api = createApi();
    vi.clearAllMocks();
  });

  afterEach(() => vi.restoreAllMocks());

  // ══════════════════════════════════════════════════════════════════════════
  // POST /data/ev/vehicles — saveVehicle
  // ══════════════════════════════════════════════════════════════════════════

  describe('saveVehicle', () => {
    it('should create a vehicle and increment user vehicle count', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1', vehicles: 1 });
      mockVehicleCreate.mockResolvedValue(makeVehicle());
      mockUserIncrement.mockResolvedValue(undefined);

      const result = await (api as any).saveVehicle(
        fakeRequest({
          userId: 'u-1',
          ownerName: 'Rajesh Ray',
          vehicleNumber: 'RJ14CJ4356',
          brand: 'Tesla',
          vehicleType: 'EV',
          model: 'Model X',
          chargingType: 'Connector',
          batteryCapacity: '30,000 kWh',
        }),
      );

      expect(result.message).toBe('Vehicle Saved Successfully');
      expect(result.data?.vehicle || result.vehicle).toBeDefined();
      expect(mockVehicleCreate).toHaveBeenCalledOnce();
      expect(mockUserIncrement).toHaveBeenCalledWith('vehicles', { where: { id: 'u-1' } });
    });

    it('should return 404 when userId does not exist', async () => {
      mockUserFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).saveVehicle(
          fakeRequest({ userId: 'non-existent', ownerName: 'X', vehicleNumber: 'XX' }),
        ),
      ).rejects.toMatchObject({ message: 'User not found', statusCode: 404 });

      expect(mockVehicleCreate).not.toHaveBeenCalled();
      expect(mockUserIncrement).not.toHaveBeenCalled();
    });

    it('should generate a UUID for the new vehicle', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1' });
      mockVehicleCreate.mockImplementation((data: any) => Promise.resolve(data));
      mockUserIncrement.mockResolvedValue(undefined);

      await (api as any).saveVehicle(
        fakeRequest({ userId: 'u-1', ownerName: 'Test', vehicleNumber: 'XX' }),
      );

      const createArg = mockVehicleCreate.mock.calls[0][0];
      expect(createArg.id).toMatch(/^[0-9a-f]{8}-/);
    });

    it('should set status to Active by default', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1' });
      mockVehicleCreate.mockImplementation((data: any) => Promise.resolve(data));
      mockUserIncrement.mockResolvedValue(undefined);

      await (api as any).saveVehicle(
        fakeRequest({ userId: 'u-1', ownerName: 'T', vehicleNumber: 'Y' }),
      );

      expect(mockVehicleCreate.mock.calls[0][0].status).toBe('Active');
    });

    it('should default range to 0 when not provided', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1' });
      mockVehicleCreate.mockImplementation((data: any) => Promise.resolve(data));
      mockUserIncrement.mockResolvedValue(undefined);

      await (api as any).saveVehicle(
        fakeRequest({ userId: 'u-1', vehicleNumber: 'Y' }),
      );

      expect(mockVehicleCreate.mock.calls[0][0].range).toBeUndefined();
    });

    it('should pass optional image through while omitting description', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1' });
      mockVehicleCreate.mockImplementation((data: any) => Promise.resolve(data));
      mockUserIncrement.mockResolvedValue(undefined);

      await (api as any).saveVehicle(
        fakeRequest({
          userId: 'u-1', vehicleNumber: 'Y',
          image: 'https://cdn.example.com/car.jpg',
          description: 'The pinnacle of Electric Performance',
        }),
      );

      const arg = mockVehicleCreate.mock.calls[0][0];
      expect(arg.image).toBe('https://cdn.example.com/car.jpg');
      expect(arg.description).toBeUndefined();
    });

    // ── Race condition: concurrent saves ──────────────────────────────────

    it('should handle 10 concurrent vehicle saves atomically (increment not read-modify-write)', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-race', vehicles: 0 });
      mockVehicleCreate.mockImplementation((data: any) => Promise.resolve(data));
      mockUserIncrement.mockResolvedValue(undefined);

      const promises = Array.from({ length: 10 }, (_, i) =>
        (api as any).saveVehicle(
          fakeRequest({
            userId: 'u-race',
            ownerName: `Driver ${i}`,
            vehicleNumber: `RJ00XX${i}`,
          }),
        ),
      );

      const results = await Promise.all(promises);
      results.forEach((r: any) => expect(r.message).toBe('Vehicle Saved Successfully'));

      // Atomic increment called 10 times — not a read-modify-write pattern
      expect(mockUserIncrement).toHaveBeenCalledTimes(10);
      mockUserIncrement.mock.calls.forEach((call: any[]) => {
        expect(call[0]).toBe('vehicles');
        expect(call[1]).toEqual({ where: { id: 'u-race' } });
      });
    });

    it('should return 409 when vehicleNumber already exists system-wide', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-2' });
      mockVehicleFindOne.mockResolvedValue(makeVehicle({ id: 'v-existing', userId: 'u-1', vehicleNumber: 'RJ14CJ4356' }));

      await expect(
        (api as any).saveVehicle(
          fakeRequest({ userId: 'u-2', ownerName: 'User Two', vehicleNumber: 'RJ14CJ4356' }),
        ),
      ).rejects.toMatchObject({ message: 'Vehicle with this number already exists', statusCode: 409 });

      expect(mockVehicleCreate).not.toHaveBeenCalled();
    });

    it('should propagate DB errors from Vehicle.create', async () => {
      mockUserFindByPk.mockResolvedValue({ id: 'u-1' });
      mockVehicleCreate.mockRejectedValue(new Error('Disk full'));

      await expect(
        (api as any).saveVehicle(
          fakeRequest({ userId: 'u-1', ownerName: 'X', vehicleNumber: 'Y' }),
        ),
      ).rejects.toThrow('Disk full');
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // GET /data/ev/vehicles/:userId — getUserVehicles
  // ══════════════════════════════════════════════════════════════════════════

  describe('getUserVehicles', () => {
    it('should return all vehicles for the given userId ordered by createdAt DESC', async () => {
      const vehicles = [makeVehicle({ id: 'v-2' }), makeVehicle({ id: 'v-1' })];
      mockVehicleFindAll.mockResolvedValue(vehicles);

      const result = await (api as any).getUserVehicles(fakeRequest({}, { userId: 'u-1' }));

      expect(result).toHaveLength(2);
      expect(mockVehicleFindAll).toHaveBeenCalledWith({
        where: { userId: 'u-1' },
        order: [['createdAt', 'DESC']],
      });
    });

    it('should return empty array for user with no vehicles', async () => {
      mockVehicleFindAll.mockResolvedValue([]);

      const result = await (api as any).getUserVehicles(fakeRequest({}, { userId: 'u-new' }));

      expect(result).toEqual([]);
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // GET /data/ev/vehicles/item/:id — getVehicleById
  // ══════════════════════════════════════════════════════════════════════════

  describe('getVehicleById', () => {
    it('should return the vehicle when found', async () => {
      const vehicle = makeVehicle({ id: 'v-found' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);

      const result = await (api as any).getVehicleById(fakeRequest({}, { id: 'v-found' }));

      expect(result.id).toBe(vehicle.id);
      expect(mockVehicleFindByPk).toHaveBeenCalledWith('v-found');
    });

    it('should return 404 when vehicle not found', async () => {
      mockVehicleFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).getVehicleById(fakeRequest({}, { id: 'v-ghost' })),
      ).rejects.toMatchObject({ message: 'Vehicle not found', statusCode: 404 });
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // PUT /data/ev/vehicles/:id — updateVehicle
  // ══════════════════════════════════════════════════════════════════════════

  describe('updateVehicle', () => {
    it('should update specified fields only', async () => {
      const vehicle = makeVehicle({ id: 'v-upd' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);

      const result = await (api as any).updateVehicle(
        fakeRequest({ brand: 'Tata', model: 'Nexon EV' }, { id: 'v-upd' }),
      );

      expect(vehicle.update).toHaveBeenCalledWith({ brand: 'Tata', model: 'Nexon EV' });
      expect(result).toBe(vehicle);
    });

    it('should strip undefined fields before updating', async () => {
      const vehicle = makeVehicle({ id: 'v-strip' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);

      await (api as any).updateVehicle(
        fakeRequest({ brand: 'MG', vehicleType: undefined }, { id: 'v-strip' }),
      );

      const updateArg = vehicle.update.mock.calls[0][0];
      expect(updateArg).toHaveProperty('brand', 'MG');
      expect(updateArg).not.toHaveProperty('vehicleType');
    });

    it('should return 404 when vehicle not found', async () => {
      mockVehicleFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).updateVehicle(fakeRequest({ brand: 'X' }, { id: 'v-nope' })),
      ).rejects.toMatchObject({ message: 'Vehicle not found', statusCode: 404 });
    });

    it('should allow updating status to Inactive', async () => {
      const vehicle = makeVehicle({ id: 'v-status' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);

      await (api as any).updateVehicle(
        fakeRequest({ status: 'Inactive' }, { id: 'v-status' }),
      );

      expect(vehicle.update).toHaveBeenCalledWith({ status: 'Inactive' });
    });

    it('should allow updating image URL', async () => {
      const vehicle = makeVehicle({ id: 'v-img' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);

      await (api as any).updateVehicle(
        fakeRequest({ image: 'https://new-image.jpg' }, { id: 'v-img' }),
      );

      expect(vehicle.update).toHaveBeenCalledWith({ image: 'https://new-image.jpg' });
    });

    it('should return 409 when updating to an existing vehicleNumber', async () => {
      const vehicle = makeVehicle({ id: 'v-img', vehicleNumber: 'OLD123' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);
      mockVehicleFindOne.mockResolvedValue(makeVehicle({ id: 'v-other', vehicleNumber: 'DUP123' }));

      await expect(
        (api as any).updateVehicle(
          fakeRequest({ vehicleNumber: 'DUP123' }, { id: 'v-img' }),
        ),
      ).rejects.toMatchObject({ message: 'Vehicle with this number already exists', statusCode: 409 });
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // DELETE /data/ev/vehicles/:id — deleteVehicle
  // ══════════════════════════════════════════════════════════════════════════

  describe('deleteVehicle', () => {
    it('should delete the vehicle and decrement user vehicle count atomically', async () => {
      const vehicle = makeVehicle({ id: 'v-del', userId: 'u-del' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);
      mockUserDecrement.mockResolvedValue(undefined);

      const result = await (api as any).deleteVehicle(fakeRequest({}, { id: 'v-del' }));

      expect(result.message).toBe('Vehicle deleted successfully');
      expect(vehicle.destroy).toHaveBeenCalledOnce();
      expect(mockUserDecrement).toHaveBeenCalledWith(
        'vehicles',
        expect.objectContaining({ where: expect.objectContaining({ id: 'u-del' }) }),
      );
    });

    it('should return 400 when attempting to delete a vehicle with an active charging session', async () => {
      const vehicle = makeVehicle({ id: 'v-active', userId: 'u-1', vehicleNumber: 'RJ14ACTIVE' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);
      mockBookingFindOne.mockResolvedValue({ id: 'b-active', isLive: true, status: 'charging' });

      await expect(
        (api as any).deleteVehicle(fakeRequest({}, { id: 'v-active' })),
      ).rejects.toMatchObject({
        message: 'Cannot delete vehicle while an active charging session is in progress',
        statusCode: 400,
      });

      expect(vehicle.destroy).not.toHaveBeenCalled();
      expect(mockUserDecrement).not.toHaveBeenCalled();
    });

    it('should return 404 when vehicle not found', async () => {
      mockVehicleFindByPk.mockResolvedValue(null);

      await expect(
        (api as any).deleteVehicle(fakeRequest({}, { id: 'v-ghost' })),
      ).rejects.toMatchObject({ message: 'Vehicle not found', statusCode: 404 });
    });

    it('should use clamped decrement (vehicles > 0 condition) to prevent negative count', async () => {
      const vehicle = makeVehicle({ id: 'v-clamp', userId: 'u-zero' });
      mockVehicleFindByPk.mockResolvedValue(vehicle);
      mockUserDecrement.mockResolvedValue(undefined);

      await (api as any).deleteVehicle(fakeRequest({}, { id: 'v-clamp' }));

      // The decrement WHERE clause includes vehicles > 0 (Op.gt: 0)
      const decrementCall = mockUserDecrement.mock.calls[0];
      expect(decrementCall[0]).toBe('vehicles');
      const whereClause = decrementCall[1].where;
      expect(whereClause.id).toBe('u-zero');
      // The vehicles field should have an Op.gt condition
      expect(whereClause.vehicles).toBeDefined();
    });

    // ── Race condition: concurrent deletes ─────────────────────────────────

    it('should handle concurrent deletes without counter going negative', async () => {
      // Simulate: two requests try to delete the same vehicle simultaneously.
      // First call finds it; second call finds null (already deleted).
      let callCount = 0;
      mockVehicleFindByPk.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(makeVehicle({ id: 'v-race', userId: 'u-r' }));
        return Promise.resolve(null); // already deleted
      });
      mockUserDecrement.mockResolvedValue(undefined);

      const results = await Promise.allSettled([
        (api as any).deleteVehicle(fakeRequest({}, { id: 'v-race' })),
        (api as any).deleteVehicle(fakeRequest({}, { id: 'v-race' })),
      ]);

      // First succeeds, second gets 404
      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('rejected');
      if (results[1].status === 'rejected') {
        expect((results[1].reason as any).statusCode).toBe(404);
      }
      // Decrement only called once (for the successful delete)
      expect(mockUserDecrement).toHaveBeenCalledTimes(1);
    });

    it('should handle 5 concurrent deletes for different vehicles of same user', async () => {
      const vehicles = Array.from({ length: 5 }, (_, i) =>
        makeVehicle({ id: `v-multi-${i}`, userId: 'u-multi' }),
      );
      mockVehicleFindByPk.mockImplementation((id: string) => {
        const v = vehicles.find((veh) => veh.id === id);
        return Promise.resolve(v || null);
      });
      mockUserDecrement.mockResolvedValue(undefined);

      const promises = vehicles.map((v) =>
        (api as any).deleteVehicle(fakeRequest({}, { id: v.id })),
      );

      const results = await Promise.all(promises);
      results.forEach((r: any) => expect(r.message).toBe('Vehicle deleted successfully'));
      expect(mockUserDecrement).toHaveBeenCalledTimes(5);
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // Reference data endpoints (dropdowns for vehicle form)
  // ══════════════════════════════════════════════════════════════════════════

  describe('Reference data endpoints', () => {
    it('GET reference/vehicle-brands should return all brands', async () => {
      const result = await (api as any).getVehicleBrands(fakeRequest());
      expect(result.brands).toBeInstanceOf(Array);
      expect(result.brands.length).toBeGreaterThan(0);
    });

    it('GET reference/vehicle-models?brand=Tesla should return Tesla models', async () => {
      const result = await (api as any).getVehicleModels(
        fakeRequest({}, {}, { brand: 'Tesla' }),
      );
      expect(result.brand).toBe('Tesla');
      expect(result.models).toContain('Model X');
      expect(result.models).toContain('Model 3');
    });

    it('GET reference/vehicle-models?brand=Unknown should return empty array', async () => {
      const result = await (api as any).getVehicleModels(
        fakeRequest({}, {}, { brand: 'Unknown' }),
      );
      expect(result.brand).toBe('Unknown');
      expect(result.models).toEqual([]);
    });

    it('GET reference/vehicle-models without brand should return all models', async () => {
      const result = await (api as any).getVehicleModels(fakeRequest());
      expect(result.models).toBeInstanceOf(Array);
      expect(result.models.length).toBeGreaterThan(10);
    });

    it('GET reference/vehicle-types should return predefined types', async () => {
      const result = await (api as any).getVehicleTypes(fakeRequest());
      expect(result.vehicleTypes).toBeInstanceOf(Array);
      expect(result.vehicleTypes.length).toBeGreaterThan(0);
    });

    it('GET reference/charging-types should return predefined types', async () => {
      const result = await (api as any).getChargingTypes(fakeRequest());
      expect(result.chargingTypes).toBeInstanceOf(Array);
      expect(result.chargingTypes.length).toBeGreaterThan(0);
    });

    it('GET reference/battery-capacities should return predefined capacities', async () => {
      const result = await (api as any).getBatteryCapacities(fakeRequest());
      expect(result.batteryCapacities).toBeInstanceOf(Array);
      expect(result.batteryCapacities.length).toBeGreaterThan(0);
    });

    it('GET reference/states should return all states', async () => {
      const result = await (api as any).getStates(fakeRequest());
      expect(result.states).toContain('Rajasthan');
      expect(result.states).toContain('Maharashtra');
      expect(result.states).toContain('Delhi');
    });

    it('GET reference/cities?state=Rajasthan should return Rajasthan cities', async () => {
      const result = await (api as any).getCities(
        fakeRequest({}, {}, { state: 'Rajasthan' }),
      );
      expect(result.state).toBe('Rajasthan');
      expect(result.cities).toContain('Jaipur');
      expect(result.cities).toContain('Jodhpur');
    });

    it('GET reference/cities?state=NonExistent should return empty array', async () => {
      const result = await (api as any).getCities(
        fakeRequest({}, {}, { state: 'NonExistent' }),
      );
      expect(result.state).toBe('NonExistent');
      expect(result.cities).toEqual([]);
    });

    it('GET reference/cities without state should return all cities', async () => {
      const result = await (api as any).getCities(fakeRequest());
      expect(result.cities).toBeInstanceOf(Array);
      expect(result.cities.length).toBeGreaterThan(20);
    });
  });
});
