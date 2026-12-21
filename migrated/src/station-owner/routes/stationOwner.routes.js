import express from 'express';
import { validateSchema } from '../../common/middleware/validate.js';
import { asyncHandler } from '../../common/http/routeUtils.js';

export function createStationOwnerRouter(container) {
  const router = express.Router();
  const { stationOwnerService } = container;

  // Match Fastify stationOwner/routes.ts ({ message }) and AdminDataApi bindRoute error shapes
  router.use(['/api/station-owner', '/api/settlements'], (_req, res, next) => {
    res.locals.errorEnvelopeMode = 'messageOnly';
    next();
  });
  router.use('/data/station-owner', (_req, res, next) => {
    res.locals.errorEnvelopeMode = 'admin';
    next();
  });

  // Auth & Settings & Activity Logs
  router.get('/api/station-owner/auth/profile', asyncHandler(async (req, res) => res.json(await stationOwnerService.getAuthProfile(req))));
  router.get('/api/station-owner/settings/activity-logs', asyncHandler(async (req, res) => res.json(await stationOwnerService.getActivityLogs(req))));
  router.get('/api/station-owner/settings/devices', asyncHandler(async (req, res) => res.json(await stationOwnerService.getDevices(req))));
  router.delete('/api/station-owner/settings/devices/:deviceId', asyncHandler(async (_req, res) => res.json(stationOwnerService.revokeDevice())));
  router.get('/api/station-owner/settings/profile', asyncHandler(async (req, res) => res.json(await stationOwnerService.getProfile(req))));
  router.get('/api/station-owner/profile', asyncHandler(async (req, res) => res.json(await stationOwnerService.getProfile(req))));
  router.put('/api/station-owner/settings/profile', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateProfile(req))));
  router.post('/api/station-owner/settings/change-password', asyncHandler(async (req, res) => res.json(await stationOwnerService.changePassword(req))));

  // Dashboard & Live Sessions
  router.get('/api/station-owner/dashboard/stats', asyncHandler(async (req, res) => res.json(await stationOwnerService.getDashboardStats(req))));
  router.get('/api/station-owner/dashboard/customer-visits', asyncHandler(async (req, res) => res.json(await stationOwnerService.getCustomerVisits(req))));
  router.get('/api/station-owner/ev-users', asyncHandler(async (req, res) => res.json(await stationOwnerService.getEvUsers(req))));
  router.get('/api/station-owner/dashboard/charger-performance', asyncHandler(async (req, res) => res.json(await stationOwnerService.getChargerPerformance(req))));
  router.get('/api/station-owner/dashboard/recent-activity', asyncHandler(async (req, res) => res.json(await stationOwnerService.getRecentActivity(req))));
  router.get('/api/station-owner/dashboard/live-sessions', asyncHandler(async (req, res) => res.json(await stationOwnerService.getLiveSessions(req))));
  router.get('/api/station-owner/live-sessions', asyncHandler(async (req, res) => res.json(await stationOwnerService.getLiveSessions(req))));

  // Live session control
  router.post('/api/station-owner/sessions/:id/stop', asyncHandler(async (req, res) => res.json(await stationOwnerService.stopLiveSession(req.params.id, req.body || {}))));
  router.post('/api/station-owner/live-sessions/:id/stop', asyncHandler(async (req, res) => res.json(await stationOwnerService.stopLiveSession(req.params.id, req.body || {}))));
  router.post('/api/station-owner/live-sessions/:id/start', asyncHandler(async (req, res) => res.json(await stationOwnerService.startLiveSession(req.params.id, req.body || {}))));
  router.post('/api/station-owner/live-sessions/report-issue', asyncHandler(async (req, res) => res.json(stationOwnerService.reportLiveSessionIssue(req.body || {}))));

  // Stations & Requests (preserves source bug: ReferenceError "request is not defined")
  router.get('/api/station-owner/stations/requests', (_req, res) => {
    try {
      throw new ReferenceError('request is not defined');
    } catch (error) {
      return res.status(500).json({ message: error.message });
    }
  });
  router.post('/api/station-owner/stations/request', asyncHandler(async (req, res) => res.json(await stationOwnerService.requestStation(req))));
  router.post('/api/station-owner/requests/station', asyncHandler(async (req, res) => res.json(await stationOwnerService.requestStation(req))));
  router.get('/api/station-owner/stations', asyncHandler(async (req, res) => res.json(await stationOwnerService.getStations(req))));

  // Chargers & Requests
  router.get('/api/station-owner/chargers/requests', asyncHandler(async (req, res) => res.json(await stationOwnerService.getChargerRequests(req))));
  router.post('/api/station-owner/chargers/request', asyncHandler(async (req, res) => res.json(await stationOwnerService.requestCharger(req))));
  router.post('/api/station-owner/chargers/:id/status', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateChargerStatus(req.params.id, req.body || {}))));
  router.get('/api/station-owner/chargers/:id/details', asyncHandler(async (req, res) => res.json(await stationOwnerService.getChargerDetails(req.params.id, req.query?.gunId))));
  router.put('/api/station-owner/chargers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateCharger(req.params.id, req.query?.gunId, req.body || {}))));
  router.put('/data/station-owner/chargers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateCharger(req.params.id, req.query?.gunId, req.body || {}))));
  router.get('/api/station-owner/chargers', asyncHandler(async (req, res) => res.json(await stationOwnerService.getChargers(req))));
  router.post('/api/station-owner/chargers', asyncHandler(async (req, res) => res.json(await stationOwnerService.createChargerDirect(req.body || {}))));

  // Bookings
  router.post(
    '/api/station-owner/bookings/reschedule',
    validateSchema({
      body: {
        type: 'object',
        required: ['bookingId', 'selectedDate', 'selectedSlot'],
        properties: {
          bookingId: { type: 'string' },
          selectedDate: { type: 'string' },
          selectedSlot: { type: 'string' },
          reason: { type: 'string' },
          remarks: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await stationOwnerService.rescheduleBookingByBody(req.body || {}))),
  );
  router.get('/api/station-owner/bookings/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.getBookingById(req.params.id))));
  router.post('/api/station-owner/bookings/:id/cancel', asyncHandler(async (req, res) => res.json(await stationOwnerService.cancelBooking(req.params.id, req.body || {}))));
  router.post('/api/station-owner/bookings/:id/reschedule', asyncHandler(async (req, res) => res.json(await stationOwnerService.rescheduleBooking(req.params.id, req.body || {}))));
  router.get('/api/station-owner/bookings', asyncHandler(async (req, res) => res.json(await stationOwnerService.getBookings(req))));

  // Settlements (/api/settlements/* and /api/station-owner/settlements/*)
  router.get('/api/settlements/my', asyncHandler(async (req, res) => res.json(await stationOwnerService.getMySettlements(req))));
  const handleSettlementRequest = async (req, res, forcedRole) => {
    try {
      return res.json(await stationOwnerService.requestPartnerSettlement(req, forcedRole));
    } catch (err) {
      const sc = err?.statusCode || 500;
      if (sc === 400 || sc === 401 || sc === 403) {
        return res.status(sc).json({ message: err.message });
      }
      return res.status(500).json({ message: 'Failed to submit settlement request. Please try again.' });
    }
  };
  router.post('/api/settlements/request', asyncHandler(async (req, res) => handleSettlementRequest(req, res, undefined)));
  router.post('/api/settlements/:id/raise-issue', asyncHandler(async (req, res) => res.json(await stationOwnerService.raiseSettlementIssue(req, req.params.id, req.body || {}))));
  router.get('/api/settlements/bank', asyncHandler(async (req, res) => res.json(await stationOwnerService.getSettlementBank(req))));
  router.put('/api/settlements/bank', asyncHandler(async (req, res) => {
    try {
      return res.json(await stationOwnerService.updateSettlementBank(req));
    } catch (err) {
      const sc = err?.statusCode || 500;
      if (sc === 400 || sc === 401 || sc === 403) {
        return res.status(sc).json({ message: err.message });
      }
      return res.status(500).json({ message: 'Failed to update bank details.' });
    }
  }));

  router.post('/api/station-owner/settlements/request', asyncHandler(async (req, res) => handleSettlementRequest(req, res, 'STATION_OWNER')));
  router.post('/api/station-owner/settlements/:id/raise-issue', asyncHandler(async (req, res) => res.json(await stationOwnerService.raiseSettlementIssue(req, req.params.id, req.body || {}))));
  router.get('/api/station-owner/settlements/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.getSettlementById(req, req.params.id))));
  router.get('/api/station-owner/settlements', asyncHandler(async (req, res) => res.json(await stationOwnerService.getStationOwnerSettlements(req))));

  // Reports, Support, Notifications, Marketing Offers
  router.get('/api/station-owner/reports/generate', asyncHandler(async (req, res) => res.json(await stationOwnerService.generateReport(req))));
  router.post('/api/station-owner/support/ticket', asyncHandler(async (req, res) => res.json(await stationOwnerService.createSupportTicket(req.body || {}))));
  router.post('/api/station-owner/maintenance/request', asyncHandler(async (req, res) => res.json(await stationOwnerService.createMaintenanceRequest(req.body || {}))));
  router.get('/api/station-owner/support/tickets', asyncHandler(async (req, res) => res.json(await stationOwnerService.getSupportTickets(req))));
  router.get('/api/station-owner/notifications', asyncHandler(async (req, res) => res.json(await stationOwnerService.getNotifications(req))));
  router.post('/api/station-owner/notifications/read-all', asyncHandler(async (req, res) => res.json(await stationOwnerService.markAllNotificationsRead(req.body || {}))));
  router.post('/api/station-owner/notifications/:id/dismiss', asyncHandler(async (req, res) => res.json(await stationOwnerService.dismissNotification(req.params.id))));

  router.get('/api/station-owner/marketing/offers', asyncHandler(async (_req, res) => res.json(await stationOwnerService.getOffers())));
  router.post('/api/station-owner/marketing/offers', asyncHandler(async (req, res) => res.json(await stationOwnerService.createOffer(req.body || {}))));
  router.put('/api/station-owner/marketing/offers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateOffer(req.params.id, req.body || {}))));
  router.patch('/api/station-owner/marketing/offers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateOffer(req.params.id, req.body || {}))));
  router.delete('/api/station-owner/marketing/offers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.deleteOffer(req.params.id))));

  // /data/station-owner/* compatibility endpoints (from AdminDataApi)
  router.get('/data/station-owner/dashboard/stats', asyncHandler(async (req, res) => res.json(await stationOwnerService.getDataStationOwnerDashboardStats(req))));
  router.get('/data/station-owner/dashboard/live-sessions', asyncHandler(async (req, res) => res.json(await stationOwnerService.getDataStationOwnerLiveSessions(req))));
  router.get('/data/station-owner/notifications', asyncHandler(async (req, res) => res.json(await stationOwnerService.getDataStationOwnerNotifications(req))));
  router.post('/data/station-owner/settlements/request', asyncHandler(async (_req, res) => res.json(stationOwnerService.requestDataSettlement())));
  router.post('/data/station-owner/marketing/offers', asyncHandler(async (req, res) => res.json(await stationOwnerService.createDataStationOwnerOffer(req.body || {}))));
  router.put('/data/station-owner/marketing/offers/:id', asyncHandler(async (req, res) => res.json(await stationOwnerService.updateDataStationOwnerOffer(req.params.id, req.body || {}))));

  return router;
}
