import express from 'express';
import { createUploadMiddleware } from '../../common/middleware/upload.js';
import { asyncHandler, createPortalUploadHandler } from '../../common/http/routeUtils.js';

export function createCrmRouter(container) {
  const router = express.Router();
  const { adminStationsChargersService, adminUsersService, portalCrmSupportService } = container;

  // Match AdminDataApi bindRoute error envelope ({ success: false, message, error, statusCode }) only on CRM prefixes
  router.use(['/data/crm', '/api/crm', '/data/crm-requests', '/api/crm-requests'], (_req, res, next) => {
    res.locals.errorEnvelopeMode = 'admin';
    next();
  });

  const upload = createUploadMiddleware();
  const maybeMultipart = (req, res, next) => {
    if (req.is('multipart/form-data')) {
      return upload.any()(req, res, next);
    }
    return next();
  };
  const uploadHandler = createPortalUploadHandler();

  // Register CRM upload endpoints before /:id param routes so "upload" is never treated as an ID
  for (const uploadPath of [
    '/data/crm/onboarding/upload',
    '/api/crm/onboarding/upload',
    '/data/crm/upload',
    '/api/crm/upload',
  ]) {
    router.post(uploadPath, maybeMultipart, uploadHandler);
  }

  // =========================================================================
  // 1. Static CRM Lookup & Listing Routes (registered BEFORE :id params)
  // =========================================================================
  for (const p of ['/data/crm/station-owners', '/data/crm/users/owners', '/data/crm/users/station-owners', '/api/crm/station-owners']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminUsersService.getSuperadminOwners(req))));
  }
  for (const p of ['/data/crm/admins', '/data/crm/users/admins', '/api/crm/admins']) {
    router.get(p, asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getCrmAdminsList())));
  }

  // CRM Onboarding lists & rejections
  for (const p of ['/data/crm/onboarding/rejections', '/data/crm/onboarding/rejected', '/api/crm/onboarding/rejections', '/data/crm/requests/rejections', '/api/crm/requests/rejections']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmRejectedRequests(req))));
  }
  for (const p of ['/data/crm/onboarding/requests', '/data/crm/onboarding', '/data/crm/requests', '/api/crm/onboarding/requests', '/api/crm/onboarding', '/api/crm/requests']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOnboardingRequests(req))));
  }

  // CRM Charger Request static routes
  for (const p of ['/data/crm/chargers/request', '/api/crm/chargers/request', '/data/admin/crm/chargers/request', '/data/crm/chargers/submit', '/api/crm/chargers/submit']) {
    router.post(p, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerRequest(req))));
  }
  router.post('/data/crm/stations/:stationId/chargers/request', maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerRequest(req))));
  router.post('/data/crm/stations/:stationId/chargers', maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerRequest(req))));

  for (const p of ['/data/crm/chargers/requests', '/api/crm/chargers/requests', '/data/crm/charger-requests', '/api/crm/charger-requests']) {
    router.get(`${p}/:id/feedback`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerRequestFeedback(req))));
    router.get(`${p}/:id/rejection-reason`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerRequestFeedback(req))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerRequestById(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerRequests(req))));
  }

  // CRM Charger read & update static/sub-routes
  for (const p of ['/data/crm/chargers/update', '/api/crm/chargers/update', '/data/crm/charger/update-request', '/api/crm/charger/update-request']) {
    router.post(p, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
  }

  for (const p of ['/data/crm/chargers', '/api/crm/chargers']) {
    router.get(`${p}/:id/edit-details`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerById(req))));
    router.get(`${p}/:id/form-data`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerById(req))));
    router.post(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.patch(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerById(req))));
    router.patch(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.put(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargers(req))));
  }

  for (const p of ['/data/crm/stations', '/api/crm/stations']) {
    router.get(`${p}/:id/edit-details`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmStationById(req))));
    router.get(`${p}/:id/form-data`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmStationById(req))));
    router.post(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.patch(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmStationById(req))));
    router.post(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.patch(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.put(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getStations(req))));
  }

  for (const p of ['/data/crm/owners', '/api/crm/owners', '/data/crm/station-owners', '/api/crm/station-owners']) {
    router.get(`${p}/:id/edit-details`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOwnerById(req))));
    router.get(`${p}/:id/form-data`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOwnerById(req))));
    router.post(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.patch(`${p}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOwnerById(req))));
    router.post(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.patch(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.put(`${p}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
  }

  // =========================================================================
  // 2. Onboarding Submit & Section Update Routes
  // =========================================================================
  // Fastify @AsDataEndpoint('admin/crm/onboarding/submit') uses Fastify's default error envelope
  router.post(
    '/data/admin/crm/onboarding/submit',
    maybeMultipart,
    asyncHandler(async (req, res) => {
      res.locals.errorEnvelopeMode = 'default';
      return res.json(await portalCrmSupportService.submitCrmOnboardingRequest(req));
    }),
  );

  for (const p of [
    '/data/crm/onboarding/submit',
    '/api/crm/onboarding/submit',
    '/data/crm/onboarding',
    '/api/crm/onboarding',
    '/data/crm/requests',
    '/api/crm/requests',
    '/data/crm-requests',
    '/api/crm-requests',
  ]) {
    router.post(p, maybeMultipart, asyncHandler(async (req, res) => {
      try {
        return res.json(await portalCrmSupportService.submitCrmOnboardingRequest(req));
      } catch (err) {
        if (err?.statusCode === 400) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            error: err.message,
            message: err.message,
          });
        }
        throw err;
      }
    }));
  }

  // Section-specific onboarding station/owner/charger routes
  for (const base of ['/data/crm/onboarding', '/api/crm/onboarding']) {
    router.get(`${base}/station/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmStationById(req))));
    router.post(`${base}/station/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.post(`${base}/station/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.get(`${base}/:id/station`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmStationById(req))));
    router.post(`${base}/:id/station`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.patch(`${base}/:id/station`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));
    router.put(`${base}/:id/station`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmStationUpdateRequest(req))));

    router.get(`${base}/owner/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOwnerById(req))));
    router.post(`${base}/owner/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.post(`${base}/owner/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.get(`${base}/:id/owner`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOwnerById(req))));
    router.post(`${base}/:id/owner`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.patch(`${base}/:id/owner`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));
    router.put(`${base}/:id/owner`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmOwnerUpdateRequest(req))));

    router.get(`${base}/charger/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerById(req))));
    router.post(`${base}/charger/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.post(`${base}/charger/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.get(`${base}/:id/charger`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmChargerById(req))));
    router.post(`${base}/:id/charger`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.patch(`${base}/:id/charger`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
    router.put(`${base}/:id/charger`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.submitCrmChargerUpdateRequest(req))));
  }

  // Rejection feedback, patch, and details by :id
  for (const base of [
    '/data/crm/onboarding',
    '/api/crm/onboarding',
    '/data/crm/requests',
    '/api/crm/requests',
    '/data/crm-requests',
  ]) {
    router.get(`${base}/:id/feedback`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOnboardingRejectionFeedback(req))));
    router.get(`${base}/:id/rejection-feedback`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOnboardingRejectionFeedback(req))));
    router.get(`${base}/:id/rejection-reason`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOnboardingRejectionFeedback(req))));
  }

  router.post('/data/crm/onboarding/:id/reject', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction({
    ...req, params: req.params, body: { ...(req.body || {}), action: 'reject' },
  }))));
  router.post('/api/crm/onboarding/:id/reject', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction({
    ...req, params: req.params, body: { ...(req.body || {}), action: 'reject' },
  }))));

  router.get('/data/crm-requests', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminCrmRequests(req))));
  router.post('/data/crm-requests/:id/action', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction(req))));
  router.post('/data/crm-requests/:id/reject', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction({
    ...req, params: req.params, body: { ...(req.body || {}), action: 'reject' },
  }))));

  for (const base of [
    '/data/crm/onboarding',
    '/api/crm/onboarding',
    '/data/crm/requests',
    '/api/crm/requests',
    '/data/crm-requests',
    '/api/crm-requests',
  ]) {
    router.get(`${base}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCrmOnboardingRequestById(req))));
    router.post(`${base}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
    router.patch(`${base}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
    router.put(`${base}/:id/update`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
    router.post(`${base}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
    router.patch(`${base}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
    router.put(`${base}/:id`, maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));
  }
  router.put('/data/admin/crm/onboarding/:id', maybeMultipart, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.patchCrmOnboardingRequest(req))));

  return router;
}
