// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
    console.log('Creating EV App custom tables...');

    // ── Stations ──────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Stations', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      name: { type: DataTypes.STRING },
      ownerId: { type: DataTypes.STRING },
      address: { type: DataTypes.STRING },
      city: { type: DataTypes.STRING },
      state: { type: DataTypes.STRING },
      lat: { type: DataTypes.FLOAT },
      lng: { type: DataTypes.FLOAT },
      status: { type: DataTypes.STRING, defaultValue: 'pending' },
      facilities: { type: DataTypes.STRING },
      totalChargers: { type: DataTypes.INTEGER, defaultValue: 0 },
      uptime: { type: DataTypes.FLOAT, defaultValue: 0 },
      revenue: { type: DataTypes.FLOAT, defaultValue: 0 },
      rejectionReason: { type: DataTypes.TEXT },
      changeRequestNote: { type: DataTypes.TEXT },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Chargers ──────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Chargers', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      stationId: { type: DataTypes.STRING },
      ocppId: { type: DataTypes.STRING },
      type: { type: DataTypes.STRING },
      status: { type: DataTypes.STRING, defaultValue: 'inactive' },
      uptime: { type: DataTypes.FLOAT, defaultValue: 0 },
      power: { type: DataTypes.FLOAT },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Bookings ──────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Bookings', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      stationId: { type: DataTypes.STRING },
      chargerId: { type: DataTypes.STRING },
      startTime: { type: DataTypes.DATE },
      endTime: { type: DataTypes.DATE },
      status: { type: DataTypes.STRING, defaultValue: 'upcoming' },
      amount: { type: DataTypes.FLOAT, defaultValue: 0 },
      energy: { type: DataTypes.FLOAT, defaultValue: 0 },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── WalletTransactions ────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'WalletTransactions', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      type: { type: DataTypes.STRING },
      amount: { type: DataTypes.FLOAT },
      description: { type: DataTypes.STRING },
      reference: { type: DataTypes.STRING },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── SupportTickets ────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'SupportTickets', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      subject: { type: DataTypes.STRING },
      category: { type: DataTypes.STRING },
      subCategory: { type: DataTypes.STRING },
      stationId: { type: DataTypes.STRING },
      chargerId: { type: DataTypes.STRING },
      transactionId: { type: DataTypes.STRING },
      description: { type: DataTypes.TEXT },
      attachment: { type: DataTypes.STRING },
      contactEmail: { type: DataTypes.STRING },
      contactPhone: { type: DataTypes.STRING },
      status: { type: DataTypes.STRING, defaultValue: 'open' },
      priority: { type: DataTypes.STRING, defaultValue: 'medium' },
      assignedTo: { type: DataTypes.STRING },
      messages: { type: DataTypes.JSONB, defaultValue: [] },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Offers ────────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Offers', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      code: { type: DataTypes.STRING, unique: true },
      title: { type: DataTypes.STRING },
      discountType: { type: DataTypes.STRING },
      value: { type: DataTypes.FLOAT },
      maxUses: { type: DataTypes.INTEGER, defaultValue: 0 },
      usedCount: { type: DataTypes.INTEGER, defaultValue: 0 },
      validFrom: { type: DataTypes.DATE },
      validTo: { type: DataTypes.DATE },
      status: { type: DataTypes.STRING, defaultValue: 'active' },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Settlements ───────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Settlements', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      ownerId: { type: DataTypes.STRING },
      amount: { type: DataTypes.FLOAT },
      status: { type: DataTypes.STRING, defaultValue: 'pending' },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Refunds ───────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Refunds', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      bookingId: { type: DataTypes.STRING },
      amount: { type: DataTypes.FLOAT },
      status: { type: DataTypes.STRING, defaultValue: 'Pending' },
      reason: { type: DataTypes.STRING },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── AdminNotifications ────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'AdminNotifications', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      type: { type: DataTypes.STRING },
      title: { type: DataTypes.STRING },
      message: { type: DataTypes.TEXT },
      targetRole: { type: DataTypes.STRING },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── ApprovalRequests: SKIP - already created in 20260621000000-create-users-table.ts ──

    console.log('EV App custom tables created successfully.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
    console.log('Dropping EV App custom tables...');
    await queryInterface.dropTable('AdminNotifications');
    await queryInterface.dropTable('Refunds');
    await queryInterface.dropTable('Settlements');
    await queryInterface.dropTable('Offers');
    await queryInterface.dropTable('SupportTickets');
    await queryInterface.dropTable('WalletTransactions');
    await queryInterface.dropTable('Bookings');
    await queryInterface.dropTable('Chargers');
    await queryInterface.dropTable('Stations');
    console.log('EV App custom tables dropped.');
}

