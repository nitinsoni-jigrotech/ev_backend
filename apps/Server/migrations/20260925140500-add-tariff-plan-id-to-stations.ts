// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "tariffPlanId" VARCHAR(255);`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Stations" DROP COLUMN IF EXISTS "tariffPlanId";`
    );
  }
};
