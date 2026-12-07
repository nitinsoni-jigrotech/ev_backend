// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add remaining columns declared on the User model
 * (packages/core/.../model/User.ts) that were still missing from Users
 * after 20260914120000 — that migration was written against the
 * StationOwner/User.ts duplicate model and missed two fields that only
 * exist on the main User model: 'contacts' (JSONB) and 'accountName'.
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
      console.log(`[Migration] Column '${col}' already exists on '${table}' — skipping.`);
      return;
    }
    throw e;
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    await _safeAddColumn(queryInterface, 'Users', 'contacts', {
      type: DataType.JSONB,
      allowNull: true,
    });

    await _safeAddColumn(queryInterface, 'Users', 'accountName', {
      type: DataType.STRING,
      allowNull: true,
    });
  },

  down: async (queryInterface: QueryInterface) => {
    try { await queryInterface.removeColumn('Users', 'accountName'); } catch (_) {}
    try { await queryInterface.removeColumn('Users', 'contacts'); } catch (_) {}
  },
};
