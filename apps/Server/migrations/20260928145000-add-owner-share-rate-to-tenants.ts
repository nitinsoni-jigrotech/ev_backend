// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "ownerShareRate" DOUBLE PRECISION DEFAULT 20;`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Tenants" DROP COLUMN IF EXISTS "ownerShareRate";`
    );
  }
};
