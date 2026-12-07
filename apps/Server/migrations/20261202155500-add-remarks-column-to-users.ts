// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add remarks column to Users table.
 *
 * Matches User.remarks (@Column(DataType.TEXT)) used for Land Owner / user notes.
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Users"
        ADD COLUMN IF NOT EXISTS "remarks" TEXT;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Users" DROP COLUMN IF EXISTS "remarks";
    `);
  },
};
