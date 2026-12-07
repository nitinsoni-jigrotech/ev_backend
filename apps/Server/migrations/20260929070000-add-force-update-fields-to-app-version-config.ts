// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * Adds the per-platform fields the mobile team's CheckAppVersion contract needs (29 Sep 2026
 * spec): build number, distinct force/soft update messages, and a maintenance-mode toggle, for
 * each of android and ios. Backs "AppVersionConfig" (packages/core/.../model/AppVersionConfig.ts)
 * and GET /api/Common/CheckAppVersion. Purely additive to the table created in
 * 20260928120000-create-app-version-config.ts.
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "AppVersionConfigs"
        ADD COLUMN IF NOT EXISTS "androidLatestBuild" INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "androidForceMessage" TEXT,
        ADD COLUMN IF NOT EXISTS "androidSoftMessage" TEXT,
        ADD COLUMN IF NOT EXISTS "androidMaintenanceMode" BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS "iosLatestBuild" INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "iosForceMessage" TEXT,
        ADD COLUMN IF NOT EXISTS "iosSoftMessage" TEXT,
        ADD COLUMN IF NOT EXISTS "iosMaintenanceMode" BOOLEAN NOT NULL DEFAULT FALSE;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "AppVersionConfigs"
        DROP COLUMN IF EXISTS "androidLatestBuild",
        DROP COLUMN IF EXISTS "androidForceMessage",
        DROP COLUMN IF EXISTS "androidSoftMessage",
        DROP COLUMN IF EXISTS "androidMaintenanceMode",
        DROP COLUMN IF EXISTS "iosLatestBuild",
        DROP COLUMN IF EXISTS "iosForceMessage",
        DROP COLUMN IF EXISTS "iosSoftMessage",
        DROP COLUMN IF EXISTS "iosMaintenanceMode";
    `);
  },
};
