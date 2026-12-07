// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use strict';

/** @type {import('sequelize-cli').Migration} */
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };
const _safeAddConstraint = async (q: any, t: string, o: any, ...args: any[]) => {
  try {
    if (typeof o === "string" && args.length > 0 && typeof args[0] === "string") {
      await q.sequelize.query(args[0]);
      return;
    }
    await q.addConstraint(t, o, ...args);
  } catch (e: any) {
    const msg = e.message || "";
    if (!msg.includes("already exists") && !msg.includes("duplicate") && !msg.includes("already")) {
      throw e;
    }
  }
};
const _safeRemoveConstraint = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeConstraint(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


export default {
  up: async (queryInterface: QueryInterface) => {
    // Helper to check if a constraint exists (robust for schema/casing)
    const constraintExists = async (
      tableName: string,
      constraintName: string,
    ): Promise<boolean> => {
      const [results] = await queryInterface.sequelize.query(
        `SELECT constraint_name FROM information_schema.table_constraints WHERE table_schema = 'public' AND table_name = '${tableName}' AND constraint_name = '${constraintName}';`,
      );
      return results.length > 0;
    };

    const addConstraintSafely = async (tableName: string, constraintName: string, sql: string) => {
      if (!(await constraintExists(tableName, constraintName))) {
        await queryInterface.sequelize.query(sql);
      } else {
        console.log(`Constraint ${constraintName} already exists on ${tableName}, skipping...`);
      }
    };

    const addColumnSafely = async (tableName: string, columnName: string, options: any) => {
      try {
        await _safeAdd(queryInterface, tableName, columnName, options);
      } catch (e: any) {
        if (e.message && e.message.includes('already exists')) {
          console.log(`Column ${columnName} already exists in ${tableName}, skipping...`);
        } else {
          throw e;
        }
      }
    };

    const renameColumnSafely = async (tableName: string, oldName: string, newName: string) => {
      try {
        await _safeRename(queryInterface, tableName, oldName, newName);
      } catch (e: any) {
        console.log(`Could not rename ${oldName} to ${newName} in ${tableName}:`, e.message);
      }
    };

    const removeColumnSafely = async (tableName: string, columnName: string) => {
      try {
        await _safeRemove(queryInterface, tableName, columnName);
      } catch (e: any) {
        console.log(`Could not remove ${columnName} from ${tableName} (it might not exist):`, e.message);
      }
    };

    // 1. Create EvseTypes table
    await _safeCreate(queryInterface, 'EvseTypes', {
      databaseId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      id: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      connectorId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      tenantId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: {
          model: 'Tenants',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    });

    // 2. Add all missing columns safely
    const tablesMap: Record<string, any> = {};
    const getTable = async (t: string) => {
      if (!tablesMap[t]) {
        tablesMap[t] = await queryInterface.describeTable(t).catch(() => ({}));
      }
      return tablesMap[t];
    };

    const safeAddColumn = async (t: string, col: string, options: any) => {
      const desc = await getTable(t);
      if (!desc[col]) {
        await _safeAdd(queryInterface, t, col, options).catch((e: any) => {
          if (!e.message?.includes('already exists')) throw e;
        });
      }
    };

    const safeRemoveColumn = async (t: string, col: string) => {
      const desc = await getTable(t);
      if (desc[col]) {
        await _safeRemove(queryInterface, t, col).catch((e: any) => {
          if (!e.message?.includes('does not exist')) throw e;
        });
      }
    };

    const cnDesc = await getTable('ChargingNeeds');
    if (cnDesc['evseDatabaseId']) {
      await _safeRename(queryInterface, 'ChargingNeeds', 'evseDatabaseId', 'evseId');
    }
    await safeAddColumn('Evses', 'stationId', {
      type: DataTypes.STRING(36),
      allowNull: true,
    });
    await safeAddColumn('TransactionEvents', 'idTokenValue', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeRemoveColumn('Authorizations', 'groupIdTokenId');
    await safeAddColumn('Authorizations', 'tenantPartnerId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Connectors', 'evseId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Tariffs', 'connectorId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'groupAuthorizationId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeRemoveColumn('LocalListAuthorizations', 'idTokenId');
    await safeAddColumn('LocalListAuthorizations', 'idToken', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await queryInterface.sequelize.query(
      'UPDATE "LocalListAuthorizations" SET "idToken" = \'\' WHERE "idToken" IS NULL;',
    );
    await queryInterface.changeColumn('LocalListAuthorizations', 'idToken', {
      type: DataTypes.STRING,
      allowNull: false,
    });
    await safeAddColumn('LocalListAuthorizations', 'idTokenType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'additionalInfo', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'status', {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'Accepted',
    });
    await safeAddColumn('LocalListAuthorizations', 'cacheExpiryDateTime', {
      type: DataTypes.DATE,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'chargingPriority', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'language1', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'language2', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('LocalListAuthorizations', 'personalMessage', {
      type: DataTypes.JSON,
      allowNull: true,
    });
    await safeRemoveColumn('LocalListAuthorizations', 'idTokenInfoId');
    await safeAddColumn('LocalListAuthorizations', 'customData', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('Evses', 'evseTypeId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('TransactionEvents', 'idTokenType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeRemoveColumn('TransactionEvents', 'idTokenId');
    await safeAddColumn('Evses', 'evseId', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('Evses', 'physicalReference', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('Evses', 'removed', {
      type: DataTypes.BOOLEAN,
      allowNull: true,
    });
    await safeAddColumn('StopTransactions', 'idTokenValue', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('StopTransactions', 'idTokenType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeRemoveColumn('StopTransactions', 'idTokenDatabaseId');
    // ChargingStation: Add missing columns
    await safeAddColumn('ChargingStations', 'coordinates', {
      type: DataTypes.GEOMETRY('POINT'),
      allowNull: true,
    });
    await safeAddColumn('ChargingStations', 'floorLevel', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('ChargingStations', 'parkingRestrictions', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('ChargingStations', 'capabilities', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('Locations', 'publishUpstream', {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    });
    await safeAddColumn('Locations', 'timeZone', {
      type: DataTypes.STRING,
      defaultValue: 'UTC',
    });
    await safeAddColumn('Locations', 'parkingType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await safeAddColumn('Locations', 'facilities', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('Locations', 'openingHours', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    // Tariff: Add missing column
    await safeAddColumn('Tariffs', 'tariffAltText', {
      type: DataTypes.STRING,
      allowNull: true,
    });

    await safeAddColumn('MeterValues', 'customData', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await safeAddColumn('MeterValues', 'tariffId', {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'Tariffs',
        key: 'id',
      },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
    await safeAddColumn('MeterValues', 'transactionId', {
      type: DataTypes.STRING,
      allowNull: true,
    });

    await safeRemoveColumn('Transactions', 'evseDatabaseId');
    await safeAddColumn('Transactions', 'locationId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'evseId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'connectorId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'authorizationId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'tariffId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'startTime', {
      type: DataTypes.DATE,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'endTime', {
      type: DataTypes.DATE,
      allowNull: true,
    });
    await safeAddColumn('Transactions', 'customData', {
      type: DataTypes.JSONB,
      allowNull: true,
    });

    // 3. Drop dependent foreign key constraints
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_evseDatabaseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "ChargingNeeds" DROP CONSTRAINT IF EXISTS "ChargingNeeds_evseDatabaseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Components" DROP CONSTRAINT IF EXISTS "Components_evseDatabaseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "TransactionEvents" DROP CONSTRAINT IF EXISTS "TransactionEvents_evseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Reservations" DROP CONSTRAINT IF EXISTS "Reservations_evseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "VariableAttributes" DROP CONSTRAINT IF EXISTS "VariableAttributes_evseDatabaseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Components" DROP CONSTRAINT IF EXISTS "Components_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Reservations" DROP CONSTRAINT IF EXISTS "Reservations_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "TransactionEvents" DROP CONSTRAINT IF EXISTS "TransactionEvents_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "VariableAttributes" DROP CONSTRAINT IF EXISTS "VariableAttributes_evseTypeId_fkey";',
    );

    // 4. Fix the Evses table
    await queryInterface.sequelize.query(
      'ALTER TABLE "Evses" DROP CONSTRAINT IF EXISTS "Evses_pkey" CASCADE;',
    );

    // Populate EvseTypes from existing data before adding foreign keys
    const evsesDescCheck = await queryInterface.describeTable('Evses');
    if (evsesDescCheck['connectorId']) {
      await queryInterface.sequelize.query(`
        INSERT INTO "EvseTypes" ("id", "tenantId", "connectorId", "createdAt", "updatedAt")
        SELECT "id", "tenantId", "connectorId", NOW(), NOW()
        FROM "Evses";
      `);
    } else {
      await queryInterface.sequelize.query(`
        INSERT INTO "EvseTypes" ("id", "tenantId", "createdAt", "updatedAt")
        SELECT "id", "tenantId", NOW(), NOW()
        FROM "Evses";
      `);
    }

    // Truncate Evses table after migration
    await queryInterface.sequelize.query('TRUNCATE TABLE "Evses" CASCADE;');

    await _safeRemove(queryInterface, 'Evses', 'databaseId');
    await _safeRemove(queryInterface, 'Evses', 'connectorId');
    await _safeRemove(queryInterface, 'Evses', 'id');
    // Sequelize does not support adding a primary key via addColumn, so we do it in two steps
    await _safeAdd(queryInterface, 'Evses', 'id', {
      type: DataTypes.INTEGER,
      autoIncrement: true,
    });
    await _safeAddConstraint(queryInterface, 'Evses', 'Evses_pkey', 'ALTER TABLE "Evses" ADD CONSTRAINT "Evses_pkey" PRIMARY KEY (id);');

    await _safeAdd(queryInterface, 'Connectors', 'evseTypeConnectorId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'type', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'format', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'powerType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'maximumAmperage', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'maximumVoltage', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'maximumPowerWatts', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Connectors', 'termsAndConditionsUrl', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    // Foreign key constraints for relationships (add only if not exists, drop if exists first)
    if (await constraintExists('Connectors', 'Connectors_evseId_fkey')) {
      await queryInterface.sequelize.query(
        'ALTER TABLE "Connectors" DROP CONSTRAINT IF EXISTS "Connectors_evseId_fkey";',
      );
    }
    if (!(await constraintExists('Connectors', 'Connectors_evseId_fkey'))) {
    await _safeAddConstraint(queryInterface, 'Connectors', 'Connectors_evseId_fkey', 'ALTER TABLE "Connectors" ADD CONSTRAINT "Connectors_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    }
    if (!(await constraintExists('Connectors', 'Connectors_stationId_fkey'))) {
    await _safeAddConstraint(queryInterface, 'Connectors', 'Connectors_stationId_fkey', 'ALTER TABLE "Connectors" ADD CONSTRAINT "Connectors_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    }
    if (!(await constraintExists('ChargingStations', 'ChargingStations_locationId_fkey'))) {
    await _safeAddConstraint(queryInterface, 'ChargingStations', 'ChargingStations_locationId_fkey', 'ALTER TABLE "ChargingStations" ADD CONSTRAINT "ChargingStations_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Locations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    }
    if (!(await constraintExists('Authorizations', 'Authorizations_groupAuthorizationId_fkey'))) {
    await _safeAddConstraint(queryInterface, 'Authorizations', 'Authorizations_groupAuthorizationId_fkey', 'ALTER TABLE "Authorizations" ADD CONSTRAINT "Authorizations_groupAuthorizationId_fkey" FOREIGN KEY ("groupAuthorizationId") REFERENCES "Authorizations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    }
    if (!(await constraintExists('ChargingNeeds', 'ChargingNeeds_transactionDatabaseId_fkey'))) {
    await _safeAddConstraint(queryInterface, 'ChargingNeeds', 'ChargingNeeds_transactionDatabaseId_fkey', 'ALTER TABLE "ChargingNeeds" ADD CONSTRAINT "ChargingNeeds_transactionDatabaseId_fkey" FOREIGN KEY ("transactionDatabaseId") REFERENCES "Transactions" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    }

    //  Rename partnerProfile to partnerProfileOCPI in TenantPartners ---
    const tenantPartnersTable = 'TenantPartners';
    const oldColumn = 'partnerProfile';
    const newColumn = 'partnerProfileOCPI';
    const tenantPartnersDesc = await queryInterface.describeTable(tenantPartnersTable);
    if (tenantPartnersDesc[oldColumn] && !tenantPartnersDesc[newColumn]) {
      await _safeRename(queryInterface, tenantPartnersTable, oldColumn, newColumn);
    }

    // 5. Re-create all foreign key constraints
    await _safeAddConstraint(queryInterface, 'Transactions', 'Transactions_evseId_fkey', 'ALTER TABLE "Transactions" ADD CONSTRAINT "Transactions_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'ChargingNeeds', 'ChargingNeeds_evseId_fkey', 'ALTER TABLE "ChargingNeeds" ADD CONSTRAINT "ChargingNeeds_evseId_fkey" FOREIGN KEY ("evseId") REFERENCES "Evses" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Authorizations', 'Authorizations_tenantPartnerId_fkey', 'ALTER TABLE "Authorizations" ADD CONSTRAINT "Authorizations_tenantPartnerId_fkey" FOREIGN KEY ("tenantPartnerId") REFERENCES "TenantPartners" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Evses', 'Evses_stationId_fkey', 'ALTER TABLE "Evses" ADD CONSTRAINT "Evses_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "ChargingStations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Tariffs', 'Tariffs_connectorId_fkey', 'ALTER TABLE "Tariffs" ADD CONSTRAINT "Tariffs_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "Connectors" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Transactions', 'Transactions_tariffId_fkey', 'ALTER TABLE "Transactions" ADD CONSTRAINT "Transactions_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariffs" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Transactions', 'Transactions_authorizationId_fkey', 'ALTER TABLE "Transactions" ADD CONSTRAINT "Transactions_authorizationId_fkey" FOREIGN KEY ("authorizationId") REFERENCES "Authorizations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Transactions', 'Transactions_connectorId_fkey', 'ALTER TABLE "Transactions" ADD CONSTRAINT "Transactions_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "Connectors" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Transactions', 'Transactions_locationId_fkey', 'ALTER TABLE "Transactions" ADD CONSTRAINT "Transactions_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Locations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'LocalListAuthorizations', 'LocalListAuthorizations_groupAuthorizationId_fkey', 'ALTER TABLE "LocalListAuthorizations" ADD CONSTRAINT "LocalListAuthorizations_groupAuthorizationId_fkey" FOREIGN KEY ("groupAuthorizationId") REFERENCES "Authorizations" (id) ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Components', 'Components_evseTypeId_fkey', 'ALTER TABLE "Components" ADD CONSTRAINT "Components_evseTypeId_fkey" FOREIGN KEY ("evseDatabaseId") REFERENCES "EvseTypes" ("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'Reservations', 'Reservations_evseTypeId_fkey', 'ALTER TABLE "Reservations" ADD CONSTRAINT "Reservations_evseTypeId_fkey" FOREIGN KEY ("evseId") REFERENCES "EvseTypes" ("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'TransactionEvents', 'TransactionEvents_evseTypeId_fkey', 'ALTER TABLE "TransactionEvents" ADD CONSTRAINT "TransactionEvents_evseTypeId_fkey" FOREIGN KEY ("evseId") REFERENCES "EvseTypes" ("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;');
    await _safeAddConstraint(queryInterface, 'VariableAttributes', 'VariableAttributes_evseTypeId_fkey', 'ALTER TABLE "VariableAttributes" ADD CONSTRAINT "VariableAttributes_evseTypeId_fkey" FOREIGN KEY ("evseDatabaseId") REFERENCES "EvseTypes" ("databaseId") ON UPDATE CASCADE ON DELETE SET NULL;');
  },

  down: async (queryInterface: QueryInterface) => {
    const removeColumnSafely = async (tableName: string, columnName: string) => {
      try {
        await _safeRemove(queryInterface, tableName, columnName);
      } catch (e: any) {
        console.log(`Could not remove ${columnName} from ${tableName} (it might not exist):`, e.message);
      }
    };
    const renameColumnSafely = async (tableName: string, oldName: string, newName: string) => {
      try {
        await _safeRename(queryInterface, tableName, oldName, newName);
      } catch (e: any) {
        console.log(`Could not rename ${oldName} to ${newName} in ${tableName}:`, e.message);
      }
    };
    const addColumnSafely = async (tableName: string, columnName: string, options: any) => {
      try {
        await _safeAdd(queryInterface, tableName, columnName, options);
      } catch (e: any) {
        if (e.message && e.message.includes('already exists')) {
          console.log(`Column ${columnName} already exists in ${tableName}, skipping...`);
        } else {
          throw e;
        }
      }
    };
    // 1. Drop all foreign key constraints added in up
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_evseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_tariffId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_authorizationId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_connectorId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Transactions" DROP CONSTRAINT IF EXISTS "Transactions_locationId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "ChargingNeeds" DROP CONSTRAINT IF EXISTS "ChargingNeeds_evseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Authorizations" DROP CONSTRAINT IF EXISTS "Authorizations_tenantPartnerId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Authorizations" DROP CONSTRAINT IF EXISTS "Authorizations_groupAuthorizationId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Evses" DROP CONSTRAINT IF EXISTS "Evses_stationId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Connectors" DROP CONSTRAINT IF EXISTS "Connectors_evseId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Tariffs" DROP CONSTRAINT IF EXISTS "Tariffs_connectorId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "LocalListAuthorizations" DROP CONSTRAINT IF EXISTS "LocalListAuthorizations_groupAuthorizationId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Components" DROP CONSTRAINT IF EXISTS "Components_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "Reservations" DROP CONSTRAINT IF EXISTS "Reservations_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "TransactionEvents" DROP CONSTRAINT IF EXISTS "TransactionEvents_evseTypeId_fkey";',
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "VariableAttributes" DROP CONSTRAINT IF EXISTS "VariableAttributes_evseTypeId_fkey";',
    );

    // 2. Remove all columns added in up
    await _safeRename(queryInterface, 'ChargingNeeds', 'evseId', 'evseDatabaseId');
    await _safeRemove(queryInterface, 'Evses', 'stationId');
    await _safeRemove(queryInterface, 'TransactionEvents', 'idTokenValue');
    await _safeRemove(queryInterface, 'Transactions', 'evseId');
    await _safeRemove(queryInterface, 'Authorizations', 'tenantPartnerId');
    await _safeRemove(queryInterface, 'Connectors', 'evseId');
    await _safeRemove(queryInterface, 'Tariffs', 'connectorId');
    await _safeRemove(queryInterface, 'Transactions', 'tariffId');
    await _safeRemove(queryInterface, 'Transactions', 'authorizationId');
    await _safeRemove(queryInterface, 'Transactions', 'connectorId');
    await _safeRemove(queryInterface, 'Transactions', 'locationId');
    await _safeRemove(queryInterface, 'LocalListAuthorizations', 'groupAuthorizationId');
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'idTokenId', {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'IdTokens',
        key: 'id',
      },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
    await _safeRemove(queryInterface, 'LocalListAuthorizations', 'idToken');
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'idTokenType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'additionalInfo', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'status', {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'Accepted',
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'cacheExpiryDateTime', {
      type: DataTypes.DATE,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'chargingPriority', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'language1', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'language2', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'personalMessage', {
      type: DataTypes.JSON,
      allowNull: true,
    });
    await _safeRemove(queryInterface, 'LocalListAuthorizations', 'idTokenInfoId');
    await _safeAdd(queryInterface, 'LocalListAuthorizations', 'customData', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Evses', 'evseTypeId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'TransactionEvents', 'idTokenType', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeRemove(queryInterface, 'TransactionEvents', 'idTokenId');
    await _safeAdd(queryInterface, 'Evses', 'evseId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Evses', 'physicalReference', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Evses', 'removed', {
      type: DataTypes.BOOLEAN,
      allowNull: true,
    });
    // ChargingStation: Remove columns
    await _safeRemove(queryInterface, 'ChargingStations', 'coordinates');
    await _safeRemove(queryInterface, 'ChargingStations', 'floorLevel');
    await _safeRemove(queryInterface, 'ChargingStations', 'parkingRestrictions');
    await _safeRemove(queryInterface, 'ChargingStations', 'capabilities');
    // Tariff: Remove column
    await _safeRemove(queryInterface, 'Tariffs', 'tariffAltText');

    // 3. Drop EvseTypes table
    await queryInterface.dropTable('EvseTypes');

    // 4. Restore Evses table PK/index as needed
    await _safeAdd(queryInterface, 'Evses', 'databaseId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await queryInterface.sequelize.query(
      'ALTER TABLE "Evses" DROP CONSTRAINT IF EXISTS "Evses_pkey" CASCADE;',
    );

    // Revert partnerProfileOCPI to partnerProfile in TenantPartners ---
    const tenantPartnersTable = 'TenantPartners';
    const oldColumn = 'partnerProfile';
    const newColumn = 'partnerProfileOCPI';
    const tenantPartnersDesc = await queryInterface.describeTable(tenantPartnersTable);
    if (tenantPartnersDesc[newColumn] && !tenantPartnersDesc[oldColumn]) {
      await _safeRename(queryInterface, tenantPartnersTable, newColumn, oldColumn);
    }
  },
};
