// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add commission and assignment snapshot columns to Bookings table.
 *
 * adminId                - Snapshot of the admin ID managing this station at the time the session occurred.
 * adminCommissionAmount  - Frozen amount in INR earned by the admin for this session.
 * ownerCommissionAmount  - Frozen amount in INR earned by the station owner for this session.
 * adminCommissionRate    - Frozen % rate applied for admin commission.
 * ownerCommissionRate    - Frozen % rate applied for owner commission.
 */

const _safeAddColumn = async (q: QueryInterface, table: string, col: string, opts: any) => {
  try {
    await q.addColumn(table, col, opts);
  } catch (e: any) {
    if (
      e.message?.includes('already exists') ||
      e.message?.includes('duplicate column') ||
      e.message?.includes('already added')
    ) {
      console.log(`[Migration] Column '${col}' already exists on '${table}' - skipping.`);
      return;
    }
    throw e;
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    await _safeAddColumn(queryInterface, 'Bookings', 'adminId', {
      type: DataType.STRING,
      allowNull: true,
      comment: 'Snapshot: Admin ID assigned to station at time of session',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'adminCommissionAmount', {
      type: DataType.FLOAT,
      allowNull: true,
      comment: 'Snapshot: Frozen admin commission in INR',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'ownerCommissionAmount', {
      type: DataType.FLOAT,
      allowNull: true,
      comment: 'Snapshot: Frozen owner commission in INR',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'adminCommissionRate', {
      type: DataType.FLOAT,
      allowNull: true,
      comment: 'Snapshot: Frozen admin commission percentage',
    });

    await _safeAddColumn(queryInterface, 'Bookings', 'ownerCommissionRate', {
      type: DataType.FLOAT,
      allowNull: true,
      comment: 'Snapshot: Frozen owner commission percentage',
    });

    // Optional index for fast lookup of bookings by credited admin
    try {
      await queryInterface.addIndex('Bookings', ['adminId'], {
        name: 'idx_bookings_snapshot_admin_id',
        where: { adminId: { [Symbol.for('ne')]: null } } as any,
      });
    } catch (e: any) {
      if (!e.message?.includes('already exists')) throw e;
      console.log('[Migration] Index idx_bookings_snapshot_admin_id already exists - skipping.');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    try { await queryInterface.removeIndex('Bookings', 'idx_bookings_snapshot_admin_id'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'ownerCommissionRate'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'adminCommissionRate'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'ownerCommissionAmount'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'adminCommissionAmount'); } catch (_) {}
    try { await queryInterface.removeColumn('Bookings', 'adminId'); } catch (_) {}
  },
};
