import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installExternalStubs } from './_externalStubs.mjs';

installExternalStubs();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = fs.realpathSync.native(path.resolve(__dirname, '../../..'));

const cfgDir = process.env.PARITY_CONFIG_DIR || path.join(repoRoot, 'migrated/tests/parity/.tmp-inv-old-cfg');
fs.mkdirSync(cfgDir, { recursive: true });

process.env.APP_NAME = 'all';
process.env.APP_ENV = 'local';
process.env.CONFIG_CITRINEOS_WIPE_FILE_ON_START = 'true';

const appServerRequire = createRequire(path.join(repoRoot, 'apps/Server/package.json'));
const fastify = appServerRequire('fastify');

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

const httpPort = Number(process.env.PARITY_OLD_HTTP_PORT || 18090);
const wsPort0 = Number(process.env.PARITY_OLD_WS_PORT_0 || 18091);
const wsPort1 = Number(process.env.PARITY_OLD_WS_PORT_1 || 18092);

const bootstrapConfig = loadBootstrapConfig();
bootstrapConfig.database.host = process.env.DB_HOST || '127.0.0.1';
bootstrapConfig.database.port = Number(process.env.DB_PORT || 5432);
bootstrapConfig.database.database = process.env.DB_NAME || 'jakhar_inv_old';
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
  exchange: process.env.AMQP_EXCHANGE || 'inv_old',
};
if (Array.isArray(rawSys.util?.networkConnection?.websocketServers)) {
  rawSys.util.networkConnection.websocketServers.forEach((wsSrv, idx) => {
    wsSrv.host = '127.0.0.1';
    wsSrv.port = wsPort0 + idx;
  });
}
rawSys.util.swagger = {
  ...(rawSys.util.swagger || {}),
  path: '/docs',
  exposeData: true,
  exposeMessage: true,
};
const systemConfig = defineConfig(rawSys);

ConfigStoreFactory.setConfigStore(new LocalStorage(cfgDir, 'config.json'));

const onRouteRecords = [];
const fastifyApp = fastify({ bodyLimit: 20 * 1024 * 1024 });

fastifyApp.addHook('onRoute', (routeOptions) => {
  const rawMethods = Array.isArray(routeOptions.method)
    ? routeOptions.method
    : [routeOptions.method];
  const methods = rawMethods.map((m) => String(m).toUpperCase());
  const tags = Array.isArray(routeOptions.schema?.tags) ? routeOptions.schema.tags : [];
  onRouteRecords.push({
    url: routeOptions.url,
    routePath: routeOptions.routePath,
    prefix: routeOptions.prefix || '',
    methods,
    exposeHeadRoute: routeOptions.exposeHeadRoute,
    tags,
    hasSwagger: Boolean(routeOptions.schema),
    hasPreHandler: Boolean(routeOptions.preHandler),
    isWebsocket: Boolean(routeOptions.ws || routeOptions.websocket),
  });
});

const server = new CitrineOSServer('all', bootstrapConfig, systemConfig, fastifyApp);
await server.run();
await fastifyApp.ready();
// Allow fire-and-forget initSwagger promise to settle if needed
await new Promise((r) => setTimeout(r, 800));

let liveDocsJson = null;
try {
  const res = await fetch(`http://127.0.0.1:${httpPort}/docs/json`);
  if (res.ok) {
    liveDocsJson = await res.json();
  }
} catch {
  // ignore
}

const printRoutesText = fastifyApp.printRoutes({ commonPrefix: false, includeHooks: false });

const outFile = process.env.INVENTORY_OUT_FILE;
if (outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        onRouteRecords,
        printRoutesText,
        liveDocsPathsCount: liveDocsJson?.paths ? Object.keys(liveDocsJson.paths).length : 0,
        liveDocsJson,
      },
      null,
      2,
    ),
    'utf8',
  );
}

console.log(`INVENTORY_OLD_DONE routes=${onRouteRecords.length}`);

try {
  await server.shutdown();
} catch {
  // ignore
}
process.exit(0);
