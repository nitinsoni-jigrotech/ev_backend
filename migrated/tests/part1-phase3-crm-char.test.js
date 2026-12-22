import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import http from 'node:http';
import { createCrmRouter } from '../src/crm/routes/crm.routes.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';

nodeTest('Phase 3.2 CRM characterization: CRM router envelope mode, onboarding, admins, and charger request delegation', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'crm-char-secret-32chars-minimum-ok';
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });
  const svc = container.portalCrmSupportService;

  svc.models.User.findAll = async () => [{ id: 'ADM-1', name: 'Admin 1', email: 'adm@example.com', role: 'ADMIN' }];
  svc.models.CrmOnboardingRequest.findAll = async () => [{ id: 'CRM-1', status: 'pending', ownerName: 'Owner 1' }];
  svc.models.CrmOnboardingRequest.findAndCountAll = async () => ({ count: 1, rows: [{ id: 'CRM-1', status: 'pending', ownerName: 'Owner 1' }] });
  svc.models.CrmOnboardingRequest.findByPk = async (id) => (id === 'CRM-1' ? { id: 'CRM-1', status: 'pending' } : null);
  svc.models.StationOwnerChargerRequest.findAll = async () => [];
  svc.models.ApprovalRequest.findAll = async () => [];

  const app = express();
  app.use(express.json());
  app.use(createCrmRouter(container));
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({
      success: false,
      statusCode: err.statusCode || 500,
      message: err.message,
      error: res.locals.errorEnvelopeMode || 'error',
    });
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const adminsRes = await fetch(`${baseUrl}/data/crm/admins`);
    assert.equal(adminsRes.status, 200);
    const adminsBody = await adminsRes.json();
    assert.ok(Array.isArray(adminsBody) || Array.isArray(adminsBody?.admins));

    const reqsRes = await fetch(`${baseUrl}/data/crm/onboarding/requests`);
    assert.equal(reqsRes.status, 200);

    const chgReqsRes = await fetch(`${baseUrl}/data/crm/chargers/requests`);
    assert.equal(chgReqsRes.status, 200);

    const missingRes = await fetch(`${baseUrl}/data/crm/onboarding/DOES_NOT_EXIST`);
    assert.equal(missingRes.status, 404);
    const missingBody = await missingRes.json();
    assert.equal(missingBody.error, 'admin');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
