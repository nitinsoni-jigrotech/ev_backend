import express from 'express';
import { createUploadMiddleware } from '../../common/middleware/upload.js';
import { validateSchema } from '../../common/middleware/validate.js';
import { asyncHandler } from '../../common/http/routeUtils.js';

export function createSuperadminRouter(container) {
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

  // Match AdminDataApi bindRoute error envelope on /data/admin/* & bindRoute superadmin sub-routers
  router.use(
    [
      '/data/admin/crm-requests',
      '/data/admin/charger-requests',
      '/data/superadmin/settlements',
      '/data/superadmin/support-tickets',
    ],
    (_req, res, next) => {
      res.locals.errorEnvelopeMode = 'admin';
      next();
    },
  );

  // Dashboard & Search & System Config
  router.get('/data/superadmin/dashboard/stats', asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.getSuperadminDashboardStats(req))));
  router.get('/data/superadmin/dashboard/charts', asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.getSuperadminDashboardCharts(req))));
  router.get('/data/superadmin/dashboard/recent-activity', asyncHandler(async (_req, res) => res.json(await adminDashboardAuthService.getSuperadminRecentActivity())));
  router.get('/data/superadmin/global-search', asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.globalSearch(req))));
  router.get('/data/superadmin/systemConfig', (_req, res) => res.json(adminStationsChargersService.getSuperadminSystemConfig()));
  router.put('/data/superadmin/systemConfig', (req, res) => res.json(adminStationsChargersService.updateSuperadminSystemConfig(req.body)));

  // Stations & Chargers & Transactions
  router.get('/data/superadmin/unassigned-stations', asyncHandler(async (_req, res) => res.json(await adminUsersService.getSuperadminUnassignedStations())));
  router.get('/data/superadmin/stations/unassigned', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getSuperadminUnassignedStations())));
  router.get('/data/superadmin/stations/faulted', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getFaultedStations())));
  router.get('/data/superadmin/stations/inactive', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getInactiveStations())));
  router.get('/data/superadmin/stations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getSuperadminStationById(req.params.id))));
  router.put('/data/superadmin/stations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateStation(req.params.id, req.body))));
  router.delete('/data/superadmin/stations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteStation(req.params.id))));
  router.get('/data/superadmin/stations', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getSuperadminStations())));
  router.post('/data/superadmin/stations', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createStation(req.body))));

  router.get('/data/superadmin/chargers/next-id', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getNextChargerId())));
  router.get('/data/superadmin/chargers/status', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getChargersStatus())));
  router.get('/data/superadmin/chargers/:id/activity', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargerActivity(req))));
  router.put('/data/superadmin/chargers/:id/status', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateSuperadminChargerStatus(req.params.id, req.body))));
  router.post('/data/superadmin/chargers/:id/status', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateSuperadminChargerStatus(req.params.id, req.body))));
  router.post('/data/superadmin/chargers/:id/purge-data', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.purgeChargerData(req.params.id))));
  router.delete('/data/superadmin/chargers/:id/purge-data', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.purgeChargerData(req.params.id))));
  router.get('/data/superadmin/chargers/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getChargerById(req.params.id))));
  router.put('/data/superadmin/chargers/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateCharger(req.params.id, req.body))));
  router.delete('/data/superadmin/chargers/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteCharger(req.params.id))));
  router.get('/data/superadmin/chargers', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getSuperadminChargers(req))));
  router.post('/data/superadmin/chargers', maybeMultipart, asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createCharger(req.body, req))));

  router.get('/data/superadmin/connectors', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getAdminConnectors())));
  router.get('/data/superadmin/transactions', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getAdminTransactions(req))));
  router.get('/data/superadmin/bookings/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getBookingById(req.params.id))));
  router.get('/data/superadmin/bookings', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getSuperadminBookingsList())));
  router.get('/data/superadmin/sessions/live', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.getOperationsLiveSessions(req))));

  // Users (Owners, Admins, Technicians, Land Owners, EV, Generic)
  router.get('/data/superadmin/users/stats', asyncHandler(async (_req, res) => res.json(await adminUsersService.getUsersStats())));
  router.post('/data/superadmin/users/check-exists', asyncHandler(async (req, res) => res.json(await adminUsersService.checkUserExists(req.body))));
  router.post('/data/superadmin/users/ev/register', asyncHandler(async (req, res) => res.json(await adminUsersService.registerEvDriver(req.body))));
  router.post('/data/superadmin/users/ev/:id/deactivate', asyncHandler(async (req, res) => res.json(await adminUsersService.blockUser(req.params.id, req.body))));
  router.delete('/data/superadmin/users/ev/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteUser(req.params.id))));
  router.get('/data/superadmin/users/ev', asyncHandler(async (_req, res) => res.json(await adminUsersService.getDataEvUsers())));

  for (const p of ['/data/superadmin/users/station-owners', '/data/superadmin/users/owners']) {
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(
      p.endsWith('/users/owners')
        ? await adminUsersService.getSuperadminOwnerById(req.params.id)
        : await adminUsersService.getStationOwnerById(req.params.id),
    )));
    router.put(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.updateStationOwnerAdmin(req.params.id, req.body))));
    router.delete(`${p}/:id`, asyncHandler(async (req, res) => res.json(await adminUsersService.deleteStationOwner(req.params.id))));
    router.post(`${p}/:id/suspend`, asyncHandler(async (req, res) => res.json(await adminUsersService.suspendStationOwner(req.params.id))));
    router.post(`${p}/:id/reset`, asyncHandler(async (req, res) => res.json(await adminUsersService.resetStationOwnerPassword(req.params.id, req.body))));
    router.get(p, asyncHandler(async (req, res) => res.json(
      p.endsWith('/users/owners')
        ? await adminUsersService.getStationOwnersList()
        : await adminUsersService.getSuperadminOwners(req),
    )));
    router.post(p, asyncHandler(async (req, res) => res.json(await adminUsersService.createStationOwner(req, req.body))));
  }

  router.get('/data/superadmin/users/admins/:id/station-owners', asyncHandler(async (req, res) => res.json(await adminUsersService.getAdminAssignedStationOwners(req.params.id))));
  router.post('/data/superadmin/users/admins/:id/deactivate', asyncHandler(async (req, res) => res.json(await adminUsersService.deactivateAdmin(req.params.id))));
  router.delete('/data/superadmin/users/admins/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteAdmin(req.params.id))));
  router.get('/data/superadmin/users/admins', asyncHandler(async (_req, res) => res.json(await adminUsersService.getAdminsWithPermissions())));

  router.post('/data/superadmin/users/technicians/:id/assign-stations', asyncHandler(async (req, res) => res.json(await adminUsersService.assignStationsToTechnician(req.params.id, req.body))));
  router.get('/data/superadmin/users/technicians/:id/performance', asyncHandler(async (req, res) => res.json(await adminUsersService.getTechnicianPerformance(req.params.id))));
  router.post('/data/superadmin/users/technicians/:id/status', asyncHandler(async (req, res) => res.json(await adminUsersService.updateTechnicianStatus(req.params.id, req.body))));
  router.post('/data/superadmin/users/technicians/:id/deactivate', asyncHandler(async (req, res) => res.json(await adminUsersService.deactivateTechnician(req.params.id))));
  router.delete('/data/superadmin/users/technicians/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteTechnician(req.params.id))));
  router.get('/data/superadmin/users/technicians', asyncHandler(async (_req, res) => res.json(await adminUsersService.getSuperadminTechniciansData())));

  router.get('/data/superadmin/users/land-owners', asyncHandler(async (_req, res) => res.json(await adminUsersService.getLandOwners())));
  router.post('/data/superadmin/users/land-owners', asyncHandler(async (req, res) => res.json(await adminUsersService.createLandOwner(req.body))));
  router.put('/data/superadmin/users/land-owners/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.updateLandOwner(req.params.id, req.body))));
  router.delete('/data/superadmin/users/land-owners/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteLandOwner(req.params.id))));

  router.post('/data/superadmin/users/:id/block', asyncHandler(async (req, res) => res.json(await adminUsersService.blockUser(req.params.id, req.body))));
  router.post('/data/superadmin/users/:id/permissions', asyncHandler(async (req, res) => res.json(await adminUsersService.saveUserPermissions(req.params.id, req.body))));
  router.get('/data/superadmin/users/:id/vehicles', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserVehicles(req.params.id))));
  router.get('/data/superadmin/users/:id/wallet', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserWallet(req, req.params.id))));
  router.get('/data/superadmin/users/:id/bookings', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserBookings(req, req.params.id))));
  router.get('/data/superadmin/users/:id/sessions', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserSessions(req, req.params.id))));
  router.get('/data/superadmin/users/:id/tickets', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserTickets(req.params.id))));
  router.get('/data/superadmin/users/:id/security', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserSecurityInfo(req.params.id))));
  router.post('/data/superadmin/users/:id/force-logout', asyncHandler(async (req, res) => res.json(await adminUsersService.forceLogoutUser(req.params.id))));
  router.post('/data/superadmin/users/:id/reset-mpin', asyncHandler(async (req, res) => res.json(await adminUsersService.resetUserMpin(req.params.id))));
  router.get('/data/superadmin/users/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.getUserById(req, req.params.id))));
  router.put('/data/superadmin/users/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.updateUser(req.params.id, req.body))));
  router.delete('/data/superadmin/users/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.deleteUser(req.params.id))));
  router.get('/data/superadmin/users', asyncHandler(async (req, res) => res.json(await adminUsersService.getUsers(req))));
  router.post('/data/superadmin/users', asyncHandler(async (req, res) => res.json(await adminUsersService.createUser(req.body))));

  // Finance, Settlements, Refunds, Expenses, Invoices & Land Owners
  router.get('/data/superadmin/finance/revenue', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getSuperadminRevenue())));
  router.get('/data/superadmin/finance/revenue-summary', asyncHandler(async (req, res) => res.json(await adminFinanceService.getFinanceRevenueSummary(req))));
  router.get('/data/superadmin/finance/revenue-details', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getRevenueDetails())));
  router.get('/data/superadmin/finance/wallet', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getSuperadminWalletLedger())));
  router.get('/data/superadmin/finance/wallets', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getSuperadminFinanceWallets())));
  router.get('/data/superadmin/finance/commission', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getCommission())));
  router.post('/data/superadmin/finance/commission', asyncHandler(async (req, res) => res.json(await adminFinanceService.saveCommission(req))));
  router.put('/data/superadmin/finance/commission/station/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.saveStationCommission(req))));
  router.get('/data/superadmin/finance/refunds', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getSuperadminFinanceRefunds())));
  router.get('/data/superadmin/refunds', asyncHandler(async (_req, res) => res.json(await adminFinanceService.getSuperadminRefundsList())));
  router.get('/data/superadmin/finance/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlements(req))));
  router.post('/data/superadmin/settlements/:id/approve', asyncHandler(async (req, res) => res.json(await adminFinanceService.approveSettlement(req))));
  router.post('/data/superadmin/settlements/:id/pay', asyncHandler(async (req, res) => res.json(await adminFinanceService.paySettlement(req))));
  router.post('/data/superadmin/settlements/:id/reject', asyncHandler(async (req, res) => res.json(await adminFinanceService.rejectSettlement(req))));
  router.get('/data/superadmin/settlements/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlementById(req))));
  router.get('/data/superadmin/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getSettlements(req))));

  router.get('/data/superadmin/expenses', asyncHandler(async (req, res) => res.json(await adminFinanceService.getStationExpenses(req))));
  router.post('/data/superadmin/expenses', asyncHandler(async (req, res) => res.json(await adminFinanceService.createStationExpense(req))));
  router.put('/data/superadmin/expenses/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.updateStationExpense(req))));
  router.delete('/data/superadmin/expenses/:id', asyncHandler(async (req, res) => res.json(await adminFinanceService.deleteStationExpense(req))));
  router.get('/data/superadmin/invoices', asyncHandler(async (req, res) => res.json(await adminFinanceService.getInvoicesRegister(req))));

  // Land Owner Portal routes
  router.get('/data/land-owner/settlements', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerSettlements(req))));
  router.get('/data/land-owner/wallet', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerWallet(req))));
  router.get('/data/land-owner/bookings', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerBookings(req))));
  router.get('/data/land-owner/sessions', asyncHandler(async (req, res) => res.json(await adminFinanceService.getLandOwnerBookings(req))));

  // Approvals & CRM Requests & Charger Requests (SuperAdmin & Admin review endpoints)
  router.post(
    '/data/superadmin/approvals/:id/action',
    validateSchema({
      body: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['approve', 'reject', 'forward'] },
          notes: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await adminUsersService.actionAdminApproval(req.params.id, req.body))),
  );
  router.get('/data/superadmin/approvals/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.getApprovalById(req.params.id))));
  router.get('/data/superadmin/approvals', asyncHandler(async (req, res) => res.json(await adminUsersService.getSuperadminApprovals(req))));

  for (const p of ['/data/superadmin/crm-requests', '/data/admin/crm-requests']) {
    router.post(`${p}/:id/action`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction(req))));
    router.post(`${p}/:id/reject`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminCrmRequestAction({
      ...req,
      params: req.params,
      body: { ...(req.body || {}), action: 'reject' },
    }))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminCrmRequestById(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminCrmRequests(req))));
  }

  for (const p of ['/data/superadmin/charger-requests', '/data/admin/charger-requests']) {
    router.post(`${p}/:id/action`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminChargerRequestAction(req))));
    router.post(`${p}/:id/approve`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminChargerRequestAction({
      ...req,
      params: req.params,
      body: { ...(req.body || {}), action: 'approve' },
    }))));
    router.post(`${p}/:id/reject`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.handleSuperadminChargerRequestAction({
      ...req,
      params: req.params,
      body: { ...(req.body || {}), action: 'reject' },
    }))));
    router.get(`${p}/:id`, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminChargerRequestById(req))));
    router.get(p, asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminChargerRequests(req))));
  }

  // Support Tickets, Marketing, Reports, Analytics, Website, Settings
  router.post('/data/superadmin/support-tickets/:id/reassign', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.reassignSupportTicket(req))));
  router.post('/data/superadmin/support-tickets/:id/assign', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
  router.put('/data/superadmin/support-tickets/:id/assign', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
  router.post('/data/superadmin/support-tickets/:id/reply', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.replySupportTicket(req))));
  router.post('/data/superadmin/support-tickets/:id/status', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
  router.put('/data/superadmin/support-tickets/:id/status', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateTicketStatus(req))));
  router.post('/data/superadmin/support-tickets/:id/resolve', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
  router.post('/data/superadmin/support-tickets/:id/in-progress', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
  router.post('/data/superadmin/support-tickets/:id/request-to-superadmin', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
  router.post('/data/superadmin/support-tickets/:id/escalate', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminSupportTicketStatus(req))));
  router.delete('/data/superadmin/support-tickets/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteSupportTicket(req))));
  router.get('/data/superadmin/support-tickets', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getSuperadminSupportTicketsList())));
  router.post('/data/superadmin/support-tickets', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createAdminSupportTicket(req))));

  router.post('/data/superadmin/tickets/:id/reassign', (req, res) =>
    res.json({ message: `Ticket ${req.params.id} reassigned`, to: req.body?.assigneeId }),
  );
  router.post('/data/superadmin/tickets/:id/assign', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.assignTicket(req))));
  router.post('/data/superadmin/tickets/:id/resolve', asyncHandler(async (req, res) => {
    const ticket = await container.models.SupportTicket.findByPk(req.params.id);
    if (!ticket) return res.status(404).json({ statusCode: 404, error: 'Not Found', message: 'Ticket not found' });
    const updated = await container.models.SupportTicket.updateByPk(ticket.id, { status: 'resolved' });
    return res.json({ success: true, message: `Ticket ${req.params.id} resolved`, data: updated || { ...ticket, status: 'resolved' } });
  }));
  router.post('/data/superadmin/tickets/:id/in-progress', asyncHandler(async (req, res) => {
    const ticket = await container.models.SupportTicket.findByPk(req.params.id);
    if (!ticket) return res.status(404).json({ statusCode: 404, error: 'Not Found', message: 'Ticket not found' });
    const updated = await container.models.SupportTicket.updateByPk(ticket.id, { status: 'in_progress' });
    return res.json({ success: true, message: `Ticket ${req.params.id} status changed to in progress`, data: updated || { ...ticket, status: 'in_progress' } });
  }));
  router.post('/data/superadmin/tickets/:id/reply', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.replySupportTicket(req))));
  router.delete('/data/superadmin/tickets/:id', asyncHandler(async (req, res) => {
    const ticket = await container.models.SupportTicket.findByPk(req.params.id);
    if (!ticket) return res.status(404).json({ statusCode: 404, error: 'Not Found', message: 'Ticket not found' });
    await container.models.SupportTicket.updateByPk(ticket.id, { status: 'Deleted' });
    return res.json({ success: true, message: `Ticket ${req.params.id} soft deleted successfully` });
  }));
  router.get('/data/superadmin/tickets', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSupportTickets(req))));
  router.post('/data/superadmin/tickets', (req, res) => res.json({ message: 'Ticket created', data: req.body }));

  router.get('/data/superadmin/offers', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingOffers(req))));
  router.get('/data/superadmin/marketing/offers', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getSuperAdminOffers())));
  router.get('/data/superadmin/marketing/notifications/reach', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getNotificationsReach(req))));
  router.get('/data/superadmin/marketing/notifications', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingNotifications(req))));
  router.post(
    '/data/superadmin/marketing/notifications',
    validateSchema({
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
    }),
    asyncHandler(async (req, res) => res.json(await portalCrmSupportService.sendNotification(req))),
  );
  router.post('/data/superadmin/marketing/campaign', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.createAdminCampaign(req))));
  router.get('/data/superadmin/notifications', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getMarketingNotifications(req))));
  router.get('/data/superadmin/operational-notifications', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getAdminOperationalNotifications(req))));

  router.get('/data/superadmin/reports/charging', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getSuperAdminChargingReport())));
  router.get('/data/superadmin/reports/revenue', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getSuperAdminRevenueReport())));
  router.get('/data/superadmin/reports/users', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperAdminUserReport(req))));
  router.get('/data/superadmin/reports/user-analytics', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getUserAnalytics())));
  router.get('/data/superadmin/analytics/cities', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getCitiesAnalytics())));

  router.get('/data/superadmin/settings/profile', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getSuperadminProfile(req))));
  router.put('/data/superadmin/settings/profile', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.updateAdminProfile(req))));
  router.get('/data/superadmin/settings/devices', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.getDevices(req))));
  router.delete('/data/superadmin/settings/devices/:deviceId', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteDevice(req))));
  router.post('/data/superadmin/settings/roles', asyncHandler(async (req, res) => res.json(await adminUsersService.createRole(req.body))));
  router.put('/data/superadmin/settings/roles/:id', asyncHandler(async (req, res) => res.json(await adminUsersService.updateRole(req.params.id, req.body))));
  router.post('/data/superadmin/settings/roles/:id/permissions', asyncHandler(async (req, res) => res.json(await adminUsersService.saveRolePermissions(req.params.id, req.body))));
  router.get('/data/superadmin/settings/station', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getGlobalStationSettings())));
  router.put('/data/superadmin/settings/station', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateGlobalStationSettings(req.body))));
  router.get('/data/superadmin/settings/activity-logs', asyncHandler(async (req, res) => {
    if (!req.user?.id) return res.status(401).json({ error: 'Unauthorized' });
    return res.json(await legacyPortalAuthService.getActivityLogs(req.query, req.user));
  }));
  router.get('/data/superadmin/support/help', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getHelpData())));
  router.get('/data/superadmin/roles', asyncHandler(async (_req, res) => res.json(await adminUsersService.getRolesList())));
  router.get('/data/superadmin/audit-logs', asyncHandler(async (_req, res) => res.json(await adminUsersService.getAuditLogs())));

  // Superadmin Masters (matching DataApi /data/superadmin/masters/* schemas)
  router.get('/data/superadmin/masters/charger-types', (_req, res) => res.json(adminStationsChargersService.getChargerTypes()));
  router.post(
    '/data/superadmin/masters/charger-types',
    validateSchema({
      body: {
        type: 'object',
        required: ['name', 'category', 'minPower', 'maxPower', 'unit', 'status'],
        properties: {
          name: { type: 'string' },
          category: { type: 'string' },
          minPower: { type: 'number' },
          maxPower: { type: 'number' },
          unit: { type: 'string' },
          description: { type: 'string' },
          iconUrl: { type: 'string' },
          status: { type: 'string' },
          displayOrder: { type: 'number' },
          metaTitle: { type: 'string' },
        },
      },
    }),
    (_req, res) => res.json({ message: 'Charger type created' }),
  );
  router.get('/data/superadmin/masters/connector-types', (_req, res) => res.json(adminStationsChargersService.getConnectorTypes()));
  router.post(
    '/data/superadmin/masters/connector-types',
    validateSchema({
      body: {
        type: 'object',
        required: ['name', 'code', 'powerType', 'maxPower', 'status'],
        properties: {
          name: { type: 'string' },
          code: { type: 'string' },
          powerType: { type: 'string' },
          maxPower: { type: 'number' },
          description: { type: 'string' },
          imageUrl: { type: 'string' },
          compatibility: { type: 'string' },
          displayOrder: { type: 'number' },
          status: { type: 'string' },
          metaTitle: { type: 'string' },
        },
      },
    }),
    (_req, res) => res.json({ message: 'Connector type created' }),
  );
  router.get('/data/superadmin/masters/station-types', (_req, res) => res.json(adminStationsChargersService.getStationTypes()));
  router.post(
    '/data/superadmin/masters/station-types',
    validateSchema({
      body: {
        type: 'object',
        required: ['typeName', 'status', 'applicableFor', 'accessType'],
        properties: {
          typeName: { type: 'string' },
          status: { type: 'string' },
          description: { type: 'string' },
          applicableFor: { type: 'string' },
          accessType: { type: 'string' },
          iconUrl: { type: 'string' },
          displayOrder: { type: 'number' },
          features: { type: 'string' },
        },
      },
    }),
    (_req, res) => res.json({ message: 'Station type created' }),
  );
  router.get('/data/superadmin/masters/pricing-plans', (_req, res) => res.json(adminStationsChargersService.getPricingPlans()));
  router.post(
    '/data/superadmin/masters/pricing-plans',
    validateSchema({
      body: {
        type: 'object',
        required: ['planName', 'planCode', 'planType', 'chargingType', 'basePrice', 'currency', 'status'],
        properties: {
          planName: { type: 'string' },
          planCode: { type: 'string' },
          planType: { type: 'string' },
          chargingType: { type: 'string' },
          basePrice: { type: 'number' },
          currency: { type: 'string' },
          peakPrice: { type: 'number' },
          offPeakPrice: { type: 'number' },
          nightPrice: { type: 'number' },
          benefits: { type: 'string' },
          description: { type: 'string' },
          status: { type: 'string' },
        },
      },
    }),
    (_req, res) => res.json({ message: 'Pricing plan created' }),
  );

  router.get('/data/superadmin/masters/notification-templates', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getNotificationTemplates())));
  router.post('/data/superadmin/masters/notification-templates', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createNotificationTemplate(req.body))));
  router.put('/data/superadmin/masters/notification-templates/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateNotificationTemplate(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/notification-templates/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteNotificationTemplate(req.params.id))));

  router.get('/data/superadmin/masters/locations', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getLocationsMaster())));
  router.post('/data/superadmin/masters/locations', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createLocationMaster(req.body, req.query))));
  router.put('/data/superadmin/masters/locations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateLocationMaster(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/locations/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteLocationMaster(req.params.id))));

  router.get('/data/superadmin/masters/document-types', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getDocumentTypes())));
  router.post('/data/superadmin/masters/document-types', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createDocumentType(req.body))));
  router.put('/data/superadmin/masters/document-types/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateDocumentType(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/document-types/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteDocumentType(req.params.id))));

  router.get('/data/superadmin/masters/support-categories', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getSupportCategories())));
  router.post('/data/superadmin/masters/support-categories', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createSupportCategory(req.body))));
  router.put('/data/superadmin/masters/support-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateSupportCategory(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/support-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteSupportCategory(req.params.id))));

  router.get('/data/superadmin/masters/vehicle/brands', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getVehicleBrands())));
  router.post('/data/superadmin/masters/vehicle/brands', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createVehicleBrand(req.body))));
  router.put('/data/superadmin/masters/vehicle/brands/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateVehicleBrand(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/vehicle/brands/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteVehicleBrand(req.params.id))));

  router.get('/data/superadmin/masters/vehicle/models', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getVehicleModels())));
  router.post('/data/superadmin/masters/vehicle/models', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createVehicleModel(req.body))));
  router.put('/data/superadmin/masters/vehicle/models/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateVehicleModel(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/vehicle/models/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteVehicleModel(req.params.id))));

  router.get('/data/superadmin/masters/offer-categories', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getOfferCategories())));
  router.post('/data/superadmin/masters/offer-categories', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createOfferCategory(req.body))));
  router.put('/data/superadmin/masters/offer-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateOfferCategory(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/offer-categories/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteOfferCategory(req.params.id))));

  router.get('/data/superadmin/masters/commissions', asyncHandler(async (_req, res) => res.json(await adminStationsChargersService.getCommissions())));
  router.post('/data/superadmin/masters/commissions', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.createCommission(req.body))));
  router.put('/data/superadmin/masters/commissions/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.updateCommission(req.params.id, req.body))));
  router.delete('/data/superadmin/masters/commissions/:id', asyncHandler(async (req, res) => res.json(await adminStationsChargersService.deleteCommission(req.params.id))));

  router.get('/data/superadmin/website/queries', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getWebsiteQueries())));
  router.put('/data/superadmin/website/queries/:id/resolve', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.resolveWebsiteQuery(req))));
  router.delete('/data/superadmin/website/queries/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deleteWebsiteQuery(req))));
  router.get('/data/superadmin/website/partner-requests', asyncHandler(async (_req, res) => res.json(await portalCrmSupportService.getPartnerRequests())));
  router.delete('/data/superadmin/website/partner-requests/:id', asyncHandler(async (req, res) => res.json(await portalCrmSupportService.deletePartnerRequest(req))));

  return router;
}
