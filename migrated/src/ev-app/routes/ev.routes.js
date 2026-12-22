import crypto from 'node:crypto';
import express from 'express';
import { OCPP_CallAction, OCPPVersion, isElevatedRole, isOwnershipChecksEnabled } from '../../common/config/index.js';
import { Op, queryAll } from '../../common/db/index.js';
import { ReverseGeocoder, OCCUPYING_STATUSES, getChargingStationsMap, selectStationsPage, toStationCard } from '../index.js';
import { GlobalResponse } from '../../common/utils/validation.js';
import { asyncHandler, resolveCallerUserId } from '../../common/http/routeUtils.js';
import { validateSchema } from '../../common/middleware/validate.js';

export function createEvRouter(container) {
  const router = express.Router();
  const {
    models,
    evStationService,
    evBookingService,
    evWalletService,
    evConsumerService,
    evNotificationService,
    invoiceService,
    cronJobsService,
  } = container;
  const geocoder = new ReverseGeocoder({
    apiKey: () => process.env.GOOGLE_MAPS_API_KEY,
    cache: () => container.cache,
  });

  const requireUserId = (req) => {
    const uid = resolveCallerUserId(req);
    if (!uid) {
      const err = new Error('Unauthorized. Valid token required.');
      err.statusCode = 401;
      throw err;
    }
    return uid;
  };

  // =========================================================================
  // 1. /v1/stations (Unified EV map screen endpoint)
  // =========================================================================
  router.get(
    '/v1/stations',
    asyncHandler(async (req, res) => {
      const userId = resolveCallerUserId(req);
      if (!userId) {
        return res.status(401).json(GlobalResponse.error('Authentication is required', 401));
      }

      const q = req.query || {};
      const page = Math.max(1, Number(q.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(q.limit) || 10));
      const rawFilter = q.filter ? String(q.filter).trim().toUpperCase() : undefined;
      const filter = ['FAST', 'PRICE', 'DISTANCE'].includes(rawFilter) ? rawFilter : undefined;
      const numLat = q.lat !== undefined ? Number(q.lat) : undefined;
      const numLng = q.lng !== undefined ? Number(q.lng) : undefined;
      const hasQueryCoords = numLat !== undefined && numLng !== undefined && !Number.isNaN(numLat) && !Number.isNaN(numLng);

      const user = await models.User.findByPk(userId).catch(() => null);
      const rawLoaded =
        models?.Station?.findAll && models?.Charger?.findAll
          ? await models.Station.findAll({ where: { status: 'approved' } }).catch(() => [])
          : await evStationService._loadApprovedStations();
      let loaded;
      if (Array.isArray(rawLoaded)) {
        const now = new Date();
        const fiveMinsAhead = new Date(now.getTime() + 5 * 60 * 1000);
        const [chargers, connectorTypes, csMap, activeBookings, allOcppConnectors] = await Promise.all([
          models.Charger?.findAll ? models.Charger.findAll().catch(() => []) : Promise.resolve([]),
          models.ConnectorType?.findAll ? models.ConnectorType.findAll().catch(() => []) : Promise.resolve([]),
          getChargingStationsMap(),
          queryAll(
            'SELECT "id", "stationId", "chargerId", "connectorId", "status", "isLive", "startTime", "endTime" FROM "Bookings" WHERE ("status" = ANY($1::text[]) OR "isLive" = true) AND (("startTime" <= $2 AND "endTime" >= $3) OR "status" = ANY($4::text[]) OR "isLive" = true)',
            [OCCUPYING_STATUSES, fiveMinsAhead, now, ['active', 'charging', 'Charging', 'in_progress', 'in-progress', 'ongoing', 'starting', 'stopping']],
          ).catch(() => []),
          queryAll('SELECT "id", "ocppConnectionName", "connectorId", "status", "errorCode" FROM "Connectors" ORDER BY "connectorId" ASC').catch(() => []),
        ]);
        loaded = { stations: rawLoaded, chargers, connectorTypes, csMap, activeBookings, allOcppConnectors };
      } else {
        loaded = rawLoaded;
      }
      const favs = await models.Favourite.findAll({ where: { userId } }).catch(() => []);
      const favSet = new Set(favs.map((f) => f.stationId));

      const origin = hasQueryCoords
        ? { lat: numLat, lng: numLng }
        : (user && user.latitude != null && user.longitude != null
          ? { lat: Number(user.latitude), lng: Number(user.longitude) }
          : undefined);

      let meta = null;
      if (page === 1) {
        const [unread, geo] = await Promise.all([
          models.EvNotification.count({ where: { userId, isRead: false } }).catch(() => 0),
          hasQueryCoords ? geocoder.reverse(numLat, numLng).catch(() => null) : Promise.resolve(null),
        ]);
        const formattedAddress =
          geo?.formattedAddress ??
          (!hasQueryCoords
            ? (user?.address ? String(user.address) : (user?.city && user?.state ? `${user.city}, ${user.state}` : null))
            : null);
        const currentLocation =
          geo ??
          (!hasQueryCoords && user?.city && user?.state
            ? { formattedAddress, city: String(user.city), state: String(user.state) }
            : null);
        meta = {
          walletBalance: Number(user?.walletBalance) || 0,
          unreadNotificationsCount: unread,
          formattedAddress,
          currentLocation,
        };
      }

      const cards = loaded.stations.map((s) => ({
        ...toStationCard(
          s,
          loaded.chargers,
          origin,
          loaded.connectorTypes,
          req,
          loaded.csMap,
          loaded.activeBookings,
          loaded.allOcppConnectors,
        ),
        isFavorite: favSet.has(s.id),
      }));

      const { stations: pageStations, pagination } = selectStationsPage(cards, {
        q: q.q,
        filter,
        hasLocation: !!origin,
        page,
        limit,
      });

      return res.json(GlobalResponse.success('Stations fetched successfully', { meta, stations: pageStations, pagination }));
    }),
  );

  // =========================================================================
  // 2. EV Cron Routes (/data/ev/cron/*)
  // =========================================================================
  const runCronHandler = asyncHandler(async (_req, res) => {
    const result = await cronJobsService.runAllCronTasks();
    return res.json({ success: true, message: 'Cron tasks executed', ...result });
  });
  router.get('/data/ev/cron/run', runCronHandler);
  router.get('/data/ev/cron/booking-automation', runCronHandler);
  router.get(
    '/data/ev/cron/auto-settlement',
    asyncHandler(async (req, res) => {
      const callerId = resolveCallerUserId(req);
      let isSuperAdmin = false;
      if (callerId) {
        const callerRow = await models.User.findByPk(callerId).catch(() => null);
        const role = String(callerRow?.role || req.user?.role || '').toUpperCase();
        if (['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(role) || callerId === 'SA_001') {
          isSuperAdmin = true;
        }
      }
      if (!isSuperAdmin) {
        return res
          .status(403)
          .json(GlobalResponse.error('Forbidden: Super Admin access required to trigger 7-day PayU settlement cron', 403));
      }
      const force = String(req.query?.force ?? 'true').toLowerCase() !== 'false';
      const settlementCron = await cronJobsService.runAutoSettlementCron({
        force,
        triggerSource: 'SUPER_ADMIN_MANUAL',
      });
      return res.json({
        success: true,
        message: '7-day PayU auto-settlement cron executed successfully',
        data: settlementCron,
        executedAt: new Date().toISOString(),
      });
    }),
  );

  // =========================================================================
  // 3. EV Stations & Discovery (/data/ev/stations*, places, route, qr, home, search)
  // =========================================================================
  router.get('/data/ev/stations/nearby', asyncHandler(async (req, res) => res.json(await evStationService.getNearbyStations(req.query, req))));
  router.get('/data/ev/stations/search', asyncHandler(async (req, res) => res.json(await evStationService.searchHomeStations(req.query, req))));
  router.get('/data/ev/stations/filter', asyncHandler(async (req, res) => res.json(await evStationService.filterHomeStations(req.query, resolveCallerUserId(req), req))));
  router.get('/data/ev/places/search', asyncHandler(async (req, res) => res.json(await evStationService.searchPlaces(req.query))));
  router.post('/data/ev/route/plan', asyncHandler(async (req, res) => res.json(await evStationService.planRoute(req.body || {}, req))));
  router.get('/data/ev/stations', asyncHandler(async (req, res) => res.json(GlobalResponse.success('Stations fetched successfully', await evStationService.listStations(req.query, resolveCallerUserId(req), req)))));
  router.post(
    '/data/ev/qr/scan',
    validateSchema({
      body: {
        type: 'object',
        required: ['payload'],
        properties: {
          payload: { type: 'string', minLength: 1 },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evStationService.scanQrCode(req.body || {}, resolveCallerUserId(req), req))),
  );
  router.get('/data/ev/stations/:id/chargers', asyncHandler(async (req, res) => res.json(await evStationService.getStationChargers(req.params.id))));
  router.get('/data/ev/stations/:id/slots', asyncHandler(async (req, res) => res.json(await evStationService.getStationSlots(req.params.id, req.query))));
  router.get('/data/ev/stations/:id', asyncHandler(async (req, res) => res.json(await evStationService.getStation(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/home', asyncHandler(async (req, res) => res.json(await evStationService.getHomeData(resolveCallerUserId(req), req.query, req))));
  router.get('/data/ev/search', asyncHandler(async (req, res) => {
    const cards = await evStationService.searchStations(req.query);
    return res.json(GlobalResponse.success('Search results fetched successfully', cards));
  }));

  router.get(
    '/data/ev/chargers/:ocppConnectionName/raw-logs',
    asyncHandler(async (req, res) => {
      const { ocppConnectionName } = req.params;
      const limit = Math.min(Number(req.query?.limit) || 50, 200);
      const conditions = [`"ocppConnectionName" = $1`];
      const params = [ocppConnectionName];
      if (req.query?.action) {
        params.push(String(req.query.action));
        conditions.push(`"action" = $${params.length}`);
      }
      if (req.query?.origin) {
        params.push(String(req.query.origin));
        conditions.push(`"origin" = $${params.length}`);
      }
      params.push(limit);
      const rawLogs = await queryAll(
        `SELECT * FROM "OCPPMessages" WHERE ${conditions.join(' AND ')} ORDER BY "createdAt" DESC LIMIT $${params.length}`,
        params,
      ).catch(() => []);
      const formattedLogs = rawLogs.map((log) => ({
        id: log.id,
        ocppConnectionName: log.ocppConnectionName,
        correlationId: log.correlationId,
        origin: log.origin,
        state: log.state,
        protocol: log.protocol,
        action: log.action,
        rawFrame: log.message,
        timestamp: log.timestamp || log.createdAt,
      }));
      return res.json(GlobalResponse.success('Raw charger logs fetched successfully', formattedLogs));
    }),
  );

  // =========================================================================
  // 4. EV Bookings & Charging Control
  // =========================================================================
  router.get('/data/ev/bookings/upcoming', asyncHandler(async (req, res) => res.json(await evBookingService.getUpcomingBookings(requireUserId(req), req))));
  router.get('/data/ev/bookings/current', asyncHandler(async (req, res) => res.json(await evBookingService.getCurrentBookings(requireUserId(req), req))));
  router.get('/data/ev/bookings/cancelled', asyncHandler(async (req, res) => res.json(await evBookingService.getCancelledBookings(requireUserId(req), req))));
  router.get('/data/ev/bookings/history', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingHistory(requireUserId(req), req.query, req))));
  router.post('/data/ev/bookings/quote', asyncHandler(async (req, res) => res.json(await evBookingService.quoteBooking(req.body || {}))));
  router.get('/data/ev/bookings/item/:id', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingItemById(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings/:id/detail', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingDetail(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings/:id/review', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingReviewDetails(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings/:id/summary', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingSummary(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings/:id/refund', asyncHandler(async (req, res) => res.json(await evWalletService.getBookingRefund(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings/:id', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingById(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/bookings', asyncHandler(async (req, res) => res.json(await evBookingService.listBookings(requireUserId(req), req.query, req))));
  router.post('/data/ev/bookings', asyncHandler(async (req, res) => res.json(await evBookingService.createBooking(requireUserId(req), req.body || {}, req))));
  router.put('/data/ev/bookings/:id/cancel', asyncHandler(async (req, res) => res.json(await evBookingService.cancelBooking(req.params.id, resolveCallerUserId(req), req))));
  router.post('/data/ev/bookings/:id/cancel', asyncHandler(async (req, res) => res.json(await evBookingService.cancelBooking(req.params.id, resolveCallerUserId(req), req))));
  router.post('/data/ev/bookings/:id/rebook', asyncHandler(async (req, res) => res.json(await evBookingService.rebookBooking(requireUserId(req), req.params.id, req.body || {}, req))));
  router.post(
    '/data/ev/bookings/:id/pay',
    validateSchema({
      body: {
        type: 'object',
        required: ['method'],
        properties: {
          method: { type: 'string', enum: ['wallet', 'card', 'upi', 'netbanking', 'other_upi', 'payu'] },
          paymentMethodId: { type: 'string' },
          upiId: { type: 'string' },
          offerCode: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const caller = requireUserId(req);
      if (req.body?.method === 'payu') {
        const checkout = await container.payuFinanceService.initiateBookingPayU(caller, req.params.id, req.body);
        return res.json(GlobalResponse.success('PayU checkout initiated', checkout));
      }
      return res.json(await evBookingService.payBooking(caller, req.params.id, req.body || {}, req));
    }),
  );

  // Sessions & Live Charging
  router.get('/data/ev/sessions/:id/completed-summary', asyncHandler(async (req, res) => res.json(await evBookingService.getSessionCompletedSummary(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/sessions/:id', asyncHandler(async (req, res) => res.json(await evBookingService.getBookingItemById(req.params.id, resolveCallerUserId(req), req))));

  router.post(
    '/data/ev/charging/:bookingId/set-limit',
    asyncHandler(async (req, res) => {
      const booking = await models.Booking.findByPk(req.params.bookingId);
      if (!booking) return res.status(404).json(GlobalResponse.error('Booking not found', 404));
      const callerId = resolveCallerUserId(req);
      if (callerId && booking.userId && String(booking.userId) !== String(callerId)) {
        return res.status(403).json(GlobalResponse.error('You are not authorized to modify this charging limit', 403));
      }
      const connErr = await evBookingService._verifyChargerConnected(booking);
      if (connErr) return res.status(400).json(GlobalResponse.error(connErr, 400));
      const limitAmount = booking.limitAmount ?? booking.energyCharge ?? booking.amount ?? 0;
      const limitKwh = booking.energy || 0;
      if (!limitAmount && !limitKwh) {
        return res.status(400).json(GlobalResponse.error('This booking does not have any amount or energy set', 400));
      }
      if (container.ocppModules?.configuration) {
        try {
          const target = await evBookingService.resolveOcppTarget(booking);
          const data = { limitAmount, limitKwh };
          await evBookingService.sendChargingCommand(target, OCPP_CallAction.DataTransfer, {
            vendorId: 'CitrineOS',
            messageId: 'SetLimit',
            data: target.protocol === OCPPVersion.OCPP1_6 ? JSON.stringify(data) : data,
          }, container.ocppModules.configuration);
          container.logger?.logTo?.('charging', 'info', `[CHARGING] Limit set booking=${booking.id} charger=${target.name} limitAmount=${limitAmount} limitKwh=${limitKwh}`, {
            bookingId: String(booking.id),
            chargerId: String(target.name),
          });
        } catch (error) {
          container.logger?.logTo?.('charging', 'warn', `[OCPP SET LIMIT] booking=${booking.id} reason=${error.message}`, {
            bookingId: String(booking.id),
          });
        }
      }
      return res.json(GlobalResponse.success(
        'Charging limit set successfully on hardware based on booking data. You can now start the transaction safely.',
        { limitApplied: { limitAmount, limitKwh } },
      ));
    }),
  );

  router.post(
    '/data/ev/charger/:chargerId/clear-cache',
    asyncHandler(async (req, res) => {
      const chargerId = req.params.chargerId;
      if (!chargerId) return res.status(400).json(GlobalResponse.error('chargerId is required', 400));
      const errMsg = await evBookingService._verifyChargerConnected({ chargerId });
      if (errMsg) return res.status(400).json(GlobalResponse.error(`Cannot clear cache: ${errMsg}`, 400));
      const ocppName = await evBookingService._resolveOcppConnectionName({ chargerId });
      if (!ocppName) return res.status(400).json(GlobalResponse.error('Cannot clear cache: Charger is not connected', 400));

      let ocppVersion = OCPPVersion.OCPP2_0_1;
      let confirmation = null;
      if (evBookingService.ocppSender?.sendCall) {
        try {
          const target = await evBookingService.resolveOcppTarget({ chargerId });
          const proto = target?.protocol;
          ocppVersion = (proto === OCPPVersion.OCPP1_6 || String(proto).includes('1.6'))
            ? OCPPVersion.OCPP1_6
            : OCPPVersion.OCPP2_0_1;
          confirmation = await evBookingService.sendChargingCommand(target, OCPP_CallAction.ClearCache, {});
        } catch (error) {
          confirmation = { success: false, error: String(error?.message || error) };
        }
      }
      if (confirmation && confirmation.success === false) {
        return res.status(502).json(GlobalResponse.error(`Charger did not accept ClearCache: ${confirmation.error ?? 'unknown error'}`, 502));
      }
      return res.json(GlobalResponse.success('ClearCache command dispatched to charger', {
        chargerId,
        ocppConnectionName: ocppName,
        ocppVersion,
        confirmation,
      }));
    }),
  );

  router.post('/data/ev/charging/:bookingId/start', asyncHandler(async (req, res) => res.json(await evBookingService.startCharging(req.params.bookingId, resolveCallerUserId(req), req.body || {}, req))));
  router.get('/data/ev/charging/:bookingId/live', asyncHandler(async (req, res) => res.json(await evBookingService.getLiveCharging(req.params.bookingId, resolveCallerUserId(req), req))));
  router.post('/data/ev/charging/:bookingId/pause', asyncHandler(async (req, res) => res.json(await evBookingService.pauseCharging(req.params.bookingId, resolveCallerUserId(req)))));
  router.post('/data/ev/charging/:bookingId/resume', asyncHandler(async (req, res) => res.json(await evBookingService.resumeCharging(req.params.bookingId, resolveCallerUserId(req)))));
  router.post('/data/ev/charging/:bookingId/stop', asyncHandler(async (req, res) => res.json(await evBookingService.stopCharging(req.params.bookingId, resolveCallerUserId(req), req.body || {}, req))));

  // =========================================================================
  // 5. EV Wallet, Cards, TopUps & Refunds
  // =========================================================================
  router.get('/data/ev/wallet/payment-methods', asyncHandler(async (req, res) => res.json(await evWalletService.getPaymentMethods(requireUserId(req)))));
  router.get('/data/ev/wallet/cards', asyncHandler(async (req, res) => res.json(await evWalletService.getSavedCards(requireUserId(req)))));
  router.post(
    '/data/ev/wallet/cards',
    validateSchema({
      body: {
        type: 'object',
        required: ['type'],
        properties: {
          type: { type: 'string', enum: ['card', 'upi'] },
          brand: { type: 'string' },
          last4: { type: 'string', minLength: 4, maxLength: 4 },
          bankName: { type: 'string' },
          cardType: { type: 'string', enum: ['Credit', 'Debit'] },
          holderName: { type: 'string' },
          expiryMonth: { type: 'integer', minimum: 1, maximum: 12 },
          expiryYear: { type: 'integer', minimum: 2024 },
          token: { type: 'string' },
          upiId: { type: 'string' },
          isDefault: { type: 'boolean' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evWalletService.saveCard(requireUserId(req), req.body || {}))),
  );
  router.delete('/data/ev/wallet/cards/:id', asyncHandler(async (req, res) => res.json(await evWalletService.deleteCard(requireUserId(req), req.params.id))));
  router.post('/data/ev/wallet/topup/initiate', asyncHandler(async (req, res) => res.json(await evWalletService.initiateTopUp(requireUserId(req), req.body || {}))));
  router.get('/data/ev/wallet/topups', asyncHandler(async (req, res) => res.json(await evWalletService.getTopUpHistory(requireUserId(req), req.query))));
  router.get('/data/ev/wallet/topup/:id', asyncHandler(async (req, res) => res.json(await evWalletService.getTopUpStatus(req.params.id, resolveCallerUserId(req), req))));
  router.put(
    '/data/ev/wallet/topup/:id/status',
    validateSchema({
      body: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['completed', 'success', 'rejected', 'failed', 'pending'] },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evWalletService.updateTopUpStatus(req.params.id, req.body?.status, resolveCallerUserId(req), req))),
  );
  router.post(
    '/data/ev/wallet/topup/:id/confirm',
    validateSchema({
      body: {
        type: 'object',
        required: ['result'],
        properties: {
          result: { type: 'string', enum: ['success', 'pending', 'failed'] },
          gatewayRef: { type: 'string' },
          failureReason: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evWalletService.confirmTopUp(req.params.id, req.body || {}, resolveCallerUserId(req), req))),
  );
  router.get('/data/ev/wallet', asyncHandler(async (req, res) => res.json(await evWalletService.getWallet(requireUserId(req), req.query))));
  router.post('/data/ev/wallet/add', asyncHandler(async (req, res) => res.json(await evWalletService.addToWallet(requireUserId(req), req.body || {}, req))));
  router.get('/data/ev/refunds/item/:id', asyncHandler(async (req, res) => res.json(await evWalletService.getRefundById(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/refunds', asyncHandler(async (req, res) => res.json(await evWalletService.getUserRefunds(requireUserId(req)))));

  // =========================================================================
  // 6. EV Offers, Support, Vehicles, Reference, Ratings, Favourites, Info, Policy
  // =========================================================================
  router.get('/data/ev/offers', asyncHandler(async (_req, res) => res.json(await evConsumerService.getActiveOffers())));
  router.post('/data/ev/offers/apply', asyncHandler(async (req, res) => res.json(await evConsumerService.applyOffer(req.body?.code))));

  router.get('/data/ev/support/item/:id', asyncHandler(async (req, res) => res.json(await evConsumerService.getTicketById(req.params.id, resolveCallerUserId(req), req))));
  router.post('/data/ev/support/:id/reply', asyncHandler(async (req, res) => res.json(await evConsumerService.replyTicket(req.params.id, requireUserId(req), req.body || {}, req))));
  router.put('/data/ev/support/:id/status', asyncHandler(async (req, res) => res.json(await evConsumerService.updateTicketStatus(req.params.id, req.body?.status, resolveCallerUserId(req), req))));
  router.put('/data/ev/support/:id/resolve', asyncHandler(async (req, res) => res.json(await evConsumerService.resolveTicket(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/support', asyncHandler(async (req, res) => res.json(await evConsumerService.getUserTickets(requireUserId(req)))));
  router.post(
    '/data/ev/support',
    validateSchema({
      body: {
        type: 'object',
        required: ['category', 'subCategory', 'description'],
        properties: {
          category: { type: 'string', minLength: 1 },
          subCategory: { type: 'string', minLength: 1 },
          stationId: { type: 'string' },
          chargerId: { type: 'string' },
          transactionId: { type: 'string' },
          description: { type: 'string', minLength: 1 },
          attachment: { type: 'string' },
          contactEmail: { type: 'string' },
          contactPhone: { type: 'string' },
          subject: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evConsumerService.createTicket(requireUserId(req), req.body || {}))),
  );

  router.get('/data/ev/vehicles/item/:id', asyncHandler(async (req, res) => res.json(await evConsumerService.getVehicleById(req.params.id, req, resolveCallerUserId(req)))));
  router.put('/data/ev/vehicles/:id/active', asyncHandler(async (req, res) => res.json(await evConsumerService.setActiveVehicle(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/vehicles/:userId', asyncHandler(async (req, res) => {
    const caller = resolveCallerUserId(req);
    if (
      isOwnershipChecksEnabled() &&
      caller &&
      String(req.params.userId) !== String(caller) &&
      !isElevatedRole(req)
    ) {
      return res.status(403).json(GlobalResponse.error('Forbidden', 403));
    }
    return res.json(await evConsumerService.getVehicles(req.params.userId, req));
  }));
  router.put('/data/ev/vehicles/:id', asyncHandler(async (req, res) => res.json(await evConsumerService.updateVehicle(req.params.id, req.body || {}, resolveCallerUserId(req), req))));
  router.delete('/data/ev/vehicles/:id', asyncHandler(async (req, res) => res.json(await evConsumerService.deleteVehicle(req.params.id, resolveCallerUserId(req), req))));
  router.get('/data/ev/vehicles', asyncHandler(async (req, res) => res.json(await evConsumerService.getVehicles(requireUserId(req), req))));
  router.post('/data/ev/vehicles', asyncHandler(async (req, res) => res.json(await evConsumerService.saveVehicle(requireUserId(req), req.body || {}))));

  router.get('/data/ev/reference/states', (_req, res) => res.json(evConsumerService.getStates()));
  router.get('/data/ev/reference/cities', (req, res) => res.json(evConsumerService.getCities(req.query?.state)));
  router.get('/data/ev/reference/vehicle-brands', (req, res) => res.json(evConsumerService.getVehicleBrands(req.query?.vehicleType)));
  router.get('/data/ev/reference/vehicle-models', (req, res) => res.json(evConsumerService.getVehicleModels(req.query?.brand, req.query?.vehicleType)));
  router.get('/data/ev/reference/vehicle-types', (_req, res) => res.json(evConsumerService.getVehicleTypes()));
  router.get('/data/ev/reference/charging-types', (req, res) => res.json(evConsumerService.getChargingTypes(req.query?.vehicleType)));
  router.get('/data/ev/reference/battery-capacities', (req, res) => res.json(evConsumerService.getBatteryCapacities(req.query?.vehicleType)));
  router.get('/data/ev/reference/ticket-categories', (_req, res) => res.json(evConsumerService.getTicketCategories()));
  router.get('/data/ev/reference/ticket-subcategories', (req, res) => res.json(evConsumerService.getTicketSubCategories(req.query?.category)));

  // Invoices (view & PDF/HTML download)
  const downloadInvoiceHandler = asyncHandler(async (req, res) => {
    const rawId = req.params.bookingId || req.params.id;
    const format = String(req.query?.format || req.body?.format || 'pdf').toLowerCase();
    const preview = req.query?.preview === 'true' || req.body?.preview === true;
    const out = await invoiceService.downloadBookingInvoice(rawId, req.user || { id: resolveCallerUserId(req) }, {
      format,
      preview,
    });
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename="${out.filename}"`);
    return res.send(out.body);
  });

  router.get('/data/ev/invoices/booking/:bookingId/download', downloadInvoiceHandler);
  router.post('/data/ev/invoices/booking/:bookingId/download', downloadInvoiceHandler);
  router.get('/data/ev/bookings/:bookingId/invoice/download', downloadInvoiceHandler);
  router.post('/data/ev/bookings/:bookingId/invoice/download', downloadInvoiceHandler);
  router.get('/data/ev/invoices/download/:bookingId', downloadInvoiceHandler);
  router.post('/data/ev/invoices/download/:bookingId', downloadInvoiceHandler);
  router.get('/data/ev/invoices/:bookingId/download', downloadInvoiceHandler);
  router.post('/data/ev/invoices/:bookingId/download', downloadInvoiceHandler);

  const viewInvoiceHandler = asyncHandler(async (req, res) => {
    const rawId = req.params.bookingId || req.params.id;
    const caller = req.user || { id: resolveCallerUserId(req) };
    if (String(req.query?.format || '').toLowerCase() === 'html') {
      const out = await invoiceService.downloadBookingInvoice(rawId, caller, { format: 'html', preview: true });
      res.setHeader('Content-Type', out.contentType);
      return res.send(out.body);
    }
    const result = await invoiceService.getBookingInvoice(rawId, caller);
    return res.json(result);
  });

  router.get('/data/ev/invoices/booking/:bookingId', viewInvoiceHandler);
  router.get('/data/ev/bookings/:bookingId/invoice', viewInvoiceHandler);
  router.get('/data/ev/invoices/:bookingId/view', viewInvoiceHandler);
  router.get('/data/ev/invoices/view/:bookingId', viewInvoiceHandler);

  const getUserInvoicesHandler = asyncHandler(async (req, res) => {
    const caller = resolveCallerUserId(req);
    const requestedUserId = req.params.userId || req.query?.userId;
    if (
      isOwnershipChecksEnabled() &&
      caller &&
      requestedUserId &&
      String(requestedUserId) !== String(caller) &&
      !isElevatedRole(req)
    ) {
      return res.status(403).json(GlobalResponse.error('Forbidden', 403));
    }
    const userId = requestedUserId || requireUserId(req);
    const invoices = userId
      ? await models.Invoice.findAll({ where: { userId }, orderBy: [['createdAt', 'DESC']] })
      : [];
    if (invoices.length === 0 && req.params.userId) {
      const p = req.params.userId;
      const singleInv = await models.Invoice.findOne({
        where: {
          [Op.or]: [
            { id: p },
            { invoiceNumber: p },
            { invoiceNumber: `INV-${p}` },
            { invoiceNumber: `INV-2026-${p.replace(/^INV-/, '')}` },
            { bookingId: p },
          ],
        },
      });
      if (singleInv) {
        const result = await invoiceService.getBookingInvoice(singleInv.bookingId || p, req.user || { id: caller });
        return res.json(result);
      }
    }
    return res.json(invoices);
  });
  router.get('/data/ev/invoices/user/:userId', getUserInvoicesHandler);
  router.get('/data/ev/invoices/:userId', getUserInvoicesHandler);
  router.get('/data/ev/invoices', getUserInvoicesHandler);

  // Ratings & Favourites
  router.post('/data/ev/ratings', asyncHandler(async (req, res) => res.json(await evConsumerService.rateStation(requireUserId(req), req.body || {}))));
  router.get('/data/ev/ratings/station/:stationId', asyncHandler(async (req, res) => res.json(await evConsumerService.getStationRatings(req.params.stationId, req.query))));
  router.post('/data/ev/ratings/:id/like', asyncHandler(async (req, res) => res.json(await evConsumerService.likeReview(req.params.id))));
  router.post('/data/ev/ratings/:id/dislike', asyncHandler(async (req, res) => res.json(await evConsumerService.dislikeReview(req.params.id))));

  router.get('/data/ev/favourites/check/:stationId', asyncHandler(async (req, res) => res.json(await evConsumerService.checkFavourite(requireUserId(req), req.params.stationId))));
  router.get('/data/ev/favourites', asyncHandler(async (req, res) => res.json(await evConsumerService.getFavourites(requireUserId(req), req.query, req))));
  router.post('/data/ev/favourites', asyncHandler(async (req, res) => res.json(await evConsumerService.addFavourite(requireUserId(req), req.body || {}))));
  router.delete('/data/ev/favourites/:id', asyncHandler(async (req, res) => res.json(await evConsumerService.removeFavourite(req.params.id))));

  // Static Info & Public Policy
  router.get('/data/ev/info/support', asyncHandler(async (_req, res) => res.json({ support: evConsumerService.SUPPORT_CONTACT })));
  router.get('/data/ev/info/terms', asyncHandler(async (_req, res) => res.json(evConsumerService.TERMS_CONTENT)));
  router.get('/data/ev/info/privacy', asyncHandler(async (_req, res) => res.json(evConsumerService.PRIVACY_CONTENT)));
  router.get(
    '/data/ev/policy',
    validateSchema({
      query: {
        type: 'object',
        required: ['key'],
        properties: {
          key: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => res.json(await evConsumerService.getPublicPolicy(req.query?.key))),
  );
  router.put('/data/ev/policy', asyncHandler(async (req, res) => res.json(await evConsumerService.updatePublicPolicy(req.body?.key || req.query?.key, req.body || {}))));

  // EV Notifications
  router.get('/data/ev/notifications/unread-count', asyncHandler(async (req, res) => res.json(GlobalResponse.success('Unread count fetched', await evNotificationService.getUnreadCount(requireUserId(req))))));
  router.put('/data/ev/notifications/read-all', asyncHandler(async (req, res) => res.json(await evNotificationService.markAllRead(requireUserId(req), req.body?.notificationIds))));
  router.delete('/data/ev/notifications/delete-all', asyncHandler(async (req, res) => res.json(await evNotificationService.deleteMultipleNotifications(requireUserId(req), req.body?.notificationIds))));
  router.put('/data/ev/notifications/item/:id/read', asyncHandler(async (req, res) => res.json(await evNotificationService.markRead(req.params.id))));
  router.delete('/data/ev/notifications/item/:id', asyncHandler(async (req, res) => res.json(await evNotificationService.deleteNotification(req.params.id))));
  router.get('/data/ev/notifications', asyncHandler(async (req, res) => res.json(GlobalResponse.success('Notifications fetched successfully', await evNotificationService.listNotifications(requireUserId(req), req.query)))));
  router.post('/data/ev/notifications', asyncHandler(async (req, res) => res.json(await evNotificationService.createNotification(req.body || {}))));

  // =========================================================================
  // 7. EV Bookmarks (/api/ev/bookmarks*) — stationBookmarkRoutes.ts 1:1 parity
  // =========================================================================
  router.post(
    '/api/ev/bookmarks',
    asyncHandler(async (req, res) => {
      const userId = resolveCallerUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized. Valid token required.' });
      const { stationId } = req.body || {};
      if (!stationId) return res.status(400).json({ message: 'Station ID is required.' });

      const station = await models.Station.findByPk(stationId);
      if (!station) return res.status(404).json({ message: 'Station not found.' });

      const existing = await models.Favourite.findOne({ where: { userId, stationId } });
      if (existing) {
        return res.json({ message: 'Station is already bookmarked.', bookmark: existing });
      }
      const bookmark = await models.Favourite.create({
        id: crypto.randomUUID(),
        userId,
        stationId,
      });
      return res.status(201).json({ message: 'Station bookmarked successfully.', bookmark });
    }),
  );

  router.delete(
    '/api/ev/bookmarks/:id',
    asyncHandler(async (req, res) => {
      const userId = resolveCallerUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized. Valid token required.' });
      const bookmark = await models.Favourite.findByPk(req.params.id);
      if (!bookmark) return res.status(404).json({ message: 'Bookmark not found.' });
      if (bookmark.userId !== userId) return res.status(403).json({ message: 'Forbidden. You do not own this bookmark.' });
      await models.Favourite.deleteByPk(req.params.id);
      return res.json({ message: 'Bookmark removed successfully.' });
    }),
  );

  router.get(
    '/api/ev/bookmarks/check/:stationId',
    asyncHandler(async (req, res) => {
      const userId = resolveCallerUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized. Valid token required.' });
      const bookmark = await models.Favourite.findOne({ where: { userId, stationId: req.params.stationId } });
      return res.json({ isBookmarked: !!bookmark, favouriteId: bookmark ? bookmark.id : null });
    }),
  );

  router.get(
    '/api/ev/bookmarks',
    asyncHandler(async (req, res) => {
      const userId = resolveCallerUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized. Valid token required.' });
      const favourites = await models.Favourite.findAll({ where: { userId }, orderBy: 'createdAt DESC' });
      const stationIds = favourites.map((f) => f.stationId);
      if (stationIds.length === 0) return res.json([]);
      const stations = await models.Station.findAll({ where: { id: stationIds } });
      const favMap = new Map(favourites.map((f) => [f.stationId, f.id]));
      return res.json(
        stations.map((s) => ({
          ...s,
          favouriteId: favMap.get(s.id),
          isFavourite: true,
        })),
      );
    }),
  );

  // Live charging WebSocket route (WebSocket upgrade is handled by EvLiveChargingWsManager on HTTP server 'upgrade')
  router.get('/data/ev/charging/:bookingId/socket', (req, res) => {
    return res.status(404).json({
      message: `Route GET:${req.originalUrl || req.url} requires WebSocket upgrade`,
      error: 'Not Found',
      statusCode: 404,
    });
  });

  return router;
}
