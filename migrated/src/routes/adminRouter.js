import express from 'express';
import { createUploadMiddleware } from '../middleware/upload.js';
import { validateSchema } from '../middleware/validate.js';
import { GlobalResponse } from '../utils/validation.js';
import { asyncHandler, normalizeUploadedRequestFiles } from './routeUtils.js';

export function createAdminRouter(container) {
  const router = express.Router();
  const {
    adminDashboardAuthService,
    adminFinanceService,
    adminStationsChargersService,
    adminUsersService,
    legacyPortalAuthService,
    portalCrmSupportService,
  } = container;

  const upload = createUploadMiddleware();
  const maybeMultipart = (req, res, next) => {
    if (req.is('multipart/form-data')) {
      return upload.any()(req, res, next);
    }
    return next();
  };

  // =========================================================================
  // 1. Multipart File Upload Routes (DataApi.ts:164-174)
  // =========================================================================
  const uploadHandler = asyncHandler(async (req, res) => {
    if (!req.is('multipart/form-data')) {
      return res.status(400).json({ success: false, message: 'Request must be multipart' });
    }
    const files = normalizeUploadedRequestFiles(req);
    const file = files[0];
    if (!file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }
    const rawFolder = String(req.query?.folder || req.query?.type || req.body?.folder || 'charger').toLowerCase();
    const folder = rawFolder.includes('station')
      ? 'stations'
      : rawFolder.includes('charger')
        ? 'charger'
        : rawFolder.includes('bank') || rawFolder.includes('cheque') || rawFolder.includes('passbook')
          ? 'bank'
          : 'kyc';

    const returnUrl = `/uploads/${folder}/${file.filename}`.replace(/\\/g, '/');
    const host = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
    const proto = req.headers?.['x-forwarded-proto'] || req.protocol || 'http';
    const fullUrl = host ? `${proto}://${host}${returnUrl}` : returnUrl;

    try {
      if (!global._recentCrmUploads) global._recentCrmUploads = [];
      global._recentCrmUploads.push({
        url: returnUrl,
        fullUrl,
        folder,
        fieldname: file.fieldname,
        filename: file.originalname || file.filename,
        uploadedAt: Date.now(),
      });
      if (global._recentCrmUploads.length > 500) global._recentCrmUploads.shift();
    } catch {
      // ignore memory tracking failure
    }

    const payload = {
      url: returnUrl,
      path: returnUrl,
      fullUrl,
      fileUrl: returnUrl,
      filePath: returnUrl,
      documentUrl: returnUrl,
      link: returnUrl,
      location: returnUrl,
      uri: returnUrl,
    };
    return res.json({ success: true, status: true, ...payload, data: payload });
  });

  for (const uploadPath of [
    '/data/upload',
    '/data/superadmin/upload',
    '/data/admin/upload',
    '/api/station-owner/upload',
    '/api/technician/upload',
    '/data/crm/upload',
    '/api/crm/upload',
    '/upload',
    '/api/upload',
    '/data/crm/onboarding/upload',
    '/api/crm/onboarding/upload',
  ]) {
    router.post(uploadPath, maybeMultipart, uploadHandler);
  }

  // =========================================================================
  // 2. Dashboard, Charts, Recent Activity, Search
  // =========================================================================
  for (const p of ['/data/admin/dashboard/stats', '/data/dashboard/stats']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.getDashboardStats(req))));
  }
  for (const p of ['/data/admin/dashboard/charts', '/data/dashboard/charts']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.getDashboardCharts(req))));
  }
  for (const p of ['/data/admin/dashboard/recent-activity', '/data/dashboard/recent-activity']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.getRecentActivity(req))));
  }
  router.get('/data/admin/global-search', asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.globalSearch(req))));

  // =========================================================================
  // 3. Stations, Chargers, Connectors, Locations, Tariffs, Authorizations
  // =========================================================================
  for (const p of ['/data/admin/government-rates', '/data/government-rates']) {
    router.get(p, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getGovernmentRates())));
    router.post(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createGovernmentRate(req.body))));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateGovernmentRate(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteGovernmentRate(req.params.id))));
  }

  for (const p of ['/data/admin/systemConfig', '/data/systemConfig']) {
    router.get(p, (_req, res) => res.json(adminStationsChargersService.getSystemConfig()));
    router.put(p, (req, res) => res.json(adminStationsChargersService.updateSystemConfig(req.body)));
  }

  router.get('/data/admin/app-version', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAppVersionConfig())));
  router.put('/data/admin/app-version', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateAppVersionConfig(req.body))));

  for (const p of ['/data/admin/stations', '/data/stations']) {
    router.get(`${p}/unassigned`, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getUnassignedStations())));
    router.get(`${p}/faulted`, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getFaultedStations())));
    router.get(`${p}/inactive`, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getInactiveStations())));
    router.get(`${p}/:id/qr`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getStationQr(req.params.id, req.query))));
    router.post(`${p}/:id/forward`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.forwardStation(req.params.id))));
    router.post(`${p}/:id/request-changes`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.requestStationChanges(req.params.id, req.body))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getStationById(req.params.id))));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateStation(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteStation(req.params.id))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getStations(req))));
    router.post(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createStation(req.body))));
  }

  for (const p of ['/data/admin/chargers', '/data/chargers']) {
    router.get(`${p}/next-id`, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getNextChargerId())));
    router.get(`${p}/status`, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getChargersStatus())));
    router.get(`${p}/:id/activity`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargerActivity(req))));
    router.put(`${p}/:id/status`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateChargerStatus(req.params.id, req.body))));
    router.post(`${p}/:id/status`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateChargerStatus(req.params.id, req.body))));
    router.post(`${p}/:id/purge-data`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.purgeChargerData(req.params.id))));
    router.delete(`${p}/:id/purge-data`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.purgeChargerData(req.params.id))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargerById(req.params.id))));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateCharger(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteCharger(req.params.id))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargers(req))));
    router.post(p, maybeMultipart, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createCharger(req.body, req))));
  }

  // Bookings & Live Sessions
  for (const p of ['/data/admin/sessions/live', '/data/sessions/live', '/data/admin/liveSessions', '/data/admin/operations/live-sessions']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsLiveSessions(req))));
  }

  router.get('/data/admin/operations/bookings', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsBookings(req))));
  router.get('/data/operations/bookings', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsBookings(req))));
  router.get('/data/admin/bookings/:bookingId/invoice/download', asyncHandler(async (req, res) => {
    const out = await adminFinanceService.downloadAdminBookingInvoice(req);
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    return res.send(out.buffer);
  }));
  router.get('/data/admin/bookings/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getBookingById(req.params.id))));
  router.post('/data/admin/bookings/:id/cancel', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.cancelBooking(req.params.id))));
  router.get('/data/admin/bookings', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsBookings(req))));
  router.get('/data/bookings', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsBookings(req))));

  // Locations, Authorizations, Transactions, Tariffs, Partners, Connectors, Vehicles
  router.post('/data/admin/locations', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createLocation(req.body))));
  router.get('/data/admin/locations', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAdminLocations())));
  router.post('/data/admin/authorizations', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createAuthorization(req.body))));
  router.get('/data/admin/authorizations', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAuthorizations())));
  router.delete('/data/admin/authorizations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteAuthorization(req.params.id))));

  for (const p of ['/data/admin/transactions', '/data/transactions']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getAdminTransactions(req))));
  }

  router.post('/data/admin/tariffs', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createAdminTariff(req.body))));
  router.get('/data/admin/tariffs', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAdminTariffs())));
  router.put('/data/admin/tariffs/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateAdminTariff(req.params.id, req.body))));
  router.delete('/data/admin/tariffs/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteAdminTariff(req.params.id))));
  router.delete('/data/admin/tariff/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.softDeleteTariff(req.params.id))));

  router.post('/data/admin/partners', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createPartner(req.body))));
  router.get('/data/admin/partners', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getPartners())));
  router.delete('/data/admin/partners/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deletePartner(req.params.id))));

  for (const p of ['/data/admin/connectors', '/data/connectors']) {
    router.post(p, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createAdminConnector(req.body))));
    router.get(p, asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAdminConnectors())));
  }

  router.post('/data/admin/vehicles', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createAdminVehicle(req.body))));
  router.get('/data/admin/vehicles', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAdminVehicles())));

  // =========================================================================
  // 4. Users, Owners, Admins, Technicians, Land-Owners, Roles & Approvals
  // =========================================================================
  router.get('/data/admin/users/stats', asyncHandler(async (_req, res) => res.json(await adminUsersService.getUsersStats())));
  router.post('/data/admin/users/check-exists', asyncHandler(async (req, res) => res.json(await adminUsersService.checkUserExists(req.body))));
  router.post('/data/admin/users/ev/register', asyncHandler(async (req, res) => res.json(await adminUsersService.registerEvDriver(req.body))));
  router.post('/data/admin/users/ev/:id/deactivate', asyncHandler(async (req, res) => res.json(await adminUsersService.blockUser(req.params.id, req.body))));
  router.delete('/data/admin/users/ev/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteUser(req.params.id))));
  router.get('/data/admin/users/ev', asyncHandler(async (req, res) => res.json(await adminUsersService.getUsers(req))));
  router.get('/data/users/ev', asyncHandler(async (req, res) => res.json(await adminUsersService.getUsers(req))));

  // Station Owners
  for (const p of ['/data/admin/users/station-owners', '/data/admin/users/owners', '/data/users/owners']) {
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.getStationOwnerById(req.params.id))));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.updateStationOwnerAdmin(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.deleteStationOwner(req.params.id))));
    router.post(`${p}/:id/suspend`, asyncHandler(async (req, res) => res.json(await adminUsersService.suspendStationOwner(req.params.id))));
    router.post(`${p}/:id/reset`, asyncHandler(async (req, res) => res.json(await adminUsersService.resetStationOwnerPassword(req.params.id, req.body))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminUsersService.getSuperadminOwners(req))));
    router.post(p, asyncHandler(async (req, res) => res.json(await adminUsersService.createStationOwner(req, req.body))));
  }

  // Technicians & Admins
  for (const p of ['/data/admin/users/technicians', '/data/users/technicians']) {
    router.post(`${p}/:id/assign-stations`, asyncHandler(async (req, res) => res.json(await adminUsersService.assignStationsToTechnician(req.params.id, req.body))));
    router.get(`${p}/:id/performance`, asyncHandler(async (req, res) => res.json(await adminUsersService.getTechnicianPerformance(req.params.id))));
    router.post(`${p}/:id/status`, asyncHandler(async (req, res) => res.json(await adminUsersService.updateTechnicianStatus(req.params.id, req.body))));
    router.post(`${p}/:id/deactivate`, asyncHandler(async (req, res) => res.json(await adminUsersService.deactivateTechnician(req.params.id))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.deleteTechnician(req.params.id))));
    router.get(p, asyncHandler(async (_req, res) => res.json(await adminUsersService.getSuperadminTechnicians())));
  }

  router.get('/data/admin/users/admins/:id/station-owners', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminAssignedStationOwners(req.params.id))));
  router.post('/data/admin/users/admins/:id/deactivate', asyncHandler(async (req, res) => res.json(await adminUsersService.deactivateAdmin(req.params.id))));
  router.delete('/data/admin/users/admins/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteAdmin(req.params.id))));
  router.get('/data/admin/users/admins', asyncHandler(async (_req, res) => res.json(await adminUsersService.getSuperadminAdmins())));

  router.get('/data/admin/users/land-owners/:id/wallet', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerWallet(req))));
  router.get('/data/admin/users/land-owners/:id/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerSettlements(req))));
  router.get('/data/admin/users/land-owners', asyncHandler(async (_req, res) => res.json(await adminUsersService.getLandOwners())));
  router.post('/data/admin/users/land-owners', asyncHandler(async (req, res) => res.json(await adminUsersService.createLandOwner(req.body))));
  router.put('/data/admin/users/land-owners/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.updateLandOwner(req.params.id, req.body))));
  router.delete('/data/admin/users/land-owners/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteLandOwner(req.params.id))));

  // Generic Users (mounted AFTER static /users/ev, /users/owners, /users/technicians, /users/admins)
  for (const p of ['/data/admin/users', '/data/users']) {
    router.post(`${p}/:id/block`, asyncHandler(async (req, res) => res.json(await adminUsersService.blockUser(req.params.id, req.body))));
    router.post(`${p}/:id/permissions`, asyncHandler(async (req, res) => res.json(await adminUsersService.saveUserPermissions(req.params.id, req.body))));
    router.get(`${p}/:id/vehicles`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserVehicles(req.params.id))));
    router.get(`${p}/:id/wallet`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserWallet(req, req.params.id))));
    router.get(`${p}/:id/bookings`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserBookings(req, req.params.id))));
    router.get(`${p}/:id/sessions`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserSessions(req, req.params.id))));
    router.get(`${p}/:id/tickets`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserTickets(req.params.id))));
    router.get(`${p}/:id/security`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserSecurityInfo(req.params.id))));
    router.post(`${p}/:id/force-logout`, asyncHandler(async (req, res) => res.json(await adminUsersService.forceLogoutUser(req.params.id))));
    router.post(`${p}/:id/reset-mpin`, asyncHandler(async (req, res) => res.json(await adminUsersService.resetUserMpin(req.params.id))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.getUserById(req, req.params.id))));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.updateUser(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.deleteUser(req.params.id))));
    router.get(p, asyncHandler(async (req, res) => res.json(await adminUsersService.getUsers(req))));
    router.post(p, asyncHandler(async (req, res) => res.json(await adminUsersService.createUser(req.body))));
  }

  // Approvals & Requests
  router.get('/data/admin/requests', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminRequests(req))));
  router.get('/data/requests', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminRequests(req))));
  router.get('/data/admin/approvals', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminRequests(req))));
  router.get('/data/approvals', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminRequests(req))));
  router.get('/data/admin/approvals/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.getApprovalById(req.params.id))));
  router.post('/data/admin/approvals/:id/action', asyncHandler(async (req, res) => res.json(await adminUsersService.actionAdminApproval(req.params.id, req.body))));
  router.post('/data/approvals/:id/action', asyncHandler(async (req, res) => res.json(await adminUsersService.actionAdminApproval(req.params.id, req.body))));

  // Account delete requests & Audit logs & Roles
  router.get('/data/admin/account-delete-requests', asyncHandler(async (req, res) => {
    const data = await adminUsersService.getAccountDeleteRequests(req.query);
    return res.json(GlobalResponse.success('Account delete requests retrieved successfully', data));
  }));
  router.post('/data/admin/account-delete-requests/:id/approve', asyncHandler(async (req, res) => res.json(await adminUsersService.approveAccountDeleteRequest(req.params.id))));
  router.post('/data/admin/account-delete-requests/:id/reject', asyncHandler(async (req, res) => res.json(await adminUsersService.rejectAccountDeleteRequest(req.params.id, req.body))));
  router.get('/data/admin/audit-logs', asyncHandler(async (_req, res) => res.json(await adminUsersService.getAuditLogs())));
  router.get('/data/admin/roles', asyncHandler(async (_req, res) => res.json(await adminUsersService.getRolesList())));
  router.post('/data/admin/roles', asyncHandler(async (req, res) => res.json(await adminUsersService.createRole(req.body))));

  // =========================================================================
  // 5. Finance: Revenue, Wallets, Refunds, Settlements, Commission, Expenses, Invoices
  // =========================================================================
  for (const p of ['/data/admin/finance/revenue', '/data/finance/revenue']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminFinanceService.getRevenue(req))));
  }
  router.get('/data/admin/revenue', asyncHandler(async (req, res) => res.json(await adminFinanceService.getRevenueOld(req))));
  router.get('/data/admin/finance/revenue-summary', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceRevenueSummary(req))));
  router.get('/data/admin/finance/revenue-details', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getRevenueDetails())));

  for (const p of ['/data/admin/finance/wallet', '/data/admin/finance/wallets', '/data/finance/wallet']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceWallet(req))));
  }
  router.get('/data/admin/wallet/transactions', asyncHandler(async (req, res) => res.json(await adminFinanceService.getWalletTransactions(req))));
  router.get('/data/admin/walletTransactions', asyncHandler(async (req, res) => res.json(await adminFinanceService.getWalletTransactions(req))));
  router.post('/data/admin/wallet/bank-refund', asyncHandler(async (req, res) => res.json(await adminFinanceService.refundToBank(req))));
  router.post('/data/admin/wallet/adjust', asyncHandler(async (req, res) => res.json(await adminFinanceService.adjustWalletBalance(req))));

  for (const p of ['/data/admin/finance/commission', '/data/station-owner/finance/commission', '/data/finance/commission']) {
    router.get(p, asyncHandler(async (_req, res) => res.json(await adminFinanceService.getCommission())));
  }
  for (const p of ['/data/admin/finance/commission', '/data/finance/commission']) {
    router.post(p, asyncHandler(async (req, res) => res.json(await adminFinanceService.saveCommission(req))));
    router.put(`${p}/station/:id`, asyncHandler(async (req, res) => res.json(await adminFinanceService.saveStationCommission(req))));
  }

  router.get('/data/admin/finance/refunds', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceRefunds(req))));
  router.get('/data/finance/refunds', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceRefunds(req))));
  router.get('/data/admin/refunds/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.getRefundById(req))));
  router.post('/data/admin/refunds/:id/action', asyncHandler(async (req, res) => res.json(await adminFinanceService.actionRefund(req))));
  router.get('/data/admin/refunds', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceRefunds(req))));
  router.get('/data/refunds', asyncHandler(async (req, res) => res.json(await adminFinanceService.getRefunds(req))));

  router.get('/data/admin/finance/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceSettlements(req))));
  router.get('/data/admin/settlements/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlementById(req))));
  router.post('/data/admin/settlements/:id/verify', asyncHandler(async (_req, res) => res.json(await adminFinanceService.verifySettlement())));
  router.post('/data/admin/settlements/:id/forward', asyncHandler(async (_req, res) => res.json(await adminFinanceService.forwardSettlement())));
  router.get('/data/admin/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlements(req))));
  router.get('/data/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlements(req))));

  router.get('/data/admin/expenses', asyncHandler(async (req, res) => res.json(await adminFinanceService.getStationExpenses(req))));
  router.post('/data/admin/expenses', asyncHandler(async (req, res) => res.json(await adminFinanceService.createStationExpense(req))));
  router.put('/data/admin/expenses/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.updateStationExpense(req))));
  router.delete('/data/admin/expenses/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.deleteStationExpense(req))));

  router.get('/data/admin/invoices', asyncHandler(async (req, res) => res.json(await adminFinanceService.getInvoicesRegister(req))));

  // =========================================================================
  // 6. Support Tickets, Offers, Notifications, Reports, Masters, Settings, Website
  // =========================================================================
  router.get('/data/admin/my-support-tickets', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminMyTickets(req))));
  for (const p of ['/data/admin/support-tickets', '/data/support-tickets']) {
    router.post(`${p}/:id/assign`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
    router.put(`${p}/:id/assign`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
    router.post(`${p}/:id/reply`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.replyAdminSupportTicket(req))));
    router.post(`${p}/:id/status`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
    router.put(`${p}/:id/status`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateTicketStatus(req))));
    router.post(`${p}/:id/resolve`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
    router.post(`${p}/:id/in-progress`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
    router.post(`${p}/:id/request-to-superadmin`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
    router.post(`${p}/:id/escalate`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteAdminSupportTicket(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminSupportTickets(req))));
    router.post(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createAdminSupportTicket(req))));
  }

  router.put('/data/admin/supportTickets/:id/status', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateTicketStatus(req))));
  router.put('/data/admin/supportTickets/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateTicketStatus(req))));
  router.get('/data/admin/operations/tickets', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminSupportTickets(req))));
  router.post('/data/admin/operations/tickets', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createAdminSupportTicket(req))));
  router.put('/data/admin/operations/tickets/:id/status', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateTicketStatus(req))));

  for (const p of ['/data/admin/tickets', '/data/tickets']) {
    router.post(`${p}/:id/assign`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
    router.post(`${p}/:id/message`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.addTicketMessage(req))));
    router.post(`${p}/:id/respond`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.respondToTicket(req))));
    router.post(`${p}/:id/close`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.closeTicket(req))));
    router.post(`${p}/:id/reassign`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.reassignTicket(req))));
    router.post(`${p}/:id/resolve`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.resolveTicket(req))));
    router.post(`${p}/:id/in-progress`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.inProgressTicket(req))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getTicketById(req))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteSupportTicket(req))));
    router.get(p, asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getTickets())));
    router.post(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createTicket(req))));
  }

  // Offers & Marketing Campaigns & Notifications
  router.get('/data/admin/offers/:id/analytics', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getOfferAnalytics(req))));
  router.delete('/data/admin/offers/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteOffer(req))));
  router.get('/data/admin/offers', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingOffers(req))));
  router.get('/data/admin/marketing/offers/analytics', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getMarketingOffersAnalytics())));
  router.get('/data/admin/marketing/offers', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingOffers(req))));
  router.get('/data/marketing/offers', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingOffers(req))));
  router.post(
    '/data/admin/marketing/offers',
    validateSchema({
      body: {
        type: 'object',
        required: ['basicInfo', 'discount', 'eligibility', 'schedule'],
        properties: {
          basicInfo: { type: 'object' },
          discount: { type: 'object' },
          eligibility: { type: 'object' },
          schedule: { type: 'object' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createOffer(req))),
  );
  router.put('/data/admin/marketing/offers/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateMarketingOffer(req))));
  router.post('/data/admin/marketing/offers/:id/push-notification', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.pushOfferNotification(req))));

  const notificationValidation = validateSchema({
    body: {
      type: 'object',
      required: ['campaignName', 'title', 'audience', 'message'],
      properties: {
        campaignName: { type: 'string' },
        title: { type: 'string' },
        type: { type: 'string' },
        audience: { anyOf: [{ type: 'string' }, { type: 'array' }] },
        scheduleDate: { type: 'string' },
        scheduleTime: { type: 'string' },
        message: { type: 'string' },
        preheader: { type: 'string' },
        templateStyle: { type: 'string' },
        subject: { type: 'string' },
      },
    },
  });
  for (const p of ['/data/admin/marketing/notifications', '/data/marketing/notifications']) {
    router.get(`${p}/reach`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getNotificationsReach(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingNotifications(req))));
    router.post(p, notificationValidation, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.sendNotification(req))));
  }
  router.get('/data/admin/notifications', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingNotifications(req))));
  for (const p of ['/data/admin/operational-notifications', '/data/operational-notifications']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminOperationalNotifications(req))));
  }
  for (const p of ['/data/admin/marketing/campaign', '/data/marketing/campaign']) {
    router.post(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createAdminCampaign(req))));
  }

  // Reports
  router.get('/data/admin/reports/revenue', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getRevenueReport(req))));
  router.get('/data/admin/reports/charging', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getChargingReport(req))));
  router.get('/data/admin/reports/users', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getUsersReport(req))));
  router.get('/data/admin/reports/cities', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getCitiesReport(req))));
  router.get('/data/admin/reports/user-analytics', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getUserAnalyticsReport(req))));

  // Masters
  router.get('/data/admin/masters/charger-types', (_req, res) => res.json(adminStationsChargersService.getChargerTypes()));
  router.post('/data/admin/masters/charger-types', (_req, res) => res.json({ message: 'Charger type created' }));
  router.get('/data/admin/masters/connector-types', (_req, res) => res.json(adminStationsChargersService.getConnectorTypes()));
  router.post('/data/admin/masters/connector-types', (_req, res) => res.json({ message: 'Connector type created' }));
  router.get('/data/admin/masters/station-types', (_req, res) => res.json(adminStationsChargersService.getStationTypes()));
  router.post('/data/admin/masters/station-types', (_req, res) => res.json({ message: 'Station type created' }));
  router.get('/data/admin/masters/pricing-plans', (_req, res) => res.json(adminStationsChargersService.getPricingPlans()));
  router.post('/data/admin/masters/pricing-plans', (_req, res) => res.json({ message: 'Pricing plan created' }));

  router.get('/data/admin/masters/notification-templates', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getNotificationTemplates())));
  router.post('/data/admin/masters/notification-templates', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createNotificationTemplate(req.body))));
  router.put('/data/admin/masters/notification-templates/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateNotificationTemplate(req.params.id, req.body))));
  router.delete('/data/admin/masters/notification-templates/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteNotificationTemplate(req.params.id))));

  router.get('/data/admin/masters/locations', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getLocationsMaster())));
  router.post('/data/admin/masters/locations', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createLocationMaster(req.body, req.query))));
  router.put('/data/admin/masters/locations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateLocationMaster(req.params.id, req.body))));
  router.delete('/data/admin/masters/locations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteLocationMaster(req.params.id))));

  router.get('/data/admin/masters/document-types', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getDocumentTypes())));
  router.post('/data/admin/masters/document-types', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createDocumentType(req.body))));
  router.put('/data/admin/masters/document-types/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateDocumentType(req.params.id, req.body))));
  router.delete('/data/admin/masters/document-types/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteDocumentType(req.params.id))));

  router.get('/data/admin/masters/support-categories', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getSupportCategories())));
  router.post('/data/admin/masters/support-categories', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createSupportCategory(req.body))));
  router.put('/data/admin/masters/support-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateSupportCategory(req.params.id, req.body))));
  router.delete('/data/admin/masters/support-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteSupportCategory(req.params.id))));

  router.get('/data/admin/masters/vehicle/brands', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getVehicleBrands())));
  router.post('/data/admin/masters/vehicle/brands', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createVehicleBrand(req.body))));
  router.put('/data/admin/masters/vehicle/brands/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateVehicleBrand(req.params.id, req.body))));
  router.delete('/data/admin/masters/vehicle/brands/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteVehicleBrand(req.params.id))));

  router.get('/data/admin/masters/vehicle/models', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getVehicleModels())));
  router.post('/data/admin/masters/vehicle/models', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createVehicleModel(req.body))));
  router.put('/data/admin/masters/vehicle/models/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateVehicleModel(req.params.id, req.body))));
  router.delete('/data/admin/masters/vehicle/models/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteVehicleModel(req.params.id))));

  router.get('/data/admin/masters/offer-categories', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getOfferCategories())));
  router.post('/data/admin/masters/offer-categories', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createOfferCategory(req.body))));
  router.put('/data/admin/masters/offer-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateOfferCategory(req.params.id, req.body))));
  router.delete('/data/admin/masters/offer-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteOfferCategory(req.params.id))));

  router.get('/data/admin/masters/commissions', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getCommissions())));
  router.post('/data/admin/masters/commissions', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createCommission(req.body))));
  router.put('/data/admin/masters/commissions/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateCommission(req.params.id, req.body))));
  router.delete('/data/admin/masters/commissions/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteCommission(req.params.id))));

  // Settings & Profile & Devices & Roles
  for (const p of ['/data/admin/settings/profile', '/data/settings/profile']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminProfile(req))));
    router.put(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminProfile(req))));
  }
  for (const p of ['/data/admin/settings/devices', '/data/settings/devices']) {
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getDevices(req))));
    router.delete(`${p}/:deviceId`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteDevice(req))));
  }
  router.post('/data/admin/settings/change-password', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.changeAdminPassword(req))));
  router.get('/data/admin/settings/station', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getGlobalStationSettings())));
  router.put('/data/admin/settings/station', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateGlobalStationSettings(req.body))));
  router.get('/data/admin/settings/activity-logs', asyncHandler(async (req, res) => {
    if (!req.user?.id) return res.status(401).json({ error: 'Unauthorized' });
    return res.json(await legacyPortalAuthService.getActivityLogs(req.query, req.user));
  }));
  router.post('/data/admin/settings/roles', asyncHandler(async (req, res) => res.json(await adminUsersService.createRole(req.body))));
  router.put('/data/admin/settings/roles/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.updateRole(req.params.id, req.body))));
  router.post('/data/admin/settings/roles/:id/permissions', asyncHandler(async (req, res) => res.json(await adminUsersService.saveRolePermissions(req.params.id, req.body))));
  router.get('/data/admin/support/help', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getHelpData())));

  // Website, Blogs, Public endpoints
  router.get('/data/admin/website/queries', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getWebsiteQueries())));
  router.put('/data/admin/website/queries/:id/resolve', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.resolveWebsiteQuery(req))));
  router.delete('/data/admin/website/queries/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteWebsiteQuery(req))));
  router.put('/data/admin/website/contact-info', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateWebsiteContactInfo(req))));
  router.get('/data/admin/website/partner-requests', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getPartnerRequests())));
  router.delete('/data/admin/website/partner-requests/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deletePartnerRequest(req))));

  router.get('/data/admin/blogs/slug/:slug', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getBlogBySlug(req))));
  router.get('/data/admin/blogs/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getBlogById(req))));
  router.get('/data/admin/blogs', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getBlogs())));
  router.post('/data/admin/blogs', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createBlog(req))));
  router.put('/data/admin/blogs/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateBlog(req))));
  router.delete('/data/admin/blogs/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteBlog(req))));

  for (const p of ['/data/public/contact-info', '/data/superadmin/public/contact-info']) {
    router.get(p, asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getPublicContactInfo())));
  }
  for (const p of ['/data/public/queries', '/data/superadmin/public/queries']) {
    router.post(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createPublicQuery(req))));
  }
  for (const p of ['/data/public/partner-requests', '/data/superadmin/public/partner-requests']) {
    router.post(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createPartnerRequest(req))));
  }

  return router;
}
