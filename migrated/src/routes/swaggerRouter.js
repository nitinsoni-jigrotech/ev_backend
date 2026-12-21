import fs from 'node:fs';
import path from 'node:path';
import { getBrandConfig } from '../config/brandConfig.js';
import { fileURLToPath } from 'node:url';
import express from 'express';
import swaggerUi from 'swagger-ui-express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SPEC_PATH = path.resolve(__dirname, '../config/swagger-spec.json');

let cachedBaseSpec = null;

export function loadBaseSwaggerSpec() {
  if (!cachedBaseSpec) {
    const raw = fs.readFileSync(DEFAULT_SPEC_PATH, 'utf8');
    cachedBaseSpec = JSON.parse(raw);
  }
  return structuredClone(cachedBaseSpec);
}

export function normalizeSwaggerPath(rawPath = '/docs') {
  const cleaned = String(rawPath || '/docs').trim().replace(/\/+$/, '');
  if (!cleaned) return '/docs';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function countOpenApiOperations(spec) {
  const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']);
  let count = 0;
  for (const pathObj of Object.values(spec?.paths || {})) {
    if (!pathObj || typeof pathObj !== 'object') continue;
    for (const method of Object.keys(pathObj)) {
      if (httpMethods.has(method.toLowerCase())) count += 1;
    }
  }
  return count;
}

export function buildOpenApiSpec({ swaggerConfig = {}, specOverride = null } = {}) {
  const spec = specOverride ? structuredClone(specOverride) : loadBaseSwaggerSpec();
  const exposeData = swaggerConfig?.exposeData !== false;
  const exposeMessage = swaggerConfig?.exposeMessage !== false;

  if (!exposeData || !exposeMessage) {
    const filteredPaths = {};
    for (const [routePath, methods] of Object.entries(spec.paths || {})) {
      if (!exposeData && routePath.startsWith('/data/')) continue;
      if (!exposeMessage && routePath.startsWith('/ocpp/')) continue;
      filteredPaths[routePath] = methods;
    }
    spec.paths = filteredPaths;
  }

  return spec;
}

export function isSwaggerEnabled(swaggerConfig, env = process.env) {
  if (env.SWAGGER_ENABLED === 'false') return false;
  if (swaggerConfig === false || swaggerConfig === null || swaggerConfig === undefined) return false;
  if (typeof swaggerConfig === 'object' && swaggerConfig.enabled === false) return false;
  return true;
}

export function createSwaggerRouter({ swaggerConfig, specOverride = null, logger = console } = {}) {
  if (!isSwaggerEnabled(swaggerConfig)) {
    return null;
  }

  const basePath = normalizeSwaggerPath(swaggerConfig?.path || '/docs');
  const staticBase = `${basePath}/static`;
  const spec = buildOpenApiSpec({ swaggerConfig, specOverride });

  const uiOptions = {
    explorer: false,
    swaggerUrl: `${basePath}/json`,
    customSiteTitle: spec.info?.title || getBrandConfig().appName,
    customCss:
      '.swagger-ui .topbar { background-color: #fafafa; } .swagger-ui .topbar .download-url-wrapper { display: none; }',
    swaggerOptions: {
      url: `${basePath}/json`,
      filter: true,
      persistAuthorization: true,
    },
  };

  let rawHtml = swaggerUi.generateHTML(null, uiOptions);
  rawHtml = rawHtml
    .replace(/(href|src)="\.\/([^"]+)"/g, `$1="${staticBase}/$2"`)
    .replace(/(href|src)='\.\/([^']+)'/g, `$1='${staticBase}/$2'`);

  const router = express.Router();

  router.get(`${basePath}/json`, (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).send(JSON.stringify(spec));
  });

  if (swaggerConfig?.logoPath) {
    router.get(`${staticBase}/logo.png`, (_req, res, next) => {
      try {
        if (fs.existsSync(swaggerConfig.logoPath)) {
          res.type('image/png');
          return res.sendFile(path.resolve(swaggerConfig.logoPath));
        }
      } catch (err) {
        logger.debug?.('Swagger logo read skipped:', err?.message);
      }
      return next();
    });
  }

  const sendDocsHtml = (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(rawHtml);
  };

  router.get(basePath, sendDocsHtml);
  router.get(`${basePath}/`, sendDocsHtml);
  router.get(`${basePath}/index.html`, sendDocsHtml);
  router.get(`${staticBase}/index.html`, sendDocsHtml);

  const assetHandlers = swaggerUi.serveFiles(null, uiOptions);
  router.use(staticBase, ...assetHandlers);
  router.use(basePath, ...assetHandlers);

  return router;
}
