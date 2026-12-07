// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "ChargingStations" ADD COLUMN IF NOT EXISTS "status" VARCHAR(255) DEFAULT 'Active';`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "ChargingStations" DROP COLUMN IF EXISTS "status";`
    );
  }
};
