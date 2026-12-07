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

    // 1. Create StationOwnerUsers Table
    await _safeCreate(queryInterface, 'StationOwnerUsers', {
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
        defaultValue: 'STATION_OWNER',
      },
      avatar: {
        type: DataType.STRING,
        allowNull: true,
      },
      phone: {
        type: DataType.STRING,
        allowNull: true,
      },
      company: {
        type: DataType.STRING,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Active',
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

    // 2. Create StationOwnerRequests Table
    await _safeCreate(queryInterface, 'StationOwnerRequests', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      ownerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      name: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationType: {
        type: DataType.STRING,
        allowNull: false,
      },
      businessType: {
        type: DataType.STRING,
        allowNull: false,
      },
      ownershipType: {
        type: DataType.STRING,
        allowNull: false,
      },
      contactPersonName: {
        type: DataType.STRING,
        allowNull: false,
      },
      mobileNumber: {
        type: DataType.STRING,
        allowNull: false,
      },
      emailAddress: {
        type: DataType.STRING,
        allowNull: false,
      },
      alternateContactNumber: {
        type: DataType.STRING,
        allowNull: true,
      },
      description: {
        type: DataType.TEXT,
        allowNull: true,
      },
      addressLine1: {
        type: DataType.STRING,
        allowNull: false,
      },
      addressLine2: {
        type: DataType.STRING,
        allowNull: true,
      },
      landmark: {
        type: DataType.STRING,
        allowNull: true,
      },
      city: {
        type: DataType.STRING,
        allowNull: false,
      },
      state: {
        type: DataType.STRING,
        allowNull: false,
      },
      pinCode: {
        type: DataType.STRING,
        allowNull: false,
      },
      latitude: {
        type: DataType.STRING,
        allowNull: true,
      },
      longitude: {
        type: DataType.STRING,
        allowNull: true,
      },
      availableSpace: {
        type: DataType.STRING,
        allowNull: true,
      },
      powerAvailability: {
        type: DataType.STRING,
        allowNull: true,
      },
      powerConnectionType: {
        type: DataType.STRING,
        allowNull: true,
      },
      gridDistance: {
        type: DataType.STRING,
        allowNull: true,
      },
      backupAvailability: {
        type: DataType.STRING,
        allowNull: true,
      },
      amenities: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '[]',
      },
      gstNumber: {
        type: DataType.STRING,
        allowNull: true,
      },
      panNumber: {
        type: DataType.STRING,
        allowNull: true,
      },
      documents: {
        type: DataType.JSONB,
        allowNull: false,
        defaultValue: '{}',
      },
      accountHolderName: {
        type: DataType.STRING,
        allowNull: true,
      },
      bankName: {
        type: DataType.STRING,
        allowNull: true,
      },
      accountNumber: {
        type: DataType.STRING,
        allowNull: true,
      },
      ifscCode: {
        type: DataType.STRING,
        allowNull: true,
      },
      branchName: {
        type: DataType.STRING,
        allowNull: true,
      },
      upiId: {
        type: DataType.STRING,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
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

    // 3. Create StationOwnerChargerRequests Table
    await _safeCreate(queryInterface, 'StationOwnerChargerRequests', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      ownerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: true,
      },
      chargerType: {
        type: DataType.STRING,
        allowNull: false,
      },
      connectorType: {
        type: DataType.STRING,
        allowNull: false,
      },
      manufacturer: {
        type: DataType.STRING,
        allowNull: false,
      },
      modelName: {
        type: DataType.STRING,
        allowNull: false,
      },
      serialNumber: {
        type: DataType.STRING,
        allowNull: false,
      },
      numGuns: {
        type: DataType.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      installationDate: {
        type: DataType.STRING,
        allowNull: true,
      },
      capacity: {
        type: DataType.STRING,
        allowNull: false,
      },
      maxCurrent: {
        type: DataType.STRING,
        allowNull: false,
      },
      firmwareVersion: {
        type: DataType.STRING,
        allowNull: true,
      },
      connectivityType: {
        type: DataType.STRING,
        allowNull: false,
      },
      additionalNotes: {
        type: DataType.TEXT,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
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

    // 4. Create StationOwnerBookings Table
    await _safeCreate(queryInterface, 'StationOwnerBookings', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      ownerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      customerName: {
        type: DataType.STRING,
        allowNull: false,
      },
      customerPhone: {
        type: DataType.STRING,
        allowNull: false,
      },
      customerEmail: {
        type: DataType.STRING,
        allowNull: false,
      },
      vehicleModel: {
        type: DataType.STRING,
        allowNull: false,
      },
      vehiclePlate: {
        type: DataType.STRING,
        allowNull: false,
      },
      connectorType: {
        type: DataType.STRING,
        allowNull: false,
      },
      slotDate: {
        type: DataType.STRING,
        allowNull: false,
      },
      slotTime: {
        type: DataType.STRING,
        allowNull: false,
      },
      durationMinutes: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      chargingType: {
        type: DataType.STRING,
        allowNull: false,
      },
      amount: {
        type: DataType.DECIMAL(10, 2),
        allowNull: false,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Upcoming',
      },
      cancelReason: {
        type: DataType.STRING,
        allowNull: true,
      },
      cancelRemarks: {
        type: DataType.TEXT,
        allowNull: true,
      },
      transactionId: {
        type: DataType.STRING,
        allowNull: true,
      },
      paymentMethod: {
        type: DataType.STRING,
        allowNull: true,
      },
      paymentStatus: {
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

    // 5. Create StationOwnerSettlements Table
    await _safeCreate(queryInterface, 'StationOwnerSettlements', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      ownerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: false,
      },
      period: {
        type: DataType.STRING,
        allowNull: false,
      },
      grossRevenue: {
        type: DataType.DECIMAL(10, 2),
        allowNull: false,
      },
      platformCommission: {
        type: DataType.DECIMAL(10, 2),
        allowNull: false,
      },
      netPayable: {
        type: DataType.DECIMAL(10, 2),
        allowNull: false,
      },
      commissionRate: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: '10%',
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
      },
      utrNumber: {
        type: DataType.STRING,
        allowNull: true,
      },
      paidAt: {
        type: DataType.DATE,
        allowNull: true,
      },
      issueRaised: {
        type: DataType.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      issueDescription: {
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

    // 6. Create StationOwnerTickets Table
    await _safeCreate(queryInterface, 'StationOwnerTickets', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      ownerId: {
        type: DataType.STRING,
        allowNull: false,
      },
      category: {
        type: DataType.STRING,
        allowNull: false,
      },
      priority: {
        type: DataType.STRING,
        allowNull: false,
      },
      stationId: {
        type: DataType.INTEGER,
        allowNull: true,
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

    // 7. Create StationOwnerNotifications Table
    await _safeCreate(queryInterface, 'StationOwnerNotifications', {
      id: {
        type: DataType.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      ownerId: {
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
        defaultValue: 'info',
      },
      isRead: {
        type: DataType.BOOLEAN,
        allowNull: false,
        defaultValue: false,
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

    // ==========================================
    // Seed initial mock data
    // ==========================================

    // 1. Seed User
    const hashedPassword = hashPassword('password123');
    await queryInterface.bulkInsert('StationOwnerUsers', [
      {
        id: 'OWN_001',
        email: 'stationowner@jakhar.com',
        password: hashedPassword,
        name: 'Aditya Jakhar',
        role: 'STATION_OWNER',
        avatar: 'AJ',
        phone: '+91 98765 43210',
        company: 'Jakhar Powerpoint Corp',
        status: 'Active',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 2. Fetch Noida & Gurugram Locations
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

    // 3. Seed StationOwnerBookings
    await queryInterface.bulkInsert('StationOwnerBookings', [
      {
        id: 'BK-90217',
        ownerId: 'OWN_001',
        stationId: locationId1,
        customerName: 'Rohan Mehta',
        customerPhone: '+91 99999 88888',
        customerEmail: 'rohan.mehta@gmail.com',
        vehicleModel: 'Tata Nexon EV',
        vehiclePlate: 'DL 3C AY 4567',
        connectorType: 'CCS2 Fast Charger',
        slotDate: '2026-06-20',
        slotTime: '14:30 - 15:30',
        durationMinutes: 60,
        chargingType: 'DC Fast Charging',
        amount: 850.00,
        status: 'Upcoming',
        transactionId: 'TXN-9021701',
        paymentMethod: 'UPI',
        paymentStatus: 'Paid',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'BK-90218',
        ownerId: 'OWN_001',
        stationId: locationId1,
        customerName: 'Vikram Singh',
        customerPhone: '+91 98888 77777',
        customerEmail: 'vikram.singh@yahoo.com',
        vehicleModel: 'MG ZS EV',
        vehiclePlate: 'HR 26 DQ 1234',
        connectorType: 'CCS2 Fast Charger',
        slotDate: '2026-06-17',
        slotTime: '17:00 - 18:00',
        durationMinutes: 60,
        chargingType: 'DC Fast Charging',
        amount: 1120.00,
        status: 'Active',
        transactionId: 'TXN-9021802',
        paymentMethod: 'Credit Card',
        paymentStatus: 'Paid',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'BK-90219',
        ownerId: 'OWN_001',
        stationId: locationId2,
        customerName: 'Aman Verma',
        customerPhone: '+91 97777 66666',
        customerEmail: 'aman.verma@hotmail.com',
        vehicleModel: 'Hyundai Kona EV',
        vehiclePlate: 'UP 16 AT 9999',
        connectorType: 'Type 2 AC Charger',
        slotDate: '2026-06-16',
        slotTime: '10:00 - 12:00',
        durationMinutes: 120,
        chargingType: 'Fast AC',
        amount: 540.00,
        status: 'Completed',
        transactionId: 'TXN-9021903',
        paymentMethod: 'UPI',
        paymentStatus: 'Paid',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 4. Seed StationOwnerSettlements
    await queryInterface.bulkInsert('StationOwnerSettlements', [
      {
        id: 'SET-001',
        ownerId: 'OWN_001',
        stationId: locationId1,
        period: '01 Jun - 07 Jun 2026',
        grossRevenue: 93500.00,
        platformCommission: 9350.00,
        netPayable: 84150.00,
        commissionRate: '10%',
        status: 'Paid',
        utrNumber: 'UTR-90812739812',
        paidAt: new Date(Date.now() - 3600000 * 24 * 5), // 5 days ago
        issueRaised: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'SET-002',
        ownerId: 'OWN_001',
        stationId: locationId2,
        period: '08 Jun - 14 Jun 2026',
        grossRevenue: 124680.00,
        platformCommission: 12468.00,
        netPayable: 112212.00,
        commissionRate: '10%',
        status: 'Pending',
        issueRaised: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 5. Seed StationOwnerNotifications
    await queryInterface.bulkInsert('StationOwnerNotifications', [
      {
        ownerId: 'OWN_001',
        title: 'Settlement Approved',
        description: '₹84,150 settlement was approved and processed successfully to bank account.',
        type: 'success',
        isRead: false,
        createdAt: new Date(Date.now() - 3600000 * 2), // 2 hours ago
        updatedAt: new Date(Date.now() - 3600000 * 2),
      },
      {
        ownerId: 'OWN_001',
        title: 'Charger Offline',
        description: 'CHG-A2 at Sector 18 Hub went offline due to Connector temp alarm. Field Technician assigned.',
        type: 'critical',
        isRead: false,
        createdAt: new Date(Date.now() - 3600000 * 4), // 4 hours ago
        updatedAt: new Date(Date.now() - 3600000 * 4),
      },
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable('StationOwnerNotifications');
    await queryInterface.dropTable('StationOwnerTickets');
    await queryInterface.dropTable('StationOwnerSettlements');
    await queryInterface.dropTable('StationOwnerBookings');
    await queryInterface.dropTable('StationOwnerChargerRequests');
    await queryInterface.dropTable('StationOwnerRequests');
    await queryInterface.dropTable('StationOwnerUsers');
  },
};
