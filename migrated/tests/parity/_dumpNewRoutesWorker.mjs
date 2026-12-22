import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installExternalStubs } from './_externalStubs.mjs';

installExternalStubs();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

const cfgDir = process.env.PARITY_CONFIG_DIR || path.join(repoRoot, 'migrated/tests/parity/.tmp-inv-new-cfg');
fs.mkdirSync(cfgDir, { recursive: true });

process.env.APP_NAME = 'all';
process.env.APP_ENV = 'local';
process.env.CONFIG_CITRINEOS_WIPE_FILE_ON_START = 'true';

const { createDefaultConfig, defineConfig, loadBootstrapConfig } = await import(
  pathToFileURL(path.join(repoRoot, 'migrated/src/common/config/index.js')).href
);
const { CitrineExpressServer } = await import(
  pathToFileURL(path.join(repoRoot, 'migrated/src/server.js')).href
);

const httpPort = Number(process.env.PARITY_NEW_HTTP_PORT || 28090);
const wsPort0 = Number(process.env.PARITY_NEW_WS_PORT_0 || 28091);
const wsPort1 = Number(process.env.PARITY_NEW_WS_PORT_1 || 28092);

const bootstrapConfig = loadBootstrapConfig(process.env);
bootstrapConfig.database.host = process.env.DB_HOST || '127.0.0.1';
bootstrapConfig.database.port = Number(process.env.DB_PORT || 5432);
bootstrapConfig.database.database = process.env.DB_NAME || 'jakhar_inv_new';
bootstrapConfig.database.username = process.env.DB_USER || 'citrine';
bootstrapConfig.database.password = process.env.DB_PASS || 'citrine';
bootstrapConfig.database.sync = false;
bootstrapConfig.database.alter = false;
bootstrapConfig.database.force = false;
bootstrapConfig.fileAccess = {
  type: 'local',
  local: { defaultFilePath: cfgDir },
};

const workerEnv = {
  ...process.env,
  HOST: '127.0.0.1',
  PORT: String(httpPort),
  WS_PORT_0: String(wsPort0),
  WS_PORT_1: String(wsPort1),
  AMQP_URL: process.env.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672',
  AMQP_EXCHANGE: process.env.AMQP_EXCHANGE || 'inv_new',
};
const rawSys = createDefaultConfig(workerEnv);
if (Array.isArray(rawSys.util?.networkConnection?.websocketServers)) {
  rawSys.util.networkConnection.websocketServers.forEach((wsSrv, idx) => {
    wsSrv.host = '127.0.0.1';
    wsSrv.port = wsPort0 + idx;
  });
}
const systemConfig = defineConfig(rawSys, workerEnv);

const server = new CitrineExpressServer({
  bootstrapConfig,
  systemConfig,
  startCrons: false,
  exitOnSignal: false,
});
await server.start();

/**
 * Decode Express 4 layer.regexp + keys into a concrete mount prefix.
 */
function decodeMountPrefix(layer) {
  if (!layer.regexp || layer.regexp.fast_slash) return '';
  let src = layer.regexp.source;
  // Strip leading ^ and trailing /?(?=\/|$) or (?=\/|$)
  src = src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\(\?=\\\/\|\$\)$/, '');

  const keys = Array.isArray(layer.keys) ? layer.keys : [];
  let keyIdx = 0;
  // Replace parameter capture groups `(?:\/([^\/]+?))` or `([^\/]+?)`
  src = src.replace(/\(\?:\\\/\(\[\^\\\/]\+\?\)\)/g, () => {
    const k = keys[keyIdx++];
    return `/:${k?.name || 'param'}`;
  });
  src = src.replace(/\(\[\^\\\/]\+\?\)/g, () => {
    const k = keys[keyIdx++];
    return `:${k?.name || 'param'}`;
  });
  // Unescape slashes and clean trailing slash
  src = src.replace(/\\\//g, '/').replace(/\/+$/, '');
  if (!src || src === '/') return '';
  return src.startsWith('/') ? src : `/${src}`;
}

function joinExpressPaths(prefix, routePath) {
  const cleanPrefix = prefix === '/' ? '' : prefix.replace(/\/+$/, '');
  const cleanRoute = routePath === '/' ? '/' : routePath.startsWith('/') ? routePath : `/${routePath}`;
  if (!cleanPrefix) return cleanRoute;
  if (cleanRoute === '/') return cleanPrefix || '/';
  return `${cleanPrefix}${cleanRoute}`;
}

const collected = [];
const middlewares = [];

function walkStack(stack, prefix = '') {
  if (!Array.isArray(stack)) return;
  for (const layer of stack) {
    if (layer.route) {
      const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methodEntries = Object.entries(layer.route.methods || {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([m]) => m.toUpperCase());
      for (const rp of routePaths) {
        const fullPath = joinExpressPaths(prefix, String(rp));
        collected.push({
          path: fullPath,
          methods: methodEntries,
          prefix: prefix || '/',
        });
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      const mount = decodeMountPrefix(layer);
      const nextPrefix = mount ? joinExpressPaths(prefix, mount) : prefix;
      walkStack(layer.handle.stack, nextPrefix);
    } else {
      const mount = decodeMountPrefix(layer);
      if (layer.name === 'serveStatic' && mount === '/uploads') {
        collected.push({
          path: '/uploads/*',
          methods: ['GET'],
          prefix: '/uploads',
        });
      }
      if (mount || layer.name === 'serveStatic') {
        middlewares.push({
          name: layer.name || 'anonymous',
          mountPath: mount ? joinExpressPaths(prefix, mount) : prefix || '/',
          regexp: layer.regexp ? layer.regexp.source : null,
        });
      }
    }
  }
}

walkStack(server.app?._router?.stack || []);

let liveDocsJson = null;
try {
  const res = await fetch(`http://127.0.0.1:${httpPort}/docs/json`);
  if (res.ok) {
    liveDocsJson = await res.json();
  }
} catch {
  // ignore
}

const outFile = process.env.INVENTORY_OUT_FILE;
if (outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        collected,
        middlewares,
        liveDocsPathsCount: liveDocsJson?.paths ? Object.keys(liveDocsJson.paths).length : 0,
      },
      null,
      2,
    ),
    'utf8',
  );
}

console.log(`INVENTORY_NEW_DONE routes=${collected.length}`);

try {
  await server.shutdown();
} catch {
  // ignore
}
process.exit(0);
