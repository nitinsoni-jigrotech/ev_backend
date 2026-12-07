// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Starting Database Schema Consolidation Migration...');

    // 1. Add Columns to "Users" Table
    try {
      const table = await queryInterface.describeTable('Users');
      if (!table.company) await _safeAdd(queryInterface, 'Users', 'company', { type: DataTypes.STRING, allowNull: true });
      if (!table.gstin) await _safeAdd(queryInterface, 'Users', 'gstin', { type: DataTypes.STRING, allowNull: true });
      if (!table.pan) await _safeAdd(queryInterface, 'Users', 'pan', { type: DataTypes.STRING, allowNull: true });
      if (!table.accountHolder) await _safeAdd(queryInterface, 'Users', 'accountHolder', { type: DataTypes.STRING, allowNull: true });
      if (!table.bankName) await _safeAdd(queryInterface, 'Users', 'bankName', { type: DataTypes.STRING, allowNull: true });
      if (!table.accountNumber) await _safeAdd(queryInterface, 'Users', 'accountNumber', { type: DataTypes.STRING, allowNull: true });
      if (!table.ifsc) await _safeAdd(queryInterface, 'Users', 'ifsc', { type: DataTypes.STRING, allowNull: true });
      if (!table.bookingEvents) await _safeAdd(queryInterface, 'Users', 'bookingEvents', { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false });
      if (!table.chargingEvents) await _safeAdd(queryInterface, 'Users', 'chargingEvents', { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false });
      if (!table.settlementUpdates) await _safeAdd(queryInterface, 'Users', 'settlementUpdates', { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false });
      if (!table.chargerFaults) await _safeAdd(queryInterface, 'Users', 'chargerFaults', { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false });
      if (!table.customerReviews) await _safeAdd(queryInterface, 'Users', 'customerReviews', { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false });
      console.log('Extended "Users" table with custom profile fields.');
    } catch (e: any) {
      console.warn('Could not add columns to Users table:', e.message);
    }

    // 2. Add Columns to "Bookings" Table
    try {
      const table = await queryInterface.describeTable('Bookings');
      if (!table.ownerId) await _safeAdd(queryInterface, 'Bookings', 'ownerId', { type: DataTypes.STRING, allowNull: true });
      if (!table.cancelReason) await _safeAdd(queryInterface, 'Bookings', 'cancelReason', { type: DataTypes.STRING, allowNull: true });
      if (!table.cancelRemarks) await _safeAdd(queryInterface, 'Bookings', 'cancelRemarks', { type: DataTypes.TEXT, allowNull: true });
      if (!table.transactionId) await _safeAdd(queryInterface, 'Bookings', 'transactionId', { type: DataTypes.STRING, allowNull: true });
      if (!table.paymentMethod) await _safeAdd(queryInterface, 'Bookings', 'paymentMethod', { type: DataTypes.STRING, allowNull: true });
      if (!table.slotDate) await _safeAdd(queryInterface, 'Bookings', 'slotDate', { type: DataTypes.STRING, allowNull: true });
      if (!table.slotTime) await _safeAdd(queryInterface, 'Bookings', 'slotTime', { type: DataTypes.STRING, allowNull: true });
      if (!table.chargingType) await _safeAdd(queryInterface, 'Bookings', 'chargingType', { type: DataTypes.STRING, allowNull: true });
      if (!table.customerName) await _safeAdd(queryInterface, 'Bookings', 'customerName', { type: DataTypes.STRING, allowNull: true });
      if (!table.customerPhone) await _safeAdd(queryInterface, 'Bookings', 'customerPhone', { type: DataTypes.STRING, allowNull: true });
      if (!table.customerEmail) await _safeAdd(queryInterface, 'Bookings', 'customerEmail', { type: DataTypes.STRING, allowNull: true });
      if (!table.vehicleModel) await _safeAdd(queryInterface, 'Bookings', 'vehicleModel', { type: DataTypes.STRING, allowNull: true });
      if (!table.vehiclePlate) await _safeAdd(queryInterface, 'Bookings', 'vehiclePlate', { type: DataTypes.STRING, allowNull: true });
      console.log('Extended "Bookings" table with station-owner fields.');
    } catch (e: any) {
      console.warn('Could not add columns to Bookings table:', e.message);
    }

    // 3. Add Columns to "Settlements" Table
    try {
      const table = await queryInterface.describeTable('Settlements');
      if (!table.grossRevenue) await _safeAdd(queryInterface, 'Settlements', 'grossRevenue', { type: DataTypes.DECIMAL(10, 2), allowNull: true });
      if (!table.platformCommission) await _safeAdd(queryInterface, 'Settlements', 'platformCommission', { type: DataTypes.DECIMAL(10, 2), allowNull: true });
      if (!table.netPayable) await _safeAdd(queryInterface, 'Settlements', 'netPayable', { type: DataTypes.DECIMAL(10, 2), allowNull: true });
      if (!table.commissionRate) await _safeAdd(queryInterface, 'Settlements', 'commissionRate', { type: DataTypes.STRING, defaultValue: '10%', allowNull: true });
      if (!table.utrNumber) await _safeAdd(queryInterface, 'Settlements', 'utrNumber', { type: DataTypes.STRING, allowNull: true });
      if (!table.paidAt) await _safeAdd(queryInterface, 'Settlements', 'paidAt', { type: DataTypes.DATE, allowNull: true });
      if (!table.issueRaised) await _safeAdd(queryInterface, 'Settlements', 'issueRaised', { type: DataTypes.BOOLEAN, defaultValue: false, allowNull: false });
      if (!table.issueDescription) await _safeAdd(queryInterface, 'Settlements', 'issueDescription', { type: DataTypes.TEXT, allowNull: true });
      console.log('Extended "Settlements" table with details.');
    } catch (e: any) {
      console.warn('Could not add columns to Settlements table:', e.message);
    }

    // 4. Data Migration
    try {
      console.log('Migrating StationOwnerUsers and TechnicianUsers data...');
      
      // Migrate StationOwnerUsers to Users
      await queryInterface.sequelize.query(`
        INSERT INTO "Users" (
          id, email, password, name, role, avatar, mobile, status, company,
          "businessName", gstin, pan, address, "accountHolder", "bankName",
          "accountNumber", ifsc, "bookingEvents", "chargingEvents",
          "settlementUpdates", "chargerFaults", "customerReviews", otp, "otpExpiresAt",
          "fcmToken", "createdAt", "updatedAt"
        )
        SELECT 
          id, email, password, name, role, avatar, phone, status, company,
          "businessName", gstin, pan, "registeredAddress", "accountHolder", "bankName",
          "accountNumber", ifsc, "bookingEvents", "chargingEvents",
          "settlementUpdates", "chargerFaults", "customerReviews", otp, "otpExpiresAt",
          "fcmToken", "createdAt", "updatedAt"
        FROM "StationOwnerUsers"
        ON CONFLICT (email) DO UPDATE SET
          company = EXCLUDED.company,
          gstin = EXCLUDED.gstin,
          pan = EXCLUDED.pan,
          "accountHolder" = EXCLUDED."accountHolder",
          "bankName" = EXCLUDED."bankName",
          "accountNumber" = EXCLUDED."accountNumber",
          ifsc = EXCLUDED.ifsc,
          "bookingEvents" = EXCLUDED."bookingEvents",
          "chargingEvents" = EXCLUDED."chargingEvents",
          "settlementUpdates" = EXCLUDED."settlementUpdates",
          "chargerFaults" = EXCLUDED."chargerFaults",
          "customerReviews" = EXCLUDED."customerReviews"
      `);

      // Migrate TechnicianUsers to Users
      await queryInterface.sequelize.query(`
        INSERT INTO "Users" (
          id, email, password, name, role, avatar, status, otp, "otpExpiresAt", "fcmToken", "createdAt", "updatedAt"
        )
        SELECT 
          id, email, password, name, role, avatar, status, otp, "otpExpiresAt", "fcmToken", "createdAt", "updatedAt"
        FROM "TechnicianUsers"
        ON CONFLICT (email) DO UPDATE SET
          status = EXCLUDED.status,
          otp = EXCLUDED.otp,
          "otpExpiresAt" = EXCLUDED."otpExpiresAt",
          "fcmToken" = EXCLUDED."fcmToken"
      `);

      console.log('Migrating Bookings data...');
      // Migrate StationOwnerBookings to Bookings
      // Note: Map stationId (integer location ID) as the string station ID if a match is found, or convert to string.
      // We also check for conflicting booking IDs to avoid primary key constraints.
      await queryInterface.sequelize.query(`
        INSERT INTO "Bookings" (
          id, "ownerId", "stationId", "startTime", "endTime", status, amount, energy,
          "cancelReason", "cancelRemarks", "transactionId", "paymentMethod", "paymentStatus",
          "slotDate", "slotTime", "chargingType", "customerName", "customerPhone",
          "customerEmail", "vehicleModel", "vehiclePlate", "createdAt", "updatedAt"
        )
        SELECT 
          sob.id, sob."ownerId", CAST(sob."stationId" AS VARCHAR),
          (sob."slotDate" || ' ' || SPLIT_PART(sob."slotTime", ' - ', 1))::timestamp with time zone,
          (sob."slotDate" || ' ' || SPLIT_PART(sob."slotTime", ' - ', 1))::timestamp with time zone + interval '1 minute' * sob."durationMinutes",
          LOWER(sob.status), sob.amount, 0.0,
          sob."cancelReason", sob."cancelRemarks", sob."transactionId", sob."paymentMethod", sob."paymentStatus",
          sob."slotDate", sob."slotTime", sob."chargingType", sob."customerName", sob."customerPhone",
          sob."customerEmail", sob."vehicleModel", sob."vehiclePlate", sob."createdAt", sob."updatedAt"
        FROM "StationOwnerBookings" sob
        ON CONFLICT (id) DO NOTHING
      `);

      console.log('Migrating Settlements data...');
      // Migrate StationOwnerSettlements to Settlements
      await queryInterface.sequelize.query(`
        INSERT INTO "Settlements" (
          id, "ownerId", "stationId", period, amount, "grossRevenue", "platformCommission",
          "netPayable", "commissionRate", status, "utrNumber", "paidAt", "issueRaised",
          "issueDescription", "createdAt", "updatedAt"
        )
        SELECT 
          sos.id, sos."ownerId", CAST(sos."stationId" AS VARCHAR), sos.period,
          CAST(sos."netPayable" AS DOUBLE PRECISION), sos."grossRevenue", sos."platformCommission",
          sos."netPayable", sos."commissionRate", LOWER(sos.status), sos."utrNumber", sos."paidAt",
          sos."issueRaised", sos."issueDescription", sos."createdAt", sos."updatedAt"
        FROM "StationOwnerSettlements" sos
        ON CONFLICT (id) DO NOTHING
      `);

      console.log('Migrating SupportTickets data...');
      // Migrate StationOwnerTickets to SupportTickets
      await queryInterface.sequelize.query(`
        INSERT INTO "SupportTickets" (
          id, "userId", category, priority, "stationId", description, attachment, status, "createdAt", "updatedAt"
        )
        SELECT 
          'SO-TK-' || id, "ownerId", category, LOWER(priority), CAST("stationId" AS VARCHAR),
          description, "attachmentUrl", LOWER(status), "createdAt", "updatedAt"
        FROM "StationOwnerTickets"
        ON CONFLICT (id) DO NOTHING
      `);

      // Migrate TechnicianSupportTickets to SupportTickets
      await queryInterface.sequelize.query(`
        INSERT INTO "SupportTickets" (
          id, "userId", category, priority, description, attachment, status, "createdAt", "updatedAt"
        )
        SELECT 
          'TECH-TK-' || id, "technicianId", "issueType", LOWER(priority),
          description, "attachmentUrl", LOWER(status), "createdAt", "updatedAt"
        FROM "TechnicianSupportTickets"
        ON CONFLICT (id) DO NOTHING
      `);

      console.log('Migrating Notifications data...');
      // Migrate StationOwnerNotifications to EvNotifications (UserNotifications)
      await queryInterface.sequelize.query(`
        INSERT INTO "EvNotifications" (
          id, "userId", type, title, message, "isRead", "createdAt", "updatedAt"
        )
        SELECT 
          'SO-NT-' || id, "ownerId", type, title, description, "isRead", "createdAt", "updatedAt"
        FROM "StationOwnerNotifications"
        ON CONFLICT (id) DO NOTHING
      `);

      // Migrate TechnicianNotifications to EvNotifications (UserNotifications)
      await queryInterface.sequelize.query(`
        INSERT INTO "EvNotifications" (
          id, "userId", type, title, message, "isRead", "createdAt", "updatedAt"
        )
        SELECT 
          'TECH-NT-' || id, "userId", type, title, description, "isRead", "createdAt", "updatedAt"
        FROM "TechnicianNotifications"
        ON CONFLICT (id) DO NOTHING
      `);

      console.log('Data migration completed successfully.');
    } catch (e: any) {
      console.error('Data migration failed:', e.message);
      throw e;
    }

    // 5. Drop Redundant Tables
    try {
      console.log('Dropping redundant duplicate tables...');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "StationOwnerUsers" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "TechnicianUsers" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "StationOwnerBookings" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "StationOwnerSettlements" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "StationOwnerTickets" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "TechnicianSupportTickets" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "StationOwnerNotifications" CASCADE');
      await queryInterface.sequelize.query('DROP TABLE IF EXISTS "TechnicianNotifications" CASCADE');
      console.log('Redundant tables dropped successfully.');
    } catch (e: any) {
      console.warn('Could not drop redundant tables:', e.message);
    }

    console.log('Database Schema Consolidation Migration Finished.');
  },

  down: async (queryInterface: QueryInterface) => {
    // No-op down migration to preserve live data safety
  },
};
