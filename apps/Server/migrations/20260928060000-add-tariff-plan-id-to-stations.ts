// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * "Stations"."tariffPlanId" backs the Station model (packages/core/.../model/Station.ts) and is
 * read by every station SELECT (e.g. EvAppDataApi.listStations, powering /data/ev/stations and
 * /data/ev/home). Two admin write-paths (AdminDataApi.ts ~3745, ~7396) already add it lazily with
 * this exact statement right before they need it — this migration just makes sure every
 * environment has the column up front, instead of only after the first station update/create.
 * VARCHAR(255), nullable, no FK: matches the model exactly (DataType.STRING, allowNull: true).
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "tariffPlanId" VARCHAR(255);`,
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "Stations" DROP COLUMN IF EXISTS "tariffPlanId";`,
    );
  },
};
