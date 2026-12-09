import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createExpressApp } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migratedRoot = path.resolve(__dirname, '..');

function decodeMountPrefix(layer) {
  if (!layer.regexp || layer.regexp.fast_slash) return '';
  let src = layer.regexp.source;
  src = src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\(\?=\\\/\|\$\)$/, '');
  const keys = Array.isArray(layer.keys) ? layer.keys : [];
  let keyIdx = 0;
  src = src.replace(/\(\?:\\\/\(\[\^\\\/]\+\?\)\)/g, () => {
    const k = keys[keyIdx++];
    return `/:${k?.name || 'param'}`;
  });
  src = src.replace(/\(\[\^\\\/]\+\?\)/g, () => {
    const k = keys[keyIdx++];
    return `:${k?.name || 'param'}`;
  });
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

function normalizePath(rawPath) {
  let p = String(rawPath || '/').split('?')[0].replace(/\/+/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  p = p.replace(/\{([^}]+)\}/g, ':$1').replace(/:([A-Za-z0-9_]+)/g, ':param');
  return p || '/';
}

const HTTP_METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];

describe('Route Coverage Guard (vs Old Fastify Ground-Truth Inventory)', () => {
  it('registers every core HTTP and WebSocket route present in route-inventory-old.json', () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'route-coverage-test-secret-32chars';
    const invPath = path.join(migratedRoot, 'tests/route-inventory-old.json');
    assert.ok(fs.existsSync(invPath), 'route-inventory-old.json must exist');

    const oldInv = JSON.parse(fs.readFileSync(invPath, 'utf8'));
    assert.ok(Array.isArray(oldInv.routes) && oldInv.routes.length > 1000, 'Expected full route-inventory-old.json');

    const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
    const { app } = createExpressApp({ logger: silentLogger, disableAuth: true });

    const newSet = new Set();
    function walkStack(stack, prefix = '') {
      if (!Array.isArray(stack)) return;
      for (const layer of stack) {
        if (layer.route) {
          const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
          const methods = Object.entries(layer.route.methods || {})
            .filter(([, enabled]) => Boolean(enabled))
            .map(([m]) => m.toUpperCase());
          for (const rp of routePaths) {
            const norm = normalizePath(joinExpressPaths(prefix, String(rp)));
            for (const m of methods) {
              if (m === '_ALL' || m === 'ALL') {
                for (const hm of HTTP_METHODS) newSet.add(`${hm} ${norm}`);
              } else {
                newSet.add(`${m} ${norm}`);
              }
            }
          }
        } else if (layer.name === 'router' && layer.handle?.stack) {
          const mount = decodeMountPrefix(layer);
          walkStack(layer.handle.stack, mount ? joinExpressPaths(prefix, mount) : prefix);
        } else if (layer.name === 'serveStatic') {
          const mount = decodeMountPrefix(layer);
          if (mount === '/uploads') {
            newSet.add('GET /uploads/*');
          }
        }
      }
    }

    walkStack(app?._router?.stack || []);

    const missing = [];
    for (const r of oldInv.routes) {
      const key = `${r.method} ${r.normalizedPath}`;
      if (!newSet.has(key)) {
        missing.push(key);
      }
    }

    assert.deepEqual(missing, [], `Missing ${missing.length} old routes in Express: ${missing.join(', ')}`);
  });
});
