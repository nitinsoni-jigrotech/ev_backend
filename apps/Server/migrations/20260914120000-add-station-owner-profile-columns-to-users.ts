// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add missing StationOwnerUser profile columns to the Users table.
 *
 * The StationOwnerUser model (packages/core/.../model/StationOwner/User.ts,
 * tableName: 'Users') declares these columns, but migration
 * 20260725190000-add-missing-tables-and-columns-from-cjs added most of them
 * to a table called 'StationOwnerUsers' instead of 'Users'. That table
 * doesn't exist on some environments, so describeTable() throws, the whole
 * block is swallowed by its outer try/catch, and the columns never land on
 * Users — causing "column ... does not exist" on any station-owner query
 * that touches these fields (e.g. login).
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

const STRING_COLUMNS = ['userId', 'stationId', 'businessType', 'cinNumber', 'industryType', 'pincode', 'branchName', 'micrCode', 'upiId'];

const TEXT_COLUMNS = ['panCard', 'aadhaarCard', 'addressProof', 'photo', 'identityProof', 'gstCertificate', 'incorporationCertificate', 'tradeLicense', 'cancelledCheque'];

export default {
  up: async (queryInterface: QueryInterface) => {
    for (const col of STRING_COLUMNS) {
      await _safeAddColumn(queryInterface, 'Users', col, {
        type: DataType.STRING,
        allowNull: true,
      });
    }

    for (const col of TEXT_COLUMNS) {
      await _safeAddColumn(queryInterface, 'Users', col, {
        type: DataType.TEXT,
        allowNull: true,
      });
    }

    await _safeAddColumn(queryInterface, 'Users', 'agreementAccepted', {
      type: DataType.BOOLEAN,
      allowNull: true,
    });

    await _safeAddColumn(queryInterface, 'Users', 'contactPersons', {
      type: DataType.JSONB,
      allowNull: true,
    });
  },

  down: async (queryInterface: QueryInterface) => {
    for (const col of [...STRING_COLUMNS, ...TEXT_COLUMNS, 'agreementAccepted', 'contactPersons']) {
      try {
        await queryInterface.removeColumn('Users', col);
      } catch (_) {}
    }
  },
};
