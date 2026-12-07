// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * Expands AuthIdentities "type" check constraint to allow social login providers
 * ('GOOGLE', 'APPLE') alongside existing 'PHONE' and 'EMAIL'.
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "AuthIdentities" DROP CONSTRAINT IF EXISTS "AuthIdentities_type_check";
      ALTER TABLE "AuthIdentities" ADD CONSTRAINT "AuthIdentities_type_check"
        CHECK ("type" IN ('PHONE', 'EMAIL', 'GOOGLE', 'APPLE'));
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "AuthIdentities" DROP CONSTRAINT IF EXISTS "AuthIdentities_type_check";
      ALTER TABLE "AuthIdentities" ADD CONSTRAINT "AuthIdentities_type_check"
        CHECK ("type" IN ('PHONE', 'EMAIL'));
    `);
  },
};
