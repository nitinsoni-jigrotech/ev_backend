import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createExpressApp } from '../src/app.js';
import { createDefaultConfig } from '../src/config/index.js';
import { setDbPool } from '../src/db/index.js';
import { countOpenApiOperations } from '../src/routes/swaggerRouter.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migratedRoot = path.resolve(__dirname, '..');
const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('Swagger /docs UI & OpenAPI Spec', () => {
  const origJwt = process.env.JWT_SECRET;
  const origSwaggerEnabled = process.env.SWAGGER_ENABLED;

  afterEach(() => {
    setDbPool(null);
    if (origJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = origJwt;
    if (origSwaggerEnabled === undefined) delete process.env.SWAGGER_ENABLED;
    else process.env.SWAGGER_ENABLED = origSwaggerEnabled;
  });

  it('serves /docs and /docs/ as 200 HTML with working static assets and /docs/json matching 176 operations', async () => {
    process.env.JWT_SECRET = 'swagger-test-secret';
    setDbPool({ query: async () => ({ rows: [] }), end: async () => {} });

    const { app } = createExpressApp({
      logger: silentLogger,
      containerDeps: {
        logger: silentLogger,
        systemConfig: createDefaultConfig({ ...process.env, JWT_SECRET: 'swagger-test-secret' }),
      },
    });

    const docsRes = await requestApp(app, 'GET', '/docs');
    assert.equal(docsRes.status, 200);
    assert.match(String(docsRes.headers['content-type'] || ''), /text\/html/i);
    assert.match(docsRes.text, /CitrineOS Central System API/);
    assert.match(docsRes.text, /\/docs\/static\/swagger-ui-bundle\.js/);
    assert.match(docsRes.text, /\/docs\/static\/swagger-ui-init\.js/);

    const docsSlashRes = await requestApp(app, 'GET', '/docs/');
    assert.equal(docsSlashRes.status, 200);
    assert.match(String(docsSlashRes.headers['content-type'] || ''), /text\/html/i);

    const cssRes = await requestApp(app, 'GET', '/docs/static/swagger-ui.css');
    assert.equal(cssRes.status, 200);
    assert.match(String(cssRes.headers['content-type'] || ''), /text\/css/i);

    const bundleRes = await requestApp(app, 'GET', '/docs/static/swagger-ui-bundle.js');
    assert.equal(bundleRes.status, 200);
    assert.match(String(bundleRes.headers['content-type'] || ''), /javascript/i);

    const initJsRes = await requestApp(app, 'GET', '/docs/static/swagger-ui-init.js');
    assert.equal(initJsRes.status, 200);
    assert.match(initJsRes.text, /\/docs\/json/);

    const jsonRes = await requestApp(app, 'GET', '/docs/json');
    assert.equal(jsonRes.status, 200);
    assert.match(String(jsonRes.headers['content-type'] || ''), /application\/json/i);
    assert.equal(jsonRes.json?.openapi, '3.0.3');
    assert.equal(jsonRes.json?.info?.title, 'CitrineOS Central System API');
    assert.deepEqual(jsonRes.json?.components?.securitySchemes?.authorization, {
      type: 'http',
      scheme: 'bearer',
    });

    const specOps = countOpenApiOperations(jsonRes.json);
    assert.equal(specOps, 176);

    const repoSwaggerPath = path.resolve(migratedRoot, '../swagger_output.json');
    if (fs.existsSync(repoSwaggerPath)) {
      const refSpec = JSON.parse(fs.readFileSync(repoSwaggerPath, 'utf8'));
      assert.equal(countOpenApiOperations(refSpec), 176);
      assert.deepEqual(Object.keys(jsonRes.json.paths).sort(), Object.keys(refSpec.paths).sort());
      assert.deepEqual(
        Object.keys(jsonRes.json.components.schemas).sort(),
        Object.keys(refSpec.components.schemas).sort(),
      );
    }
  });

  it('respects util.swagger disable/enable, custom path, and exposeData/exposeMessage options', async () => {
    process.env.JWT_SECRET = 'swagger-test-secret';
    setDbPool({ query: async () => ({ rows: [] }), end: async () => {} });

    const disabledCfg = createDefaultConfig({ ...process.env, JWT_SECRET: 'swagger-test-secret' });
    disabledCfg.util.swagger = undefined;
    const { app: disabledApp } = createExpressApp({
      logger: silentLogger,
      containerDeps: { logger: silentLogger, systemConfig: disabledCfg },
    });
    const disabledDocs = await requestApp(disabledApp, 'GET', '/docs');
    assert.equal(disabledDocs.status, 404);
    const disabledJson = await requestApp(disabledApp, 'GET', '/docs/json');
    assert.equal(disabledJson.status, 404);

    const customCfg = createDefaultConfig({ ...process.env, JWT_SECRET: 'swagger-test-secret' });
    customCfg.util.swagger = {
      path: '/api-docs',
      logoPath: '',
      exposeData: false,
      exposeMessage: true,
    };
    const { app: customApp } = createExpressApp({
      logger: silentLogger,
      containerDeps: { logger: silentLogger, systemConfig: customCfg },
    });
    const customHtml = await requestApp(customApp, 'GET', '/api-docs');
    assert.equal(customHtml.status, 200);
    const customJson = await requestApp(customApp, 'GET', '/api-docs/json');
    assert.equal(customJson.status, 200);
    assert.ok(Object.keys(customJson.json.paths).every((p) => !p.startsWith('/data/')));
    assert.ok(Object.keys(customJson.json.paths).some((p) => p.startsWith('/ocpp/')));
  });
});
