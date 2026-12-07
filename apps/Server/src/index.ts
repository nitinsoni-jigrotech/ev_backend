// SPDX-License-Identifier: Apache-2.0
// Reload trigger: 2026-10-12 13:51

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from the Server app directory first (highest priority)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
// Fallback: also try CWD and monorepo root
dotenv.config({ path: path.resolve(process.cwd(), 'apps/Server/.env') });
dotenv.config();

import { EventGroup, loadBootstrapConfig } from '@citrineos/base';
// CitrineOS Server Entry
import { CitrineOSServer } from './citrineOSServer.js';
import { getSystemConfig } from './config/index.js';

async function main() {
  const bootstrapConfig = loadBootstrapConfig();
  const config = await getSystemConfig(bootstrapConfig);
  const server = new CitrineOSServer(
    process.env.APP_NAME?.toLowerCase() as EventGroup,
    bootstrapConfig,
    config,
  );
  server.run().catch((error: any) => {
    console.error(error);
    process.exit(1);
  });
}

main().catch((error) => {
  console.error('Failed to initialize server:', error);
  process.exit(1);
});