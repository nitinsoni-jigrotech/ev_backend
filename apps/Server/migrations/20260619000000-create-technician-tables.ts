// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';
import * as crypto from 'node:crypto';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


// Hash function using Node.js built-in crypto
function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

export default {
  up: async (queryInterface: QueryInterface) => {
    const now = new Date();

    // 1. Create TechnicianUsers Table
    await _safeCreate(queryInterface, 'TechnicianUsers', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      email: {
        type: DataType.STRING,
        allowNull: false,
        unique: true,
      },
      password: {
        type: DataType.STRING,
        allowNull: false,
      },
      name: {
        type: DataType.STRING,
        allowNull: false,
      },
      role: {
        type: DataType.STRING,
        allowNull: false,
      },
      avatar: {
        type: DataType.STRING,
        allowNull: true,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });

    // 2. Create TechnicianFaults Table
    await _safeCreate(queryInterface, 'TechnicianFaults', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      chargerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      technicianId: {
        type: DataType.STRING,
        allowNull: true,
      },
      errorCode: {
        type: DataType.STRING,
        allowNull: false,
      },
      priority: {
        type: DataType.STRING,
        allowNull: false,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Open',
      },
      reportedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      description: {
        type: DataType.TEXT,
        allowNull: false,
      },
      escalationReason: {
        type: DataType.STRING,
        allowNull: true,
      },
      escalationComments: {
        type: DataType.TEXT,
        allowNull: true,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });

    // 3. Create TechnicianInspectionChecklists Table
    await _safeCreate(queryInterface, 'TechnicianInspectionChecklists', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      faultId: {
        type: DataType.STRING,
        allowNull: false,
        unique: true,
      },
      technicianId: {
        type: DataType.STRING,
        allowNull: false,
      },
      items: {
        type: DataType.JSONB,
        allowNull: false,
      },
      technicianRemarks: {
        type: DataType.TEXT,
        allowNull: true,
      },
      photos: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '[]',
      },
      completedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });

    // 4. Create TechnicianServiceReports Table
    await _safeCreate(queryInterface, 'TechnicianServiceReports', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      faultId: {
        type: DataType.STRING,
        allowNull: true,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      chargerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      issue: {
        type: DataType.TEXT,
        allowNull: false,
      },
      resolution: {
        type: DataType.TEXT,
        allowNull: false,
      },
      partsReplaced: {
        type: DataType.STRING,
        allowNull: false,
      },
      notes: {
        type: DataType.TEXT,
        allowNull: true,
      },
      beforePhotos: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '[]',
      },
      afterPhotos: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '[]',
      },
      responseTime: {
        type: DataType.STRING,
        allowNull: false,
      },
      repairTime: {
        type: DataType.STRING,
        allowNull: false,
      },
      downtime: {
        type: DataType.STRING,
        allowNull: false,
      },
      slaStatus: {
        type: DataType.STRING,
        allowNull: false,
      },
      jobRating: {
        type: DataType.INTEGER,
        allowNull: true,
      },
      customerFeedback: {
        type: DataType.TEXT,
        allowNull: true,
      },
      timeline: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '[]',
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
    });

    // 5. Create TechnicianInventoryParts Table
    await _safeCreate(queryInterface, 'TechnicianInventoryParts', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      partName: {
        type: DataType.STRING,
        allowNull: false,
        unique: true,
      },
      quantity: {
        type: DataType.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      location: {
        type: DataType.STRING,
        allowNull: false,
      },
      minStock: {
        type: DataType.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });

    // 6. Create TechnicianInventoryRequests Table
    await _safeCreate(queryInterface, 'TechnicianInventoryRequests', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      partName: {
        type: DataType.STRING,
        allowNull: false,
      },
      quantity: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      priority: {
        type: DataType.STRING,
        allowNull: false,
      },
      reason: {
        type: DataType.TEXT,
        allowNull: false,
      },
      technicianId: {
        type: DataType.STRING,
        allowNull: false,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
    });

    // 7. Create TechnicianInventoryUsages Table
    await _safeCreate(queryInterface, 'TechnicianInventoryUsages', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      partName: {
        type: DataType.STRING,
        allowNull: false,
      },
      quantityUsed: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      ticketId: {
        type: DataType.STRING,
        allowNull: false,
      },
      notes: {
        type: DataType.TEXT,
        allowNull: true,
      },
      technicianId: {
        type: DataType.STRING,
        allowNull: false,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
    });

    // 8. Create TechnicianSupportTickets Table
    await _safeCreate(queryInterface, 'TechnicianSupportTickets', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      issueType: {
        type: DataType.STRING,
        allowNull: false,
      },
      priority: {
        type: DataType.STRING,
        allowNull: false,
      },
      description: {
        type: DataType.TEXT,
        allowNull: false,
      },
      attachmentUrl: {
        type: DataType.STRING,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Open',
      },
      technicianId: {
        type: DataType.STRING,
        allowNull: false,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
    });

    // 9. Create TechnicianNotifications Table
    await _safeCreate(queryInterface, 'TechnicianNotifications', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      userId: {
        type: DataType.STRING,
        allowNull: false,
      },
      title: {
        type: DataType.STRING,
        allowNull: false,
      },
      description: {
        type: DataType.TEXT,
        allowNull: false,
      },
      type: {
        type: DataType.STRING,
        allowNull: false,
      },
      isRead: {
        type: DataType.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
      },
    });

    // ==========================================
    // Seed initial mock data
    // ==========================================

    // 1. Seed TechnicianUsers
    const hashedPassword = hashPassword('password123');
    await queryInterface.bulkInsert('TechnicianUsers', [
      {
        id: 'TEC_001',
        email: 'technician@jakhar.com',
        password: hashedPassword,
        name: 'Rahul Sharma',
        role: 'TECHNICIAN',
        avatar: 'RS',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ADM_001',
        email: 'admin@jakhar.com',
        password: hashedPassword,
        name: 'Aditya Jakhar',
        role: 'ADMIN',
        avatar: 'AJ',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 2. Ensure Locations exist
    const locations = await queryInterface.sequelize.query(`SELECT id FROM "Locations" WHERE name = 'Sector 18 Hub'`);
    let locationId1, locationId2;
    if (locations[0].length === 0) {
      const loc1 = await queryInterface.sequelize.query(
        `INSERT INTO "Locations" (name, address, city, country, "createdAt", "updatedAt", "tenantId") 
         VALUES ('Sector 18 Hub', 'Block C, Sector 18', 'Noida', 'IN', NOW(), NOW(), 1) RETURNING id`
      );
      locationId1 = (loc1[0] as any[])[0].id;

      const loc2 = await queryInterface.sequelize.query(
        `INSERT INTO "Locations" (name, address, city, country, "createdAt", "updatedAt", "tenantId") 
         VALUES ('DLF Cyber Park', 'Cyber City, Phase II', 'Gurugram', 'IN', NOW(), NOW(), 1) RETURNING id`
      );
      locationId2 = (loc2[0] as any[])[0].id;
    } else {
      locationId1 = (locations[0] as any[])[0].id;
      const locations2 = await queryInterface.sequelize.query(`SELECT id FROM "Locations" WHERE name = 'DLF Cyber Park'`);
      locationId2 = locations2[0].length > 0 ? (locations2[0] as any[])[0].id : locationId1;
    }

    // 3. Ensure Charging Stations exist
    const cs1 = await queryInterface.sequelize.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = 'CHG-A1'`);
    if (cs1[0].length === 0) {
      await queryInterface.sequelize.query(
        `INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "createdAt", "updatedAt", "tenantId") 
         VALUES ('CHG-A1', ${locationId1}, true, 'ocpp2.0.1', NOW(), NOW(), 1)`
      );
      await queryInterface.sequelize.query(
        `INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "createdAt", "updatedAt", "tenantId") 
         VALUES ('CHG-A2', ${locationId1}, false, 'ocpp2.0.1', NOW(), NOW(), 1)`
      );
      await queryInterface.sequelize.query(
        `INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "createdAt", "updatedAt", "tenantId") 
         VALUES ('CHG-B1', ${locationId2}, true, 'ocpp2.0.1', NOW(), NOW(), 1)`
      );
    }

    // 4. Seed TechnicianFaults
    await queryInterface.bulkInsert('TechnicianFaults', [
      {
        id: 'FLT-8821',
        chargerId: 'CHG-A2',
        stationId: locationId1,
        technicianId: 'TEC_001',
        errorCode: 'E-204 OVER_TEMP',
        priority: 'CRITICAL',
        status: 'In Progress',
        reportedAt: new Date(Date.now() - 3600000 * 2), // 2 hours ago
        description: 'Connector temperature exceeded safe limit (85°C). Charger disabled automatically.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'FLT-8822',
        chargerId: 'CHG-B1',
        stationId: locationId2,
        technicianId: 'TEC_001',
        errorCode: 'E-101 COMM_ERR',
        priority: 'HIGH',
        status: 'Open',
        reportedAt: new Date(Date.now() - 3600000 * 4), // 4 hours ago
        description: 'Failed to communicate with local energy meter. Pulse counter error.',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 5. Seed TechnicianInventoryParts
    await queryInterface.bulkInsert('TechnicianInventoryParts', [
      {
        partName: 'Type-2 Connector Cable',
        quantity: 3,
        location: 'Van A-204',
        minStock: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        partName: 'CCS2 Plug Handle',
        quantity: 5,
        location: 'Van A-204',
        minStock: 3,
        createdAt: now,
        updatedAt: now,
      },
      {
        partName: '50A AC Contactor',
        quantity: 1,
        location: 'Van A-204',
        minStock: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        partName: 'RFID Reader Module',
        quantity: 4,
        location: 'Van A-204',
        minStock: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        partName: 'Ethernet Switch 5-Port',
        quantity: 0,
        location: 'Van A-204',
        minStock: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 6. Seed TechnicianServiceReports
    await queryInterface.bulkInsert('TechnicianServiceReports', [
      {
        id: 'TKT-10410',
        faultId: null,
        stationId: locationId1,
        chargerId: 'CHG-A1',
        issue: 'RFID Reader unresponsive, users unable to authenticate.',
        resolution: 'Replaced faulty RFID reader module with a new one and updated reader firmware.',
        partsReplaced: 'RFID Reader Module (1x)',
        notes: 'RFID verification succeeded on test. Tap responses back to < 200ms.',
        beforePhotos: JSON.stringify(['https://images.unsplash.com/photo-1558441719-ff34b0524a24?auto=format&fit=crop&q=80&w=400']),
        afterPhotos: JSON.stringify(['https://images.unsplash.com/photo-1563720223185-11003d516935?auto=format&fit=crop&q=80&w=400']),
        responseTime: '25 mins',
        repairTime: '40 mins',
        downtime: '1 hr 15 mins',
        slaStatus: 'Met',
        jobRating: 5,
        customerFeedback: 'Very professional, fixed the issue quickly.',
        timeline: JSON.stringify([
          { time: '10:15 AM', title: 'Ticket Assigned', detail: 'System auto-routed based on location.' },
          { time: '10:40 AM', title: 'Arrived at Site', detail: 'Began diagnostics on CHG-A1.' },
          { time: '11:05 AM', title: 'Repairs Completed', detail: 'Replaced RFID module and verified.' },
          { time: '11:20 AM', title: 'Ticket Closed', detail: 'Customer signed off.' },
        ]),
        createdAt: new Date(Date.now() - 3600000 * 24), // 1 day ago
        updatedAt: new Date(Date.now() - 3600000 * 24),
      },
    ]);

    // 7. Seed TechnicianNotifications
    await queryInterface.bulkInsert('TechnicianNotifications', [
      {
        userId: 'TEC_001',
        title: 'Critical Alert: CHG-A2 Overheat',
        description: 'CHG-A2 has triggered an overheat alarm (87°C). Station shut down automatically.',
        type: 'critical',
        isRead: false,
        createdAt: new Date(Date.now() - 600000), // 10 mins ago
        updatedAt: new Date(Date.now() - 600000),
      },
      {
        userId: 'TEC_001',
        title: 'New Ticket Assigned: CHG-B1 Offline',
        description: 'Communication error reported. Please run diagnostics on-site.',
        type: 'info',
        isRead: false,
        createdAt: new Date(Date.now() - 1200000), // 20 mins ago
        updatedAt: new Date(Date.now() - 1200000),
      },
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable('TechnicianNotifications');
    await queryInterface.dropTable('TechnicianSupportTickets');
    await queryInterface.dropTable('TechnicianInventoryUsages');
    await queryInterface.dropTable('TechnicianInventoryRequests');
    await queryInterface.dropTable('TechnicianInventoryParts');
    await queryInterface.dropTable('TechnicianServiceReports');
    await queryInterface.dropTable('TechnicianInspectionChecklists');
    await queryInterface.dropTable('TechnicianFaults');
    await queryInterface.dropTable('TechnicianUsers');
  },
};
