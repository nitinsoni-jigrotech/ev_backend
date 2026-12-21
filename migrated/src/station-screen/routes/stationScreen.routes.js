import express from 'express';
import { asyncHandler } from '../../common/http/routeUtils.js';

export function createStationScreenRouter(container) {
  const router = express.Router();
  const { stationScreenService } = container;

  router.get(
    '/api/station-screen/:station_id/status',
    asyncHandler(async (req, res) => {
      const result = await stationScreenService.getStationScreenStatus(req.params.station_id, req.query || {});
      return res.json(result);
    }),
  );

  router.get(
    '/api/station-screen/:station_id/full-details',
    asyncHandler(async (req, res) => {
      const result = await stationScreenService.getStationScreenFullDetails(req.params.station_id);
      return res.json(result);
    }),
  );

  return router;
}
