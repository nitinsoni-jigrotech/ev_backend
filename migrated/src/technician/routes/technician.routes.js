import express from 'express';
import { validateSchema } from '../../common/middleware/validate.js';
import { asyncHandler } from '../../common/http/routeUtils.js';

export function createTechnicianRouter(container) {
  const router = express.Router();
  const { technicianService } = container;

  // Match Fastify technician/routes.ts ({ message }) error envelope
  router.use('/api/technician', (_req, res, next) => {
    res.locals.errorEnvelopeMode = 'messageOnly';
    next();
  });

  // Profile, Password, Activity Logs & Devices
  router.get('/api/technician/settings/profile', asyncHandler(async (req, res) => res.json(await technicianService.getProfile(req))));
  router.put('/api/technician/settings/profile', asyncHandler(async (req, res) => res.json(await technicianService.updateProfile(req))));
  router.post('/api/technician/settings/change-password', asyncHandler(async (req, res) => res.json(await technicianService.changePassword(req))));
  router.get('/api/technician/settings/activity-logs', asyncHandler(async (req, res) => res.json(await technicianService.getActivityLogs(req))));
  router.get('/api/technician/settings/devices', asyncHandler(async (req, res) => res.json(technicianService.getDevices(req))));
  router.delete('/api/technician/settings/devices/:deviceId', asyncHandler(async (_req, res) => res.json(technicianService.revokeDevice())));

  // Superadmin Activity Logs for Technicians & Admins (registered in technician/routes.ts:399,581)
  router.get('/data/superadmin/users/technicians/:id/activity-logs', asyncHandler(async (req, res) => res.json(await technicianService.getSuperadminTechnicianActivityLogs(req.params.id))));
  router.get('/data/superadmin/users/admins/:id/activity-logs', asyncHandler(async (req, res) => res.json(await technicianService.getSuperadminAdminActivityLogs(req.params.id))));

  // Stations & Dashboard
  router.get('/api/technician/stations/:id', asyncHandler(async (req, res) => res.json(await technicianService.getStationById(req, req.params.id))));
  router.get('/api/technician/stations', asyncHandler(async (req, res) => res.json(await technicianService.getStations(req))));
  router.get('/api/technician/dashboard-stats', asyncHandler(async (req, res) => res.json(await technicianService.getDashboardStats(req))));

  // Faults, History & Checklists
  router.post('/api/technician/faults/action', asyncHandler(async (req, res) => res.json(await technicianService.performFaultAction(req))));
  router.post('/api/technician/faults/escalate', asyncHandler(async (req, res) => res.json(await technicianService.escalateFault(req.body?.id || req.body?.faultId, req.body || {}, { fromBody: true }))));
  router.post('/api/technician/faults/:id/accept', asyncHandler(async (req, res) => res.json(await technicianService.acceptFault(req.params.id))));
  router.post('/api/technician/faults/:id/complete', asyncHandler(async (req, res) => res.json(await technicianService.completeFault(req, req.params.id, { resolveMode: false }))));
  router.post('/api/technician/faults/:id/resolve', asyncHandler(async (req, res) => res.json(await technicianService.completeFault(req, req.params.id, { resolveMode: true }))));
  router.post('/api/technician/faults/:id/escalate', asyncHandler(async (req, res) => res.json(await technicianService.escalateFault(req.params.id, req.body || {}, { fromBody: false }))));
  router.get('/api/technician/faults/:id', asyncHandler(async (req, res) => res.json(await technicianService.getHistoryById(req.params.id))));
  router.get('/api/technician/faults', asyncHandler(async (req, res) => res.json(await technicianService.getFaults(req))));

  router.post(
    '/api/technician/checklist',
    validateSchema({
      body: {
        type: 'object',
        properties: {
          faultId: { type: 'string' },
          technicianId: { type: 'string' },
          items: { type: 'array', items: { type: 'string' } },
          technicianRemarks: { type: 'string' },
          photos: { type: 'array', items: { type: 'string' } },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      try {
        return res.json(await technicianService.submitChecklist(req.body || {}));
      } catch (err) {
        if (err?.statusCode === 400) return res.status(400).json({ message: err.message });
        throw err;
      }
    }),
  );
  router.post('/api/technician/reports', asyncHandler(async (req, res) => res.json(await technicianService.submitServiceReport(req))));

  // Inventory, History, Support & Notifications
  router.get('/api/technician/inventory', asyncHandler(async (req, res) => res.json(await technicianService.getInventory(req))));
  router.post('/api/technician/inventory/request', asyncHandler(async (req, res) => {
    try {
      return res.json(await technicianService.requestInventoryRestock(req));
    } catch (err) {
      if (err?.statusCode === 400) return res.status(400).json({ message: err.message });
      throw err;
    }
  }));
  router.post('/api/technician/inventory/usage', asyncHandler(async (req, res) => res.json(await technicianService.logInventoryUsage(req))));

  router.get('/api/technician/history/:id', asyncHandler(async (req, res) => res.json(await technicianService.getHistoryById(req.params.id))));
  router.get('/api/technician/history', asyncHandler(async (req, res) => res.json(await technicianService.getHistory(req))));

  router.get('/api/technician/support', asyncHandler(async (req, res) => res.json(await technicianService.getSupportTickets(req))));
  router.post('/api/technician/support', asyncHandler(async (req, res) => res.json(await technicianService.createSupportTicket(req))));

  router.post('/api/technician/notifications/read-all', asyncHandler(async (req, res) => res.json(await technicianService.markAllNotificationsRead(req))));
  router.post('/api/technician/notifications/:id/dismiss', asyncHandler(async (req, res) => res.json(await technicianService.dismissNotification(req, req.params.id))));
  router.get('/api/technician/notifications', asyncHandler(async (req, res) => res.json(await technicianService.getNotifications(req))));

  return router;
}
