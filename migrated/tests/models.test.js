import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setDbPool } from '../src/common/db/index.js';
import { RepositoryStore, createJakharModels } from '../src/common/models/index.js';

function createMockDb() {
  const queries = [];
  const mockPool = {
    query: async (sql, params = []) => {
      queries.push({ sql, params });
      if (sql.includes('FROM "ChargingStations"') && sql.includes('"ocppConnectionName" = $1')) {
        return { rows: [{ id: 77, ocppConnectionName: params[0], tenantId: params[1] || 1 }] };
      }
      if (sql.includes('FROM "ChargingStationSequences"')) {
        return { rows: [{ id: 9, value: 41 }] };
      }
      if (sql.includes('UPDATE "ChargingStationSequences"')) {
        return { rows: [{ id: 9, value: 42 }] };
      }
      if (sql.includes('SELECT * FROM "Evses"')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO "Evses"')) {
        return { rows: [{ id: 101, ocppConnectionName: 'CHG-1001', evseTypeId: 1 }] };
      }
      if (sql.includes('INSERT INTO "Connectors"')) {
        return { rows: [{ id: 201, connectorId: 1 }] };
      }
      if (sql.includes('UPDATE "ApprovalRequests"')) {
        return {
          rows: [
            {
              id: 'APR-1',
              type: 'NEW_CHARGER',
              status: 'Approved',
              details: { serialNumber: 'CHG-1001', stationId: 'ST-1', numGuns: 1, requestId: 'REQ-1' },
            },
          ],
        };
      }
      return { rows: [{ id: 1, tenantId: 1 }] };
    },
    connect: async () => ({
      query: async (sql, params = []) => mockPool.query(sql, params),
      release: () => {},
    }),
  };
  setDbPool(mockPool);
  return queries;
}

describe('models module', () => {
  it('instantiates RepositoryStore with all OCPP repositories', () => {
    createMockDb();
    const store = new RepositoryStore();
    assert.ok(store.authorizationRepository);
    assert.ok(store.bootRepository);
    assert.ok(store.deviceModelRepository);
    assert.ok(store.locationRepository);
    assert.ok(store.transactionEventRepository);
    assert.ok(store.tariffRepository);
    assert.ok(store.chargingStationSequenceRepository);
    assert.ok(store.otpVerificationRepository);
  });

  it('applies soft-delete defaultScope on User and Station repositories', async () => {
    const queries = createMockDb();
    const models = createJakharModels();
    await models.User.findByPk('U-1');
    const userSql = queries.find((q) => q.sql.includes('FROM "Users"')).sql;
    assert.match(userSql, /"status" NOT IN \(\$1, \$2, \$3\)/);

    await models.Station.findAll({ where: { city: 'Jaipur' } });
    const stationSql = queries.find((q) => q.sql.includes('FROM "Stations"')).sql;
    assert.match(stationSql, /"status" <> \$1/);
  });

  it('auto-resolves stationId and tenantId beforeCreate on OCPP models', async () => {
    const queries = createMockDb();
    const store = new RepositoryStore();
    await store.ocppMessageRepository.createOCPPMessage(1, {
      ocppConnectionName: 'CP001',
      correlationId: 'corr-1',
      action: 'Heartbeat',
    });
    const insert = queries.find((q) => q.sql.startsWith('INSERT INTO "OCPPMessages"'));
    assert.ok(insert);
    assert.ok(insert.params.includes(77));
    assert.ok(insert.params.includes(1));
  });

  it('increments ChargingStationSequence inside a transaction', async () => {
    createMockDb();
    const store = new RepositoryStore();
    const nextVal = await store.chargingStationSequenceRepository.getNextSequenceValue(
      1,
      'CP001',
      'transactionId',
    );
    assert.equal(nextVal, 42);
  });

  it('triggers ApprovalRequest NEW_CHARGER hook on Approved update', async () => {
    const queries = createMockDb();
    const models = createJakharModels();
    await models.ApprovalRequest.updateByPk('APR-1', { status: 'Approved' });
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "Chargers"')));
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "Evses"')));
    assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "Connectors"')));
    assert.ok(queries.some((q) => q.sql.includes('UPDATE "StationOwnerChargerRequests"')));
  });
});
