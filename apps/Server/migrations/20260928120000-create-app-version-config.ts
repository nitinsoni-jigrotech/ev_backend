// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * Backs the app version / force-update check (packages/core/.../model/AppVersionConfig.ts).
 * Single-row table (id 'default'), read publicly by GET /api/Common/CheckAppVersion, written by
 * super admin via GET/PUT /data/admin/app-version. Those admin routes previously aliased the
 * "Users" model ("const AppVersionConfig: any = (User as any);" in AdminDataApi.ts) to a
 * 'default'-id row, which has neither these columns nor a table row, so the feature never
 * actually persisted anything; this migration + the real model replace that.
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS "AppVersionConfigs" (
        "id" VARCHAR(255) PRIMARY KEY,
        "androidMinVersion" VARCHAR(255) NOT NULL DEFAULT '1.0.0',
        "androidLatestVersion" VARCHAR(255) NOT NULL DEFAULT '1.0.0',
        "iosMinVersion" VARCHAR(255) NOT NULL DEFAULT '1.0.0',
        "iosLatestVersion" VARCHAR(255) NOT NULL DEFAULT '1.0.0',
        "isForceUpdate" BOOLEAN NOT NULL DEFAULT FALSE,
        "playStoreUrl" VARCHAR(255),
        "appStoreUrl" VARCHAR(255),
        "updateMessage" VARCHAR(255) NOT NULL DEFAULT 'Please update your app to the latest version to continue.',
        "releaseNotes" TEXT,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    // Seed the one row the app reads, so the public endpoint works before any admin edits it.
    await queryInterface.sequelize.query(`
      INSERT INTO "AppVersionConfigs"
        ("id","androidMinVersion","androidLatestVersion","iosMinVersion","iosLatestVersion",
         "isForceUpdate","playStoreUrl","appStoreUrl","updateMessage")
      VALUES
        ('default','1.0.3','1.0.3','1.0.3','1.0.3',
         FALSE,'https://play.google.com/store/apps/details?id=com.jigro.hrms','https://apps.apple.com/app/id6470000000',
         'Please update your app to the latest version to continue.')
      ON CONFLICT ("id") DO NOTHING;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`DROP TABLE IF EXISTS "AppVersionConfigs";`);
  },
};
