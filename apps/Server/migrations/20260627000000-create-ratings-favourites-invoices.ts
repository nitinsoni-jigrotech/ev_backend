// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
    console.log('Creating Ratings, Favourites, and Invoices tables...');

    // ── Ratings ────────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Ratings', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      stationId: { type: DataTypes.STRING },
      bookingId: { type: DataTypes.STRING, allowNull: true },
      rating: { type: DataTypes.INTEGER, defaultValue: 5 },
      comment: { type: DataTypes.TEXT, allowNull: true },
      userName: { type: DataTypes.STRING, allowNull: true },
      userAvatar: { type: DataTypes.STRING, allowNull: true },
      likes: { type: DataTypes.INTEGER, defaultValue: 0 },
      dislikes: { type: DataTypes.INTEGER, defaultValue: 0 },
      verified: { type: DataTypes.BOOLEAN, defaultValue: true },
      tenantId: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Favourites ─────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Favourites', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING },
      stationId: { type: DataTypes.STRING },
      tenantId: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    // ── Invoices ───────────────────────────────────────────────────────────
    await _safeCreate(queryInterface, 'Invoices', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      invoiceNumber: { type: DataTypes.STRING, unique: true, allowNull: false },
      bookingId: { type: DataTypes.STRING, allowNull: false },
      userId: { type: DataTypes.STRING, allowNull: false },
      stationId: { type: DataTypes.STRING, allowNull: true },
      businessName: { type: DataTypes.STRING, allowNull: true },
      clientName: { type: DataTypes.STRING, allowNull: true },
      companyLogo: { type: DataTypes.STRING, allowNull: true },
      items: { type: DataTypes.JSON, allowNull: true },
      subTotal: { type: DataTypes.FLOAT, defaultValue: 0 },
      gstAmount: { type: DataTypes.FLOAT, defaultValue: 0 },
      gstPercent: { type: DataTypes.INTEGER, defaultValue: 18 },
      totalAmount: { type: DataTypes.FLOAT, defaultValue: 0 },
      currency: { type: DataTypes.STRING, defaultValue: 'INR' },
      status: { type: DataTypes.STRING, defaultValue: 'issued' },
      issuedAt: { type: DataTypes.DATE, allowNull: true },
      refundAmount: { type: DataTypes.FLOAT, defaultValue: 0 },
      chargingQuantity: { type: DataTypes.FLOAT, defaultValue: 0 },
      tenantId: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });

    console.log('Ratings, Favourites, and Invoices tables created successfully.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
    console.log('Dropping Ratings, Favourites, and Invoices tables...');
    await queryInterface.dropTable('Invoices');
    await queryInterface.dropTable('Favourites');
    await queryInterface.dropTable('Ratings');
    console.log('Tables dropped.');
}
