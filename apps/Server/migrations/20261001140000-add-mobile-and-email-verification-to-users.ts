// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add 'isMobileVerified' and 'isEmailVerified' boolean flags to Users table.
 * These columns track whether the user's mobile number and email have been verified via OTP.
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
    await _safeAddColumn(queryInterface, 'Users', 'isMobileVerified', {
      type: DataType.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Whether user phone number has been verified via OTP',
    });

    await _safeAddColumn(queryInterface, 'Users', 'isEmailVerified', {
      type: DataType.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      comment: 'Whether user email address has been verified via OTP/link',
    });
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await queryInterface.removeColumn('Users', 'isEmailVerified');
    } catch (_) {}
    try {
      await queryInterface.removeColumn('Users', 'isMobileVerified');
    } catch (_) {}
  },
};
