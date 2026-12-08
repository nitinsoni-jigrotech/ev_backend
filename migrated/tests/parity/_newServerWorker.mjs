import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installExternalStubs } from './_externalStubs.mjs';

installExternalStubs();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

const cfgDir = process.env.PARITY_CONFIG_DIR || path.join(repoRoot, 'migrated/tests/parity/.tmp-new-cfg');
fs.mkdirSync(cfgDir, { recursive: true });

process.env.APP_NAME = 'all';
process.env.APP_ENV = 'local';
process.env.CONFIG_CITRINEOS_WIPE_FILE_ON_START = 'true';

const { createDefaultConfig, defineConfig, loadBootstrapConfig } = await import(
  pathToFileURL(path.join(repoRoot, 'migrated/src/config/index.js')).href
);
const { CitrineExpressServer } = await import(
  pathToFileURL(path.join(repoRoot, 'migrated/src/server.js')).href
);

const httpPort = Number(process.env.PARITY_NEW_HTTP_PORT || 28080);
const wsPort0 = Number(process.env.PARITY_NEW_WS_PORT_0 || 28081);
const wsPort1 = Number(process.env.PARITY_NEW_WS_PORT_1 || 28082);

const bootstrapConfig = loadBootstrapConfig(process.env);
bootstrapConfig.database.host = process.env.DB_HOST || '127.0.0.1';
bootstrapConfig.database.port = Number(process.env.DB_PORT || 5432);
bootstrapConfig.database.database = process.env.DB_NAME || 'jakhar_parity_new';
bootstrapConfig.database.username = process.env.DB_USER || 'citrine';
bootstrapConfig.database.password = process.env.DB_PASS || 'citrine';
bootstrapConfig.database.sync = false;
bootstrapConfig.database.alter = false;
bootstrapConfig.database.force = false;
bootstrapConfig.fileAccess = {
  type: 'local',
  local: { defaultFilePath: cfgDir },
};

const rawSys = createDefaultConfig({
  ...process.env,
  HOST: '127.0.0.1',
  PORT: String(httpPort),
  WS_PORT_0: String(wsPort0),
  WS_PORT_1: String(wsPort1),
  AMQP_URL: process.env.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672',
  AMQP_EXCHANGE: process.env.AMQP_EXCHANGE || 'parity_new',
});
rawSys.util.networkConnection.websocketServers[0].host = '127.0.0.1';
rawSys.util.networkConnection.websocketServers[1].host = '127.0.0.1';
const systemConfig = defineConfig(rawSys, process.env);

const server = new CitrineExpressServer({
  bootstrapConfig,
  systemConfig,
  startCrons: false,
  exitOnSignal: false,
});
await server.start();
console.log(`PARITY_NEW_READY http=${httpPort} ws0=${wsPort0} ws1=${wsPort1}`);

const doStop = async () => {
  try {
    await server.shutdown();
  } catch {
    // ignore
  }
  process.exit(0);
};

process.on('SIGINT', doStop);
process.on('SIGTERM', doStop);
process.stdin.on('data', (chunk) => {
  if (String(chunk).trim() === 'STOP') doStop();
});
