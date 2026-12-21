#!/usr/bin/env node
/**
 * Generate migrated/src/config/swagger-spec.json from the full Express route
 * inventory (migrated/tests/route-inventory-new.json), enriching operations with
 * the live Fastify /docs/json schemas, tags, parameters, and requestBodies
 * captured in route-inventory-old-docs.json (or the existing swagger-spec.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');

const newInvPath = path.join(migratedRoot, 'tests/route-inventory-new.json');
const oldDocsPath = path.join(migratedRoot, 'tests/route-inventory-old-docs.json');
const outSpecPath = path.join(migratedRoot, 'src/common/docs/swagger-spec.json');

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace'];

function normalizeMatchKey(method, routePath) {
  const norm = String(routePath || '/')
    .replace(/:([A-Za-z0-9_]+)/g, '{param}')
    .replace(/\{[^}]+\}/g, '{param}')
    .replace(/\*+/g, '{param}')
    .replace(/\/+/g, '/');
  return `${String(method).toUpperCase()} ${norm}`;
}

function toOpenApiPath(expressPath) {
  return String(expressPath || '/')
    .replace(/:([A-Za-z0-9_]+)/g, '{$1}')
    .replace(/\*/g, '{wildcard}');
}

function extractPathParams(openApiPath) {
  const params = [];
  const seen = new Set();
  for (const m of String(openApiPath).matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    const name = m[1];
    if (seen.has(name)) continue;
    seen.add(name);
    params.push({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' },
    });
  }
  return params;
}

function inferTag(routePath) {
  const p = String(routePath || '/');
  if (p.startsWith('/v1/')) return 'Auth V1';
  if (p.startsWith('/data/auth/') || p.startsWith('/auth/')) return 'Portal Auth';
  if (p.startsWith('/data/ev/')) return 'EV App';
  if (p.startsWith('/data/admin/crm') || p.startsWith('/api/crm') || p.startsWith('/data/crm')) return 'CRM';
  if (p.startsWith('/data/admin/')) return 'Admin';
  if (p.startsWith('/data/superadmin/')) return 'SuperAdmin';
  if (p.startsWith('/api/station-owner/') || p.startsWith('/data/station-owner/')) return 'Station Owner';
  if (p.startsWith('/api/technician/') || p.startsWith('/data/technician/')) return 'Technician';
  if (p.startsWith('/data/station-screen/')) return 'Station Screen';
  if (p.startsWith('/data/bookmarks/')) return 'Bookmarks';
  if (p.startsWith('/data/website/') || p.startsWith('/data/public/')) return 'Website & Public';
  if (p.startsWith('/data/payu/') || p.startsWith('/api/payu/') || p.includes('payment-')) return 'Payments';
  if (p.startsWith('/ocpp/')) return 'OCPP Commands';
  if (p.startsWith('/data/')) {
    const seg = p.split('/').filter(Boolean)[1] || 'Data';
    return seg.charAt(0).toUpperCase() + seg.slice(1);
  }
  if (p.startsWith('/health') || p === '/status' || p === '/metrics') return 'System & Health';
  if (p.startsWith('/uploads')) return 'Media & Uploads';
  return 'General';
}

function isPublicRoute(routePath) {
  return (
    routePath === '/health' ||
    routePath.startsWith('/health/') ||
    routePath === '/status' ||
    routePath === '/payment-success' ||
    routePath === '/payment-failed' ||
    routePath.startsWith('/data/auth/login') ||
    routePath.startsWith('/data/auth/send-otp') ||
    routePath.startsWith('/data/auth/verify-otp') ||
    routePath.startsWith('/data/ev/auth/') ||
    routePath.startsWith('/data/admin/auth/') ||
    routePath.startsWith('/v1/auth/') ||
    routePath.startsWith('/data/public/') ||
    routePath.startsWith('/data/website/')
  );
}

export function generateFullSwaggerSpec() {
  const newInv = JSON.parse(fs.readFileSync(newInvPath, 'utf8'));
  const refPath = fs.existsSync(oldDocsPath) ? oldDocsPath : outSpecPath;
  const refSpec = JSON.parse(fs.readFileSync(refPath, 'utf8'));

  // Build lookup of existing operations from Fastify /docs/json (or current swagger-spec)
  const refOpByExact = new Map();
  const refOpByNorm = new Map();
  const refPathByNorm = new Map();

  for (const [refRoutePath, pathObj] of Object.entries(refSpec.paths || {})) {
    if (!pathObj || typeof pathObj !== 'object') continue;
    for (const method of HTTP_METHODS) {
      if (!pathObj[method]) continue;
      const keyExact = `${method.toUpperCase()} ${refRoutePath}`;
      const keyNorm = normalizeMatchKey(method, refRoutePath);
      refOpByExact.set(keyExact, { openApiPath: refRoutePath, op: pathObj[method] });
      if (!refOpByNorm.has(keyNorm)) {
        refOpByNorm.set(keyNorm, { openApiPath: refRoutePath, op: pathObj[method] });
      }
      if (!refPathByNorm.has(keyNorm)) {
        refPathByNorm.set(keyNorm, refRoutePath);
      }
    }
  }

  const paths = {};
  let reusedFromRef = 0;
  let synthesized = 0;

  const sortedRoutes = [...newInv.routes].sort((a, b) => {
    const cmp = a.path.localeCompare(b.path);
    return cmp !== 0 ? cmp : a.method.localeCompare(b.method);
  });

  for (const route of sortedRoutes) {
    const methodLower = String(route.method).toLowerCase();
    if (!HTTP_METHODS.includes(methodLower)) continue;

    const convertedPath = toOpenApiPath(route.path);
    const exactMatch = refOpByExact.get(`${route.method.toUpperCase()} ${convertedPath}`);
    const normMatch = refOpByNorm.get(normalizeMatchKey(route.method, route.path));
    const matched = exactMatch || normMatch;

    // Preserve exact OpenAPI path string from Fastify /docs/json if path parameters match structurally,
    // while keeping Express route uniqueness via convertedPath when aliases exist.
    const outPath = exactMatch
      ? exactMatch.openApiPath
      : normMatch && normalizeMatchKey('GET', convertedPath) === normalizeMatchKey('GET', normMatch.openApiPath) &&
          !paths[normMatch.openApiPath]?.[methodLower]
        ? normMatch.openApiPath
        : convertedPath;

    if (!paths[outPath]) paths[outPath] = {};

    if (matched) {
      paths[outPath][methodLower] = structuredClone(matched.op);
      reusedFromRef += 1;
    } else {
      const pathParams = extractPathParams(outPath);
      const op = {
        tags: [inferTag(route.path)],
        summary: `${route.method.toUpperCase()} ${outPath}`,
        ...(pathParams.length > 0 ? { parameters: pathParams } : {}),
        ...( ['post', 'put', 'patch'].includes(methodLower)
          ? {
              requestBody: {
                required: false,
                content: {
                  'application/json': {
                    schema: { type: 'object', additionalProperties: true },
                  },
                },
              },
            }
          : {}),
        responses: {
          '200': {
            description: route.isWebsocket ? 'WebSocket endpoint / Default Response' : 'Default Response',
          },
        },
        ...(isPublicRoute(route.path) ? {} : { security: [{ authorization: [] }] }),
      };
      paths[outPath][methodLower] = op;
      synthesized += 1;
    }
  }

  const fullSpec = {
    openapi: refSpec.openapi || '3.0.3',
    info: refSpec.info || {
      title: 'CitrineOS Central System API',
      description: 'Central System API for OCPP 2.0.1 messaging.',
      version: '2.0.0-alpha2',
    },
    components: refSpec.components || {
      securitySchemes: {
        authorization: { type: 'http', scheme: 'bearer' },
      },
      schemas: {},
    },
    paths,
    security: refSpec.security || [{ authorization: [] }],
  };

  fs.writeFileSync(outSpecPath, JSON.stringify(fullSpec, null, 2), 'utf8');

  let opCount = 0;
  for (const pathObj of Object.values(paths)) {
    for (const m of HTTP_METHODS) {
      if (pathObj[m]) opCount += 1;
    }
  }

  return {
    outSpecPath,
    pathCount: Object.keys(paths).length,
    operationCount: opCount,
    inventoryCount: newInv.routes.length,
    reusedFromRef,
    synthesized,
    schemaCount: Object.keys(fullSpec.components?.schemas || {}).length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const stats = generateFullSwaggerSpec();
  console.log('[generate-swagger]', JSON.stringify(stats));
}
