// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Fix missing columns in Refunds, Settlements tables
// and rename AdminNotifications to Notifications for model compatibility.

import { DataTypes, QueryInterface, QueryTypes } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Fixing missing columns and table names...');

  // 1. Add missing 'notes' column to Refunds table
  const refundColumns = await queryInterface.describeTable('Refunds');
  if (!refundColumns['notes']) {
    await _safeAdd(queryInterface, 'Refunds', 'notes', {
      type: DataTypes.TEXT,
      allowNull: true,
    });
    console.log('  Added "notes" column to Refunds.');
  }

  // 2. Add missing 'stationId' and 'period' columns to Settlements table
  const settlementColumns = await queryInterface.describeTable('Settlements');
  if (!settlementColumns['stationId']) {
    await _safeAdd(queryInterface, 'Settlements', 'stationId', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    console.log('  Added "stationId" column to Settlements.');
  }
  if (!settlementColumns['period']) {
    await _safeAdd(queryInterface, 'Settlements', 'period', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    console.log('  Added "period" column to Settlements.');
  }

  // 3. Rename AdminNotifications to Notifications (to match Sequelize model class name)
  const tableList = await queryInterface.sequelize.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'AdminNotifications'`,
    { type: QueryTypes.SELECT }
  );
  if (tableList.length > 0) {
    // Check if 'Notifications' table already exists
    const notifTable = await queryInterface.sequelize.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'Notifications'`,
      { type: QueryTypes.SELECT }
    );
    if (notifTable.length === 0) {
      await queryInterface.renameTable('AdminNotifications', 'Notifications');
      console.log('  Renamed "AdminNotifications" table to "Notifications".');
    }
  }

  // 4. Add missing columns to Notifications table
  try {
    const notifColumns = await queryInterface.describeTable('Notifications');
    const colsToAdd = [
      { name: 'status', type: DataTypes.STRING, defaultValue: 'sent' },
      { name: 'sentAt', type: DataTypes.DATE },
      { name: 'campaignName', type: DataTypes.STRING },
      { name: 'audience', type: DataTypes.STRING },
      { name: 'scheduleDate', type: DataTypes.STRING },
      { name: 'scheduleTime', type: DataTypes.STRING },
      { name: 'createdByAdminId', type: DataTypes.STRING },
      { name: 'tenantId', type: DataTypes.STRING },
      { name: 'subject', type: DataTypes.STRING },
      { name: 'preheader', type: DataTypes.STRING },
      { name: 'templateStyle', type: DataTypes.STRING },
    ];
    for (const c of colsToAdd) {
      if (!notifColumns[c.name]) {
        await _safeAdd(queryInterface, 'Notifications', c.name, {
          type: c.type,
          allowNull: true,
          defaultValue: c.defaultValue,
        });
        console.log(`  Added "${c.name}" column to Notifications.`);
      }
    }
  } catch (e) {
    console.log('  Notifications table not found, skipping column additions.');
  }

  console.log('Fix migration completed.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  // Reverse: rename back and remove columns
  try {
    await _safeRemove(queryInterface, 'Notifications', 'sentAt');
    await _safeRemove(queryInterface, 'Notifications', 'status');
    await queryInterface.renameTable('Notifications', 'AdminNotifications');
  } catch (e) { /* ignore */ }

  try {
    await _safeRemove(queryInterface, 'Settlements', 'period');
    await _safeRemove(queryInterface, 'Settlements', 'stationId');
  } catch (e) { /* ignore */ }

  try {
    await _safeRemove(queryInterface, 'Refunds', 'notes');
  } catch (e) { /* ignore */ }
}
