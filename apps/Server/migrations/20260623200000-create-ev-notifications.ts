// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Creates the EvNotifications table (EV app "Notification" screen) and backfills
// the WalletTransaction display/status columns + the User.address column used by
// the Wallet History and Profile/Setting screens.
//
// Every step is guarded (table-exists / describeTable) so it is idempotent and
// safe to run alongside other EV-app migrations.

import { DataTypes, QueryInterface, QueryTypes } from 'sequelize';

const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


async function tableExists(queryInterface: QueryInterface, tableName: string): Promise<boolean> {
  const rows = await queryInterface.sequelize.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = :tableName`,
    { type: QueryTypes.SELECT, replacements: { tableName } },
  );
  return rows.length > 0;
}

export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Creating EvNotifications table + EV app wallet/profile columns...');

  // ── EvNotifications ───────────────────────────────────────────────────────
  if (!(await tableExists(queryInterface, 'EvNotifications'))) {
    await _safeCreate(queryInterface, 'EvNotifications', {
      id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
      userId: { type: DataTypes.STRING, allowNull: false },
      type: { type: DataTypes.STRING },
      title: { type: DataTypes.STRING },
      message: { type: DataTypes.TEXT },
      isRead: { type: DataTypes.BOOLEAN, defaultValue: false },
      actionLabel: { type: DataTypes.STRING },
      actionRef: { type: DataTypes.STRING },
      tenantId: { type: DataTypes.STRING },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });
    await _safeAddIndex(queryInterface, 'EvNotifications', ['userId']);
    await _safeAddIndex(queryInterface, 'EvNotifications', ['userId', 'isRead']);
    console.log('  Created "EvNotifications" table.');
  }

  // ── WalletTransactions: status / title / category ─────────────────────────
  if (await tableExists(queryInterface, 'WalletTransactions')) {
    const cols = await queryInterface.describeTable('WalletTransactions');
    if (!cols['status']) {
      await _safeAdd(queryInterface, 'WalletTransactions', 'status', {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: 'Success',
      });
      console.log('  Added "status" column to WalletTransactions.');
    }
    if (!cols['title']) {
      await _safeAdd(queryInterface, 'WalletTransactions', 'title', {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log('  Added "title" column to WalletTransactions.');
    }
    if (!cols['category']) {
      await _safeAdd(queryInterface, 'WalletTransactions', 'category', {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: 'topup',
      });
      console.log('  Added "category" column to WalletTransactions.');
    }
  }

  // ── Users: address ────────────────────────────────────────────────────────
  if (await tableExists(queryInterface, 'Users')) {
    const cols = await queryInterface.describeTable('Users');
    if (!cols['address']) {
      await _safeAdd(queryInterface, 'Users', 'address', {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log('  Added "address" column to Users.');
    }
  }

  console.log('EvNotifications migration completed.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  try {
    await queryInterface.dropTable('EvNotifications');
  } catch (e) {
    /* ignore */
  }
  for (const col of ['status', 'title', 'category']) {
    try {
      await _safeRemove(queryInterface, 'WalletTransactions', col);
    } catch (e) {
      /* ignore */
    }
  }
  // Note: Users.address is intentionally left in place on rollback — it is shared
  // with the Profile/Setting feature and may be owned by another migration.
}
