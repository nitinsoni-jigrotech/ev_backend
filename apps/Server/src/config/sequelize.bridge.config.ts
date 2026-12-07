// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadBootstrapConfig } from '@citrineos/base';
import 'ts-node/register';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from root, apps/Server, or relative build paths
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../apps/Server/.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'apps/Server/.env') });

export default (async () => {
  try {
    const bootstrapConfig = loadBootstrapConfig();

    const host = process.env.DB_HOST || process.env.BOOTSTRAP_CITRINEOS_DATABASE_HOST || bootstrapConfig.database.host;
    const port = process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : (process.env.BOOTSTRAP_CITRINEOS_DATABASE_PORT ? parseInt(process.env.BOOTSTRAP_CITRINEOS_DATABASE_PORT, 10) : bootstrapConfig.database.port);
    const database = process.env.DB_NAME || process.env.DB_DATABASE || process.env.BOOTSTRAP_CITRINEOS_DATABASE_DATABASE || bootstrapConfig.database.database;
    const username = process.env.DB_USER || process.env.DB_USERNAME || process.env.BOOTSTRAP_CITRINEOS_DATABASE_USERNAME || bootstrapConfig.database.username;
    const password = process.env.DB_PASS || process.env.DB_PASSWORD || process.env.BOOTSTRAP_CITRINEOS_DATABASE_PASSWORD || bootstrapConfig.database.password;
    const dialect = process.env.DB_DIALECT || process.env.BOOTSTRAP_CITRINEOS_DATABASE_DIALECT || bootstrapConfig.database.dialect;
    const ssl = bootstrapConfig.database.ssl;

    console.log('[sequelize.bridge.config.ts] Loaded config for DB:', {
      host,
      port,
      database,
      dialect,
      username,
      ssl,
    });

    return {
      username,
      password,
      database,
      host,
      port,
      dialect,
      ...(ssl && { dialectOptions: { ssl } }),
      logging: true,
    };
  } catch (error) {
    console.error('[sequelize.bridge.config.ts] Failed to load bootstrap configuration:', error);
    throw error;
  }
})();
