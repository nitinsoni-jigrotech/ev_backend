import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installExternalStubs } from './_externalStubs.mjs';

installExternalStubs();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = fs.realpathSync.native(path.resolve(__dirname, '../../..'));

// Ensure fileAccess points to an isolated temp directory so apps/Server/config.json is never modified
const cfgDir = process.env.PARITY_CONFIG_DIR || path.join(repoRoot, 'migrated/tests/parity/.tmp-old-cfg');
fs.mkdirSync(cfgDir, { recursive: true });

process.env.APP_NAME = 'all';
process.env.APP_ENV = 'local';
process.env.CONFIG_CITRINEOS_WIPE_FILE_ON_START = 'true';

const { loadBootstrapConfig, defineConfig, ConfigStoreFactory } = await import(
  pathToFileURL(path.join(repoRoot, 'packages/base/dist/index.js')).href
);
const { LocalStorage } = await import(
  pathToFileURL(path.join(repoRoot, 'packages/core/dist/index.js')).href
);
const { createLocalConfig } = await import(
  pathToFileURL(path.join(repoRoot, 'apps/Server/dist/config/envs/local.js')).href
);
const { CitrineOSServer } = await import(
  pathToFileURL(path.join(repoRoot, 'apps/Server/dist/citrineOSServer.js')).href
);

const httpPort = Number(process.env.PARITY_OLD_HTTP_PORT || 18080);
const wsPort0 = Number(process.env.PARITY_OLD_WS_PORT_0 || 18081);
const wsPort1 = Number(process.env.PARITY_OLD_WS_PORT_1 || 18082);

const bootstrapConfig = loadBootstrapConfig();
bootstrapConfig.database.host = process.env.DB_HOST || '127.0.0.1';
bootstrapConfig.database.port = Number(process.env.DB_PORT || 5432);
bootstrapConfig.database.database = process.env.DB_NAME || 'jakhar_parity_old';
bootstrapConfig.database.username = process.env.DB_USER || 'citrine';
bootstrapConfig.database.password = process.env.DB_PASS || 'citrine';
bootstrapConfig.database.sync = false;
bootstrapConfig.database.alter = false;
bootstrapConfig.database.force = false;
if (!bootstrapConfig.database?.ssl?.require) {
  delete bootstrapConfig.database.ssl;
}
bootstrapConfig.fileAccess = {
  type: 'local',
  local: { defaultFilePath: cfgDir },
};

const rawSys = createLocalConfig();
rawSys.centralSystem = { host: '127.0.0.1', port: httpPort };
rawSys.util.messageBroker.amqp = {
  url: process.env.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672',
  exchange: process.env.AMQP_EXCHANGE || 'parity_old',
};
rawSys.util.networkConnection.websocketServers[0].host = '127.0.0.1';
rawSys.util.networkConnection.websocketServers[0].port = wsPort0;
rawSys.util.networkConnection.websocketServers[1].host = '127.0.0.1';
rawSys.util.networkConnection.websocketServers[1].port = wsPort1;
const systemConfig = defineConfig(rawSys);

ConfigStoreFactory.setConfigStore(new LocalStorage(cfgDir, 'config.json'));

const server = new CitrineOSServer('all', bootstrapConfig, systemConfig);
await server.run();
console.log(`PARITY_OLD_READY http=${httpPort} ws0=${wsPort0} ws1=${wsPort1}`);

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
