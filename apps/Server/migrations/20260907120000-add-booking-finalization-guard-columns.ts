// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add finalization-guard columns to Bookings table.
 *
 * linkedTxDbId      — integer FK to the Transactions.id row this booking is
 *                     bound to. Enables direct lookup at StopTransaction time,
 *                     eliminating the station-level FIFO fallback that caused
 *                     the Sept-2026 wrong-booking re-finalization incident.
 *
 * finalMeterReceived — idempotency guard: set to true once the confirmed
 *                     hardware final meter reading is applied and wallet ops
 *                     are complete. Any duplicate StopTransaction/replay is
 *                     rejected before touching the wallet.
 *
 * reversed          — backfill-script idempotency marker: set to true after
 *                     the one-time reversal script has credited back a wrongly-
 *                     debited amount. Prevents double-credit on a second run.
 */

const _safeAddColumn = async (q: QueryInterface, table: string, col: string, opts: any) => {
  try {
    await q.addColumn(table, col, opts);
  } catch (e: any) {
    // PostgreSQL: "column already exists" / SQLite: "duplicate column name"
    if (
      e.message?.includes('already exists') ||
      e.message?.includes('duplicate column') ||
      e.message?.includes('already added')
    ) {
      console.log(`[Migration] Column '${col}' already exists on '${table}' — skipping.`);
      return;
    }
    throw e;
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    await _safeAddColumn(queryInterface, 'Bookings', 'linkedTxDbId', {
      type: DataType.INTEGER,
      allowNull: true,
      comment: 'Internal DB PK (integer) of the Transaction row bound to this booking. Prevents FIFO-based booking mismatch at finalization time.',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'finalMeterReceived', {
      type: DataType.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Idempotency guard: true once confirmed hardware final meter reading applied and wallet ops completed.',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'reversed', {
      type: DataType.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Backfill-script idempotency marker: true after reversal script credits back a wrongly-debited amount.',
    });

    // Index for the new linked-tx lookup path (Step 0 in _findActiveBookingForStationOrTx)
    try {
      await queryInterface.addIndex('Bookings', ['linkedTxDbId'], {
        name: 'idx_bookings_linked_tx_db_id',
        where: { linkedTxDbId: { [Symbol.for('ne')]: null } } as any,
      });
    } catch (e: any) {
      if (!e.message?.includes('already exists')) throw e;
      console.log('[Migration] Index idx_bookings_linked_tx_db_id already exists — skipping.');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    try { await queryInterface.removeIndex('Bookings', 'idx_bookings_linked_tx_db_id'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'reversed'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'finalMeterReceived'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'linkedTxDbId'); } catch (_) {}
  },
};
