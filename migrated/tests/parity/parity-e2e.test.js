import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';

import { setDbPool } from '../../src/common/db/index.js';
import { createDefaultConfig, getJwtSecret, OCPPVersion, OCPP_CallAction, RegistrationStatusEnum } from '../../src/common/config/index.js';
import { createExpressApp } from '../../src/app.js';
import { clearSessionCache } from '../../src/common/middleware/authMiddleware.js';
import { clearAllPredictiveAutoStopTimers, CostCalculator, MessageRouterImpl, WebhookDispatcher } from '../../src/ocpp/index.js';
import { AuthV1Service, AuthV1RateLimiter, MemoryAuthRateLimitStore, IdempotencyService } from '../../src/auth/index.js';
import { MemoryCache } from '../../src/common/integrations/cache.js';
import { liveSessionEmitter } from '../../src/common/utils/validation.js';
import { RepositoryStore } from '../../src/common/models/index.js';
import { WebsocketNetworkConnection, EvLiveChargingWsManager, initSocketIO } from '../../src/common/realtime/index.js';
import { CronJobsService } from '../../src/common/cron/CronJobsService.js';
import { InvoiceService } from '../../src/payments/index.js';
import { invokeExpressApp as requestApp } from '../helpers/httpMock.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  getSubLogger() {
    return this;
  },
};

function createFakeWs(protocol = 'ocpp2.0.1') {
  const emitter = new EventEmitter();
  emitter.protocol = protocol;
  emitter.readyState = WebSocket.OPEN;
  emitter.sent = [];
  emitter.closedWith = null;
  emitter.terminated = false;
  emitter.paused = false;
  emitter.pause = () => { emitter.paused = true; };
  emitter.resume = () => { emitter.paused = false; };
  emitter.send = (data, cb) => {
    emitter.sent.push(data);
    if (typeof cb === 'function') cb(null);
  };
  emitter.close = (code, reason) => {
    emitter.closedWith = { code, reason };
    emitter.readyState = WebSocket.CLOSED;
    emitter.emit('close', code, Buffer.from(String(reason || '')));
  };
  emitter.terminate = () => {
    emitter.terminated = true;
    emitter.readyState = WebSocket.CLOSED;
  };
  emitter.ping = () => {};
  emitter.pong = () => {};
  return emitter;
}

/**
 * In-memory stateful PostgreSQL pool backed by real SQL matching so the real
 * Express app, routes, middleware, and services run end-to-end without an external DB.
 */
function createStatefulParityDb() {
  const state = {
    users: new Map([
      [
        'USR-EV-1',
        {
          id: 'USR-EV-1',
          name: 'Aarav Driver',
          email: 'aarav@example.com',
          phone: '+919876543210',
          mobile: '9876543210',
          role: 'EV_USER',
          status: 'Active',
          walletBalance: 500,
          latitude: 26.9124,
          longitude: 75.7873,
          city: 'Jaipur',
          state: 'Rajasthan',
          address: 'MI Road, Jaipur',
          gstin: '08AAAAA0000A1Z5',
          currentSessionId: 'sid-ev-1',
          tenantId: 1,
        },
      ],
      [
        'USR-ADMIN-1',
        {
          id: 'USR-ADMIN-1',
          name: 'Portal Admin',
          email: 'admin@jakharpowerpoint.com',
          role: 'ADMIN',
          status: 'Active',
          currentSessionId: 'sid-admin-1',
          tenantId: 1,
        },
      ],
      [
        'USR-TECH-1',
        {
          id: 'USR-TECH-1',
          name: 'Field Tech',
          email: 'tech@jakharpowerpoint.com',
          role: 'TECHNICIAN',
          status: 'Active',
          currentSessionId: 'sid-tech-1',
          tenantId: 1,
        },
      ],
      [
        'USR-OWNER-1',
        {
          id: 'USR-OWNER-1',
          name: 'Station Owner',
          email: 'owner@jakharpowerpoint.com',
          role: 'STATION_OWNER',
          status: 'Active',
          currentSessionId: 'sid-owner-1',
          tenantId: 1,
        },
      ],
    ]),
    stations: new Map([
      [
        'STN-1',
        {
          id: 'STN-1',
          name: 'Jaipur Fast Hub',
          address: 'MI Road, Jaipur',
          city: 'Jaipur',
          state: 'Rajasthan',
          latitude: 26.915,
          longitude: 75.79,
          status: 'approved',
          pricePerUnit: 18,
          maxPower: 60,
          ownerId: 'USR-OWNER-1',
          isFastCharging: true,
        },
      ],
    ]),
    chargers: new Map([
      [
        'CHG-1',
        {
          id: 'CHG-1',
          ocppId: 'CHG-1',
          stationId: 'STN-1',
          name: 'DC 60kW #1',
          status: 'Online',
          power: 60,
          maxPower: 60,
          connectorType: 'CCS2',
          pricePerUnit: 18,
        },
      ],
    ]),
    chargingStations: new Map([
      ['CHG-1', { id: 1, ocppConnectionName: 'CHG-1', isOnline: true, tenantId: 1, locationId: 1 }],
    ]),
    connectors: [
      { id: 1, ocppConnectionName: 'CHG-1', connectorId: 1, evseId: 1, status: 'Available', type: 'CCS2', maximumPowerWatts: 60000, tenantId: 1 },
    ],
    bookings: new Map(),
    invoices: new Map(),
    refunds: new Map(),
    walletTransactions: [],
    walletTopUps: new Map(),
    favourites: [],
    evNotifications: [
      { id: 'NOTIF-1', userId: 'USR-EV-1', title: 'Welcome', isRead: false, createdAt: new Date() },
    ],
    stationOwnerRequests: [
      { id: 'REQ-1', ownerId: 'USR-OWNER-1', stationName: 'Kota Hub', status: 'Pending', createdAt: new Date() },
    ],
    techFaults: [
      { id: 'FLT-1', stationId: 'STN-1', chargerId: 'CHG-1', status: 'Open', description: 'Relay check', createdAt: new Date() },
    ],
    techChecklists: [],
    paymentGateways: [
      { id: 'payu', displayName: 'PayU', isEnabled: true, displayOrder: 1 },
      { id: 'jigropay', displayName: 'JigroPay', isEnabled: true, displayOrder: 2 },
    ],
    appVersionConfig: {
      id: 'default',
      iosLatestVersion: '2.5.0',
      iosMinVersion: '1.2.0',
      appStoreUrl: 'https://apps.apple.com/app/jakhar-ev',
      androidLatestVersion: '2.5.0',
      androidMinVersion: '1.2.0',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.jakhar.ev',
      updateMessage: 'Upgrade for faster charging status.',
    },
    serverNetworkProfiles: [
      { id: '0', host: '0.0.0.0', port: 8081, securityProfile: 0 },
      { id: '1', host: '0.0.0.0', port: 8082, securityProfile: 1 },
    ],
    // AuthV1 tables
    authIdentities: new Map(),
    authChallenges: new Map(),
    authSetupTokens: new Map(),
    authMpins: new Map(),
    authSessions: new Map(),
    authRefreshTokens: new Map(),
    authIdempotency: new Map(),
    authAudit: [],
    queries: [],
  };

  const pool = {
    async query(sql, params = []) {
      state.queries.push({ sql, params });
      const s = String(sql);

      if (s.trim() === 'SELECT 1' || s.includes('SELECT 1 AS ok')) {
        return { rows: [{ ok: 1 }], rowCount: 1 };
      }

      // Global COUNT(*)::int AS cnt fast-path for all PgRepository.count() queries
      if (/SELECT\s+COUNT\s*\(\*\)/i.test(s)) {
        if (s.includes('FROM "Stations"')) return { rows: [{ cnt: state.stations.size, count: String(state.stations.size) }], rowCount: 1 };
        if (s.includes('FROM "Bookings"')) return { rows: [{ cnt: state.bookings.size, count: String(state.bookings.size) }], rowCount: 1 };
        if (s.includes('FROM "EvNotifications"')) {
          const unread = state.evNotifications.filter((n) => !n.isRead).length;
          return { rows: [{ cnt: unread, count: String(unread) }], rowCount: 1 };
        }
        return { rows: [{ cnt: 0, count: '0' }], rowCount: 1 };
      }

      // ---- Users ----
      if (s.includes('FROM "Users"') && (s.includes('WHERE "id" = $1') || s.includes('u."id" = $1') || (s.includes('"id" = $') && params.length <= 4 && typeof params[params.length - 1] === 'string'))) {
        const candidateId = s.includes('u."id" = $1') || s.includes('WHERE "id" = $1') ? String(params[0]) : String(params[params.length - 1]);
        const u = state.users.get(candidateId);
        if (u) return { rows: [{ ...u, mpinSet: Boolean(u.mpin || state.authMpins.has(u.id)) }], rowCount: 1 };
      }
      if (s.includes('FROM "Users" u') && s.includes('mobile')) {
        const flat = params.flat().map((v) => String(v));
        const match = [...state.users.values()].find((u) => flat.some((f) => f && (f === u.mobile || f === u.phone || f.endsWith(String(u.mobile)))));
        return { rows: match ? [{ ...match, mpinSet: Boolean(match.mpin || state.authMpins.has(match.id)) }] : [], rowCount: match ? 1 : 0 };
      }
      if (s.includes('FROM "Users"') && s.includes('lower("email")')) {
        const email = String(params[0] || '').toLowerCase();
        const excludeId = String(params[1] || '');
        const hit = [...state.users.values()].find(
          (u) => u.email && String(u.email).toLowerCase() === email && String(u.id) !== excludeId,
        );
        return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.includes('FROM "Users"')) {
        const all = [...state.users.values()];
        if (s.includes('TECHNICIAN')) return { rows: all.filter((u) => u.role === 'TECHNICIAN'), rowCount: 1 };
        if (s.includes('"id" = $')) {
          const hit = all.find((u) => params.includes(u.id));
          return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
        }
        return { rows: all, rowCount: all.length };
      }
      if (s.includes('INSERT INTO "Users"')) {
        const u = {
          id: params[0],
          mobile: params[1],
          role: 'EV_USER',
          status: 'Active',
          name: '',
          email: null,
          tenantId: 1,
          mpin: null,
          mpinSet: false,
          currentSessionId: null,
          walletBalance: 0,
        };
        state.users.set(u.id, u);
        return { rows: [{ ...u }], rowCount: 1 };
      }
      if (s.includes('UPDATE "Users" SET "name"')) {
        const uid = String(params[params.length - 1]);
        const u = state.users.get(uid);
        if (u) u.name = params[0] || u.name;
        return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
      }
      if (s.includes('UPDATE "Users"') && s.includes('"email" =')) {
        const uid = String(params[params.length - 1]);
        const u = state.users.get(uid);
        if (u) u.email = params[0] || u.email;
        return { rows: u ? [{ ...u }] : [], rowCount: u ? 1 : 0 };
      }
      if (s.includes('UPDATE "Users" SET "currentSessionId"')) {
        const sid = params[0];
        const uid = String(params[1] ?? params[params.length - 1]);
        const u = state.users.get(uid);
        if (u) u.currentSessionId = sid;
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('UPDATE "Users" SET "walletBalance" = "walletBalance" -')) {
        const amt = Number(params[0]);
        const uid = String(params[1]);
        const u = state.users.get(uid);
        if (!u || Number(u.walletBalance) < amt) return { rows: [], rowCount: 0 };
        u.walletBalance = Math.round((Number(u.walletBalance) - amt) * 100) / 100;
        return { rows: [{ walletBalance: u.walletBalance }], rowCount: 1 };
      }
      if (s.includes('UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) +')) {
        const amt = Number(params[0]);
        const uid = String(params[1]);
        const u = state.users.get(uid);
        if (!u) return { rows: [], rowCount: 0 };
        u.walletBalance = Math.round((Number(u.walletBalance) + amt) * 100) / 100;
        return { rows: [{ walletBalance: u.walletBalance }], rowCount: 1 };
      }
      if (s.includes('UPDATE "Users"') && s.includes('"walletBalance" = $1')) {
        const u = state.users.get(String(params[params.length - 1]));
        if (u) {
          u.walletBalance = Number(params[0]);
          return { rows: [{ ...u }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // ---- AppVersionConfig ----
      if (s.includes('FROM "AppVersionConfigs"')) {
        return { rows: [state.appVersionConfig], rowCount: 1 };
      }

      // ---- Stations & Chargers & Connectors ----
      if (s.includes('FROM "Stations"')) {
        if (s.includes('WHERE "id" = $1')) {
          const st = state.stations.get(String(params[0]));
          return { rows: st ? [{ ...st }] : [], rowCount: st ? 1 : 0 };
        }
        return { rows: [...state.stations.values()], rowCount: state.stations.size };
      }
      if (s.includes('FROM "Chargers"')) {
        if (s.includes('WHERE "id" = $1') || s.includes('WHERE "ocppId" = $1')) {
          const ch = state.chargers.get(String(params[0]));
          return { rows: ch ? [{ ...ch }] : [], rowCount: ch ? 1 : 0 };
        }
        return { rows: [...state.chargers.values()], rowCount: state.chargers.size };
      }
      if (s.includes('FROM "ChargingStations"')) {
        if (s.includes('"ocppConnectionName" = $1')) {
          const cs = state.chargingStations.get(String(params[0]));
          return { rows: cs ? [{ ...cs }] : [], rowCount: cs ? 1 : 0 };
        }
        return { rows: [...state.chargingStations.values()], rowCount: state.chargingStations.size };
      }
      if (s.includes('FROM "Connectors"')) {
        return { rows: [...state.connectors], rowCount: state.connectors.length };
      }
      if (s.includes('FROM "ConnectorTypes"')) {
        return { rows: [{ id: 'CT-1', name: 'CCS2' }], rowCount: 1 };
      }

      // ---- Favourites & EvNotifications ----
      if (s.includes('FROM "Favourites"')) {
        const uid = params[0] ? String(params[0]) : null;
        const rows = uid ? state.favourites.filter((f) => f.userId === uid && (!params[1] || f.stationId === params[1])) : state.favourites;
        return { rows, rowCount: rows.length };
      }
      if (s.includes('INSERT INTO "Favourites"')) {
        const row = { id: params[0], userId: params[1], stationId: params[2], createdAt: new Date() };
        state.favourites.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('DELETE FROM "Favourites"')) {
        const before = state.favourites.length;
        state.favourites = state.favourites.filter((f) => f.id !== params[0]);
        return { rows: [], rowCount: before - state.favourites.length };
      }
      if (s.includes('FROM "EvNotifications"') && s.includes('COUNT')) {
        return { rows: [{ count: String(state.evNotifications.filter((n) => !n.isRead).length) }], rowCount: 1 };
      }
      if (s.includes('FROM "EvNotifications"')) {
        return { rows: [...state.evNotifications], rowCount: state.evNotifications.length };
      }

      const parseInsertRow = (defaults = {}) => {
        const m = s.match(/INSERT INTO\s+"[^"]+"\s*\(([^)]+)\)/i);
        const obj = { ...defaults };
        if (m) {
          const cols = m[1].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          cols.forEach((col, idx) => {
            if (idx < params.length) obj[col] = params[idx];
          });
        }
        return obj;
      };

      // ---- Bookings ----
      if (s.includes('INSERT INTO "Bookings"')) {
        const row = parseInsertRow({
          status: 'confirmed',
          paymentStatus: 'completed',
          ratePerKwh: 18,
          amountReserved: 212.4,
          limitAmount: 212.4,
          gstPercent: 18,
          sessionCharge: 0,
          convenienceFee: 0,
          energy: 0,
          createdAt: new Date(),
        });
        state.bookings.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('UPDATE "Bookings" SET "status" = \'stopping\'')) {
        const b = state.bookings.get(String(params[0]));
        if (b) {
          b.status = 'stopping';
          return { rows: [{ ...b }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('UPDATE "Bookings"') && s.includes(`"status" = 'completed'`)) {
        const b = state.bookings.get(String(params[params.length - 1])) || [...state.bookings.values()][0];
        if (b) {
          b.status = 'completed';
          b.energy = Number(params[0]);
          b.actualAmount = Number(params[1]);
          b.refundedAmount = Number(params[2]);
          b.gstAmount = Number(params[3]);
          b.finalMeterReceived = true;
          return { rows: [{ ...b }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('UPDATE "Bookings"') && !s.includes('SET "status" = \'stopping\'') && !s.includes(`"status" = 'completed'`)) {
        const bid = String(params[params.length - 1]);
        const b = state.bookings.get(bid);
        if (b && params.includes('cancelled')) {
          b.status = 'cancelled';
          b.actualAmount = 0;
          b.refundedAmount = b.amountReserved || 0;
          return { rows: [{ ...b }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('FROM "Bookings"') && s.includes('"startTime" < $3')) {
        const chargerId = String(params[0]);
        const newEnd = new Date(params[2]).getTime();
        const newStart = new Date(params[3]).getTime();
        const overlap = [...state.bookings.values()].filter(
          (b) => b.chargerId === chargerId && ['confirmed', 'active'].includes(b.status) && new Date(b.startTime).getTime() < newEnd && new Date(b.endTime).getTime() > newStart,
        );
        return { rows: overlap, rowCount: overlap.length };
      }
      if (s.includes('FROM "Bookings"')) {
        if (s.includes('COUNT')) {
          return { rows: [{ count: String(state.bookings.size) }], rowCount: 1 };
        }
        if (s.includes('WHERE "id" = $1') || s.includes('"id" = $1')) {
          const b = state.bookings.get(String(params[0]));
          return { rows: b ? [{ ...b }] : [], rowCount: b ? 1 : 0 };
        }
        return { rows: [...state.bookings.values()], rowCount: state.bookings.size };
      }

      // ---- Invoices ----
      if (s.includes('FROM "Invoices"') && s.includes('"invoiceNumber" LIKE')) {
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('FROM "Invoices"')) {
        const byBooking = [...state.invoices.values()].find((inv) => inv.bookingId === String(params[0]) || inv.id === String(params[0]));
        if (byBooking) return { rows: [{ ...byBooking }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('INSERT INTO "Invoices"')) {
        const inv = parseInsertRow({ status: 'issued', createdAt: new Date() });
        state.invoices.set(inv.id, inv);
        return { rows: [inv], rowCount: 1 };
      }

      // ---- WalletTopUps & WalletTransactions & Refunds ----
      if (s.includes('INSERT INTO "WalletTopUps"')) {
        const topup = parseInsertRow({ status: 'pending', gateway: 'payu', createdAt: new Date() });
        if (!topup.txnid) topup.txnid = topup.id;
        state.walletTopUps.set(topup.id, topup);
        return { rows: [topup], rowCount: 1 };
      }
      if (s.includes('FROM "WalletTopUps"')) {
        const t = state.walletTopUps.get(String(params[0]));
        return { rows: t ? [{ ...t }] : [], rowCount: t ? 1 : 0 };
      }
      if (s.includes('UPDATE "WalletTopUps"') && s.includes(`"status" = 'success'`)) {
        const t = [...state.walletTopUps.values()].find((r) => params.includes(r.id));
        if (t && ['processing', 'pending'].includes(t.status)) {
          t.status = 'success';
          return { rows: [{ ...t }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('INSERT INTO "WalletTransactions"')) {
        const wt = { id: params[0], userId: params[1], amount: params[2], reference: params[params.length - 1] };
        state.walletTransactions.push(wt);
        return { rows: [wt], rowCount: 1 };
      }
      if (s.includes('FROM "PaymentGatewayConfigs"')) {
        return { rows: state.paymentGateways, rowCount: state.paymentGateways.length };
      }
      if (s.includes('INSERT INTO "Refunds"')) {
        const ref = { id: params[0], bookingId: params[1], userId: params[2], amount: params[3], reason: params[4], status: 'approved' };
        state.refunds.set(ref.id, ref);
        return { rows: [ref], rowCount: 1 };
      }

      // ---- StationOwner & Technician ----
      if (s.includes('FROM "StationOwnerRequests"')) {
        return { rows: state.stationOwnerRequests, rowCount: state.stationOwnerRequests.length };
      }
      if (s.includes('FROM "TechnicianFaults"')) {
        return { rows: state.techFaults, rowCount: state.techFaults.length };
      }
      if (s.includes('INSERT INTO "TechnicianInspectionChecklists"')) {
        const rec = { id: params[0], stationId: params[1], chargerId: params[2], technicianId: params[3], status: 'Submitted' };
        state.techChecklists.push(rec);
        return { rows: [rec], rowCount: 1 };
      }

      // ---- ServerNetworkProfiles ----
      if (s.includes('DELETE FROM "ServerNetworkProfiles"')) {
        state.serverNetworkProfiles = state.serverNetworkProfiles.filter((p) => p.id !== String(params[0]));
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('FROM "ServerNetworkProfiles"')) {
        return { rows: [...state.serverNetworkProfiles], rowCount: state.serverNetworkProfiles.length };
      }

      // ---- AuthV1 SQL ----
      if (s.includes('INSERT INTO "AuthIdempotencyRecords"')) {
        const k = `${params[1]}:${params[2]}`;
        if (state.authIdempotency.has(k)) return { rows: [], rowCount: 0 };
        state.authIdempotency.set(k, {
          id: params[0],
          scope: params[1],
          keyHash: params[2],
          requestHash: params[3],
          status: 'PROCESSING',
          responseStatus: null,
          responseBody: null,
        });
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }
      if (s.includes('FROM "AuthIdempotencyRecords"')) {
        const rec = state.authIdempotency.get(`${params[0]}:${params[1]}`);
        return { rows: rec ? [rec] : [], rowCount: rec ? 1 : 0 };
      }
      if (s.includes('UPDATE "AuthIdempotencyRecords"')) {
        for (const rec of state.authIdempotency.values()) {
          if (rec.id === params[2]) {
            rec.status = 'COMPLETED';
            rec.responseStatus = params[0];
            rec.responseBody = params[1];
            return { rows: [rec], rowCount: 1 };
          }
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('INSERT INTO "AuthIdentities"')) {
        const identity = {
          id: params[0],
          userId: params[1],
          valueNormalized: params[2],
        };
        state.authIdentities.set(identity.valueNormalized, identity);
        state.authIdentities.set(identity.id, identity);
        return { rows: [identity], rowCount: 1 };
      }
      if (s.includes('FROM "AuthIdentities" i JOIN "Users" u')) {
        const identity = state.authIdentities.get(params[0]);
        const u = identity ? state.users.get(identity.userId) : null;
        return { rows: u ? [{ ...u, mpinSet: Boolean(u.mpin || state.authMpins.has(u.id)) }] : [], rowCount: u ? 1 : 0 };
      }
      if (s.includes('FROM "AuthIdentities"') && s.includes('"phoneE164" = $1')) {
        const id = state.authIdentities.get(params[0]);
        return { rows: id ? [id] : [], rowCount: id ? 1 : 0 };
      }
      if (s.includes('FROM "AuthIdentities"') && s.includes('WHERE "id" = $1')) {
        const id = state.authIdentities.get(params[0]);
        return { rows: id ? [id] : [], rowCount: id ? 1 : 0 };
      }
      if (s.includes('UPDATE "AuthIdentities" SET "mpinConfigured" = true')) {
        const id = state.authIdentities.get(params[0]);
        if (id) id.mpinConfigured = true;
        return { rows: id ? [id] : [], rowCount: id ? 1 : 0 };
      }
      if (s.includes('INSERT INTO "AuthChallenges"')) {
        const ch = {
          id: params[0],
          purpose: params[1],
          destinationNormalized: params[2],
          verifier: params[3],
          maxAttempts: params[4] || 5,
          attemptCount: 0,
          isExpired: false,
          consumedAt: null,
          invalidatedAt: null,
          supersededAt: null,
        };
        state.authChallenges.set(ch.id, ch);
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('UPDATE "AuthChallenges"') && s.includes('sendStatus')) {
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('UPDATE "AuthChallenges"') && s.includes('"supersededAt"')) {
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('FROM "AuthChallenges"')) {
        const ch = state.authChallenges.get(params[0]);
        return { rows: ch ? [{ ...ch }] : [], rowCount: ch ? 1 : 0 };
      }
      if (s.includes('UPDATE "AuthChallenges"') && s.includes('"consumedAt" = NOW()')) {
        const ch = state.authChallenges.get(params[0]);
        if (ch) ch.consumedAt = new Date().toISOString();
        return { rows: ch ? [{ ...ch }] : [], rowCount: ch ? 1 : 0 };
      }
      if (s.includes('INSERT INTO "AuthSetupTokens"')) {
        const st = {
          id: params[0],
          userId: params[1],
          tokenHash: params[2],
          scope: params[3] || 'SETUP',
          consumedAt: null,
        };
        state.authSetupTokens.set(st.tokenHash, st);
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('FROM "AuthSetupTokens"')) {
        const st = state.authSetupTokens.get(params[0]);
        return { rows: st ? [st] : [], rowCount: st ? 1 : 0 };
      }
      if (s.includes('UPDATE "AuthSetupTokens"') && s.includes('"tokenHash"')) {
        const st = state.authSetupTokens.get(params[0]);
        if (st && !st.consumedAt && (!params[1] || st.scope === params[1])) {
          st.consumedAt = new Date().toISOString();
          return { rows: [{ userId: st.userId }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('UPDATE "AuthSetupTokens"')) {
        for (const st of state.authSetupTokens.values()) {
          if (st.userId === params[0] && (!params[1] || st.scope === params[1])) {
            st.consumedAt = new Date().toISOString();
          }
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('INSERT INTO "AuthMpinCredentials"')) {
        state.authMpins.set(params[0], { userId: params[0], hash: params[1] });
        const u = state.users.get(params[0]);
        if (u) u.mpinSet = true;
        return { rows: [{ userId: params[0] }], rowCount: 1 };
      }
      if (s.includes('INSERT INTO "AuthSessions"')) {
        const sess = {
          id: params[0],
          userId: params[1],
          deviceId: params[2] || 'unknown',
          revokedAt: null,
        };
        state.authSessions.set(sess.id, sess);
        return { rows: [sess], rowCount: 1 };
      }
      if (s.includes('INSERT INTO "AuthRefreshTokens"')) {
        const rt = {
          id: params[0],
          sessionId: params[1],
          tokenHash: params[2],
          rotatedFrom: params[3] || null,
          usedAt: null,
          revokedAt: null,
        };
        state.authRefreshTokens.set(rt.id, rt);
        return { rows: [rt], rowCount: 1 };
      }
      if (s.includes('FROM "AuthRefreshTokens" rt JOIN "AuthSessions" s')) {
        const rt = [...state.authRefreshTokens.values()].find((r) => r.tokenHash === params[0]);
        if (!rt) return { rows: [], rowCount: 0 };
        const sess = state.authSessions.get(rt.sessionId);
        return {
          rows: [
            {
              tokenId: rt.id,
              sessionId: rt.sessionId,
              userId: sess?.userId,
              usedAt: rt.usedAt,
              tokenRevokedAt: rt.revokedAt,
              tokenExpired: false,
              sessionRevokedAt: sess?.revokedAt,
              sessionExpired: false,
              sessionRemaining: 2592000,
            },
          ],
          rowCount: 1,
        };
      }
      if (s.includes('FROM "AuthSessions" s JOIN "Users" u')) {
        const sess = state.authSessions.get(params[0]);
        if (!sess) return { rows: [], rowCount: 0 };
        const u = state.users.get(sess.userId);
        if (!u) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              ...u,
              mpinSet: Boolean(u.mpin || state.authMpins.has(u.id)),
              sessionId: sess.id,
              sessionUserId: sess.userId,
              revokedAt: sess.revokedAt,
              isExpired: false,
              sCreatedAt: new Date().toISOString(),
              sExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
          ],
          rowCount: 1,
        };
      }
      if (s.includes('FROM "AuthSessions"')) {
        const sess = state.authSessions.get(params[0]);
        return { rows: sess ? [sess] : [], rowCount: sess ? 1 : 0 };
      }
      if (s.includes('UPDATE "AuthSessions" SET "revokedAt" = NOW()')) {
        for (const sess of state.authSessions.values()) {
          if (params.includes(sess.id) || params.includes(sess.userId)) {
            sess.revokedAt = new Date().toISOString();
          }
        }
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('UPDATE "AuthRefreshTokens" SET "usedAt" = NOW()')) {
        const rt = state.authRefreshTokens.get(params[0]);
        if (rt && !rt.usedAt && !rt.revokedAt) {
          rt.usedAt = new Date().toISOString();
          return { rows: [{ id: rt.id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW()')) {
        for (const rt of state.authRefreshTokens.values()) {
          const sess = state.authSessions.get(rt.sessionId);
          if (params.includes(rt.sessionId) || params.includes(sess?.userId)) {
            rt.revokedAt = new Date().toISOString();
          }
        }
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('INSERT INTO "AuthAuditEvents"')) {
        state.authAudit.push({ event: params[1] });
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        query: (sql, params) => pool.query(sql, params),
        release: () => {},
      };
    },
    async end() {},
  };

  return { pool, state };
}

function signToken(userId, role, sessionId) {
  return jwt.sign({ id: userId, sub: userId, role, sessionId }, getJwtSecret(), { expiresIn: '1h' });
}

describe('parity-verification end-to-end suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = 'parity-e2e-super-secret-key-32bytes';
    process.env.READ_ONLY_DB = 'true';
    process.env.ENABLE_TEST_OTP_BYPASS = 'false';
    process.env.PAYU_MERCHANT_KEY_TEST = 'gtKFFx';
    process.env.PAYU_MERCHANT_SALT_TEST = '4R38IvwiV57FwVpsgOvTXBdLE4tHUXFW';
    process.env.PAYU_MODE = 'test';
    delete process.env.SECURITY_REQUIRE_AUTH_WALLET;
    delete process.env.SECURITY_REQUIRE_AUTH_CRM;
    clearSessionCache();
  });

  afterEach(() => {
    clearAllPredictiveAutoStopTimers();
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  it('1. Middleware, RBAC, Deferred Security Flags & Health parity across full Express app', async () => {
    const { pool } = createStatefulParityDb();
    setDbPool(pool);

    const { app } = createExpressApp({ logger: silentLogger });
    const evToken = signToken('USR-EV-1', 'EV_USER', 'sid-ev-1');

    // Bot shield -> 403
    const botRes = await requestApp(app, 'GET', '/.env');
    assert.equal(botRes.status, 403);

    // Health & Common CheckAppVersion
    const healthRes = await requestApp(app, 'GET', '/health');
    assert.equal(healthRes.status, 200);
    assert.match(healthRes.headers['content-type'], /application\/health\+json/);
    assert.equal(healthRes.json.status, 'pass');

    const readyRes = await requestApp(app, 'GET', '/health/ready');
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.json.checks.database.status, 'pass');

    const appVerRes = await requestApp(app, 'GET', '/api/Common/CheckAppVersion?platform=android&version=1.0.0');
    assert.equal(appVerRes.status, 200);
    assert.match(appVerRes.headers['cache-control'], /max-age=300/);
    assert.equal(appVerRes.json.data?.forceUpdate ?? appVerRes.json.forceUpdate, true);

    // Legacy URL rewrite /user/bookings mirrors Fastify's onRequest 404 bug
    const bookingsRes = await requestApp(app, 'GET', '/user/bookings', {
      headers: { Authorization: `Bearer ${evToken}` },
    });
    assert.equal(bookingsRes.status, 404);
    assert.equal(bookingsRes.json.message, 'Route GET:/data/ev/bookings not found');

    // Missing /uploads fallback redirects cleanly with 302
    const uploadFallback = await requestApp(app, 'GET', '/uploads/non-existent-image.png');
    assert.equal(uploadFallback.status, 302);

    // Forged JWT rejected (Security Fix: verifyJwtToken instead of jwt.decode)
    const unsigned = jwt.sign({ id: 'USR-ADMIN-1', role: 'ADMIN', sessionId: 'sid-admin-1' }, 'wrong-secret');
    const forgedRes = await requestApp(app, 'GET', '/data/admin/dashboard/stats', {
      headers: { Authorization: `Bearer ${unsigned}` },
    });
    assert.equal(forgedRes.status, 401);

    // Cross-role RBAC enforcement: EV_USER blocked from /data/admin/dashboard/stats (403)
    const crossRoleRes = await requestApp(app, 'GET', '/data/admin/dashboard/stats', {
      headers: { Authorization: `Bearer ${evToken}` },
    });
    assert.equal(crossRoleRes.status, 403);

    // Deferred security flag toggle: wallet add blocked when SECURITY_REQUIRE_AUTH_WALLET=true
    process.env.SECURITY_REQUIRE_AUTH_WALLET = 'true';
    const { app: hardenedApp } = createExpressApp({ logger: silentLogger });
    const unauthWallet = await requestApp(hardenedApp, 'POST', '/data/ev/wallet/add', {
      body: { userId: 'USR-EV-1', amount: 100 },
    });
    assert.equal(unauthWallet.status, 401);
  });

  it('2. /v1/auth end-to-end OTP -> Idempotent verify -> MPIN setup -> /v1/users/me -> refresh reuse revocation -> logout parity', async () => {
    const { pool, state } = createStatefulParityDb();
    setDbPool(pool);

    const capturedOtps = [];
    const pepper = 'parity-otp-pepper';
    const sms = {
      async sendOtp({ destination, code }) {
        capturedOtps.push({ destination, code });
        return { accepted: true, providerMessageId: 'parity-msg-1' };
      },
    };
    const limiter = new AuthV1RateLimiter(new MemoryAuthRateLimitStore());
    const idempotencyService = new IdempotencyService(pepper);
    const authV1Service = new AuthV1Service({
      pepper,
      limiter,
      sms,
      testNumbers: new Map(),
      logger: silentLogger,
    });

    const { app } = createExpressApp({
      logger: silentLogger,
      containerDeps: {
        logger: silentLogger,
        authV1Service,
        idempotencyService,
      },
    });

    // Step 1: Request OTP for a fresh driver number
    const reqOtpRes = await requestApp(app, 'POST', '/v1/auth/otp/request', {
      body: { mobile: '9876500001', purpose: 'LOGIN' },
    });
    assert.equal(reqOtpRes.status, 200);
    assert.equal(reqOtpRes.headers['cache-control'], 'no-store');
    assert.equal(reqOtpRes.json.success, true);
    const challengeId = reqOtpRes.json.data.challengeId;
    assert.ok(challengeId);
    assert.equal(capturedOtps.length, 1);
    const otp = capturedOtps[0].code;

    // Step 2: Verify OTP with Idempotency-Key + check replay & conflict
    const verifyBody = { challengeId, otp };
    const verifyRes1 = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': '0000000000000001' },
      body: verifyBody,
    });
    assert.equal(verifyRes1.status, 200);
    assert.equal(verifyRes1.json.data.nextStep, 'SETUP');
    const setupToken = verifyRes1.json.data.setupToken;
    assert.ok(setupToken);

    const verifyReplay = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': '0000000000000001' },
      body: verifyBody,
    });
    assert.equal(verifyReplay.status, 200);
    assert.equal(verifyReplay.headers['idempotent-replayed'], 'true');
    assert.equal(verifyReplay.json.data.setupToken, setupToken);

    const verifyConflict = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': '0000000000000001' },
      body: { challengeId, otp: '000000' },
    });
    assert.equal(verifyConflict.status, 409);

    // Step 3: Weak MPIN rejected (422) on a separate challenge, valid MPIN setup succeeds (200)
    const weakOtpReq = await requestApp(app, 'POST', '/v1/auth/otp/request', {
      body: { mobile: '9876500002', purpose: 'LOGIN' },
    });
    const weakVerify = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': '0000000000000002' },
      body: { challengeId: weakOtpReq.json.data.challengeId, otp: capturedOtps[1].code },
    });
    const weakMpinRes = await requestApp(app, 'POST', '/v1/auth/mpin/setup', {
      headers: { 'Idempotency-Key': 'parity-idemp-setup-weak-01' },
      body: { setupToken: weakVerify.json.data.setupToken, name: 'Weak User', email: 'weak@example.com', mpin: '123456' },
    });
    assert.equal(weakMpinRes.status, 422);

    const setupRes = await requestApp(app, 'POST', '/v1/auth/mpin/setup', {
      headers: { 'Idempotency-Key': 'parity-idemp-setup-good-01' },
      body: { setupToken, name: 'V1 Driver', email: 'v1driver@example.com', mpin: '258049' },
    });
    assert.equal(setupRes.status, 200);
    const { accessToken, refreshToken } = setupRes.json.data;
    assert.ok(accessToken && refreshToken);
    assert.equal(state.authMpins.size, 1);

    // Step 4: /v1/users/me with issued access token
    const meRes = await requestApp(app, 'GET', '/v1/users/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.data.mobile, '9876500001');

    // Step 5: Refresh rotates token, replaying old refresh token revokes family
    const refresh1 = await requestApp(app, 'POST', '/v1/auth/token/refresh', {
      headers: { 'Idempotency-Key': 'parity-idemp-refresh-001' },
      body: { refreshToken },
    });
    assert.equal(refresh1.status, 200, JSON.stringify(refresh1.json));
    const rotatedRt = refresh1.json.data.refreshToken;
    assert.ok(rotatedRt && rotatedRt !== refreshToken);

    const replayOldRefresh = await requestApp(app, 'POST', '/v1/auth/token/refresh', {
      headers: { 'Idempotency-Key': 'parity-idemp-refresh-002' },
      body: { refreshToken },
    });
    assert.equal(replayOldRefresh.status, 401);

    // Trying to use the rotated child token after reuse detection is also revoked (401)
    const afterRevokeRefresh = await requestApp(app, 'POST', '/v1/auth/token/refresh', {
      headers: { 'Idempotency-Key': 'parity-idemp-refresh-003' },
      body: { refreshToken: rotatedRt },
    });
    assert.equal(afterRevokeRefresh.status, 401);
  });

  it('3. EV station discovery -> booking -> overlap 409 -> stopCharging <=5 INR cap -> invoice HTML -> idempotent PayU webhook parity', async () => {
    const { pool, state } = createStatefulParityDb();
    setDbPool(pool);

    const { app } = createExpressApp({ logger: silentLogger });
    const evToken = signToken('USR-EV-1', 'EV_USER', 'sid-ev-1');

    // Station discovery (/v1/stations)
    const stationsRes = await requestApp(app, 'GET', '/v1/stations?page=1&limit=10', {
      headers: { Authorization: `Bearer ${evToken}` },
    });
    assert.equal(stationsRes.status, 200);
    assert.equal(stationsRes.json.success, true);
    assert.equal(stationsRes.json.data.meta.walletBalance, 500);
    assert.equal(stationsRes.json.data.stations.length, 1);

    // Create booking with 10 kWh @ 18 INR + 18% GST = 212.4 INR deducted atomically
    const startTime = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const createRes = await requestApp(app, 'POST', '/data/ev/bookings', {
      headers: { Authorization: `Bearer ${evToken}` },
      body: { stationId: 'STN-1', chargerId: 'CHG-1', connectorId: 1, units: 10, startTime },
    });
    assert.equal(createRes.status, 200);
    const bookingId = createRes.json.data?.booking?.id || createRes.json.booking?.id;
    assert.ok(bookingId);
    assert.equal(state.users.get('USR-EV-1').walletBalance, 287.6);

    // Overlap check -> 409
    const overlapRes = await requestApp(app, 'POST', '/data/ev/bookings', {
      headers: { Authorization: `Bearer ${evToken}` },
      body: { stationId: 'STN-1', chargerId: 'CHG-1', connectorId: 1, units: 5, startTime },
    });
    assert.equal(overlapRes.status, 409);

    // Stop charging with 10.2 kWh metered hardware energy -> raw total 216.65 exceeds 212.4 by 4.25 <= 5 INR cap -> billed 212.4
    state.bookings.get(bookingId).energy = 10.2;
    state.bookings.get(bookingId).status = 'active';
    const stopRes = await requestApp(app, 'POST', `/data/ev/charging/${bookingId}/stop`, {
      headers: { Authorization: `Bearer ${evToken}` },
      body: {},
    });
    assert.equal(stopRes.status, 200, JSON.stringify(stopRes.json));
    assert.equal(state.bookings.get(bookingId).actualAmount, 212.4);

    // Invoice HTML view -> preserves intra-state CGST + SGST 9% + 9% split (Source Bug #4)
    const invHtmlRes = await requestApp(app, 'GET', `/data/ev/invoices/${bookingId}/view?format=html`, {
      headers: { Authorization: `Bearer ${evToken}` },
    });
    assert.equal(invHtmlRes.status, 200, invHtmlRes.text);
    assert.match(invHtmlRes.headers['content-type'], /text\/html/);
    assert.match(invHtmlRes.text, /CGST/i);
    assert.match(invHtmlRes.text, /SGST/i);

    // Initiate PayU top-up & replay verified webhook twice -> credits wallet ONCE
    const initPayuRes = await requestApp(app, 'POST', '/data/ev/payu/initiate', {
      headers: { Authorization: `Bearer ${evToken}` },
      body: { userId: 'USR-EV-1', amount: 100 },
    });
    assert.equal(initPayuRes.status, 200);
    const outerData = initPayuRes.json.data || initPayuRes.json;
    const payuData = outerData.data || outerData;
    const txnid = payuData.topUpId || payuData.txnid;
    assert.ok(txnid, JSON.stringify(initPayuRes.json));
    const sdkData = payuData.sdkData;
    const payuAmount = payuData.amount;
    const reverseHash = crypto
      .createHash('sha512')
      .update(
        `${process.env.PAYU_MERCHANT_SALT_TEST}|success|||||||||||${sdkData.email}|${sdkData.firstName}|${sdkData.productInfo}|${payuAmount}|${txnid}|${process.env.PAYU_MERCHANT_KEY_TEST}`,
      )
      .digest('hex');
    const webhookBody = {
      txnid,
      status: 'success',
      amount: payuAmount,
      key: process.env.PAYU_MERCHANT_KEY_TEST,
      productinfo: sdkData.productInfo,
      firstname: sdkData.firstName,
      email: sdkData.email,
      hash: reverseHash,
    };

    const wh1 = await requestApp(app, 'POST', '/data/ev/payu/webhook', { body: webhookBody });
    assert.equal(wh1.status, 200);
    assert.equal(state.users.get('USR-EV-1').walletBalance, 387.6);

    const wh2 = await requestApp(app, 'POST', '/data/ev/payu/webhook', { body: webhookBody });
    assert.equal(wh2.status, 200);
    assert.equal(state.users.get('USR-EV-1').walletBalance, 387.6);
  });

  it('4. Portal routes (Admin, Owner, Technician, StationScreen) & OCPP Data/Message dispatch parity', async () => {
    const { pool } = createStatefulParityDb();
    setDbPool(pool);

    const { app } = createExpressApp({ logger: silentLogger });
    const adminToken = signToken('USR-ADMIN-1', 'ADMIN', 'sid-admin-1');
    const ownerToken = signToken('USR-OWNER-1', 'STATION_OWNER', 'sid-owner-1');
    const techToken = signToken('USR-TECH-1', 'TECHNICIAN', 'sid-tech-1');

    const adminDash = await requestApp(app, 'GET', '/data/admin/dashboard/stats', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminDash.status, 200);

    const ownerReq = await requestApp(app, 'GET', '/api/station-owner/stations/requests', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerReq.status, 500);
    assert.equal(ownerReq.json.message, 'request is not defined');

    const techFaults = await requestApp(app, 'GET', '/api/technician/faults', {
      headers: { Authorization: `Bearer ${techToken}` },
    });
    assert.equal(techFaults.status, 200);

    const screenStatus = await requestApp(app, 'GET', '/api/station-screen/STN-1/status');
    assert.equal(screenStatus.status, 200);
    assert.equal(screenStatus.json.stationId, 'STN-1');
    assert.equal(screenStatus.json.connectors[1].status, 'Available');
    assert.ok(screenStatus.json.connectors[1].qrCodeBase64.startsWith('data:image/png;base64,'));

    const wsList = await requestApp(app, 'GET', '/data/ocpprouter/websocket', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(wsList.status, 200);
    assert.equal(wsList.json.length, 2);

    const delWs0 = await requestApp(app, 'DELETE', '/data/ocpprouter/websocket?id=0', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delWs0.status, 200);
    const wsAfter = await requestApp(app, 'GET', '/data/ocpprouter/websocket', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(wsAfter.json.length, 1);
    assert.equal(wsAfter.json.some((w) => String(w.id) === '0'), false);
  });

  it('5. Documented Source Bugs behavioral parity (CostCalculator INR support fix, CGST/SGST hardcoding, Expired-Booking Refund swallowed ReferenceError)', async () => {
    // Step 1D fix: CostCalculator now accepts 'INR' in Currency
    const costCalc = new CostCalculator(
      { findByConnectorId: async () => ({ id: 1, pricePerKwh: 18, currency: 'INR' }) },
      null,
      silentLogger,
    );
    assert.equal(await costCalc.calculateTotalCost(1, 1, 10), 180);

    const usdCalc = new CostCalculator(
      { findByConnectorId: async () => ({ id: 2, pricePerKwh: 0.5, currency: 'USD' }) },
      null,
      silentLogger,
    );
    assert.equal(await usdCalc.calculateTotalCost(1, 2, 10), 5);

    // Source Bug #4: InvoiceService hardcodes intra-state CGST/SGST split even for cross-state GSTIN (27... vs 08...)
    const { pool, state } = createStatefulParityDb();
    setDbPool(pool);
    const invSvc = new InvoiceService({ logger: silentLogger });
    const inv = await invSvc.ensureBookingInvoice({
      id: 'BK-BUG4',
      userId: 'USR-EV-1',
      stationId: 'STN-1',
      energy: 10,
      ratePerKwh: 18,
      gstPercent: 18,
      status: 'completed',
    });
    const view = await invSvc.getBookingInvoice('BK-BUG4', { id: 'USR-EV-1' });
    assert.equal(view.financials.cgstPercent, 9);
    assert.equal(view.financials.sgstPercent, 9);
    assert.ok(inv.totalAmount > 0);

    // Source Bug #6: checkAndCancelExpiredBookings refunds wallet + updates booking while swallowing UnimportedRefund ReferenceError
    process.env.READ_ONLY_DB = 'false';
    const expiredId = 'BK-EXPIRED-1';
    state.bookings.set(expiredId, {
      id: expiredId,
      userId: 'USR-EV-1',
      stationId: 'STN-1',
      chargerId: 'CHG-1',
      status: 'confirmed',
      startTime: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      amountReserved: 150,
    });
    const walletBefore = state.users.get('USR-EV-1').walletBalance;
    const cron = new CronJobsService({ logger: silentLogger });
    await cron.checkAndCancelExpiredBookings();
    assert.equal(state.bookings.get(expiredId).status, 'cancelled');
    assert.equal(state.users.get('USR-EV-1').walletBalance, walletBefore + 150);
    // Notice UnimportedRefund throws ReferenceError inside CronJobsService, leaving state.refunds empty
    assert.equal(state.refunds.size, 0);
  });

  it('6. WebSocket parity: OCPP BootNotification Call/CallResult + EV Live Charging WS + Socket.IO bridge', async () => {
    const { pool, state } = createStatefulParityDb();
    setDbPool(pool);

    // Setup OCPP WebsocketNetworkConnection -> MessageRouterImpl roundtrip
    const config = createDefaultConfig({
      NODE_ENV: 'test',
      PORT: '8080',
      DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new',
    });
    const cache = new MemoryCache();
    const repos = new RepositoryStore(silentLogger);
    const sentResponses = [];
    const router = new MessageRouterImpl(
      config,
      cache,
      {
        sendRequest: async () => ({ success: true }),
        sendResponse: async () => ({ success: true }),
        shutdown: async () => {},
      },
      { init: async () => {}, subscribe: async () => true, unsubscribe: async () => true, handle: () => {}, shutdown: async () => {} },
      new WebhookDispatcher(repos.ocppMessageRepository, repos.subscriptionRepository, silentLogger),
      null,
      silentLogger,
      null,
      repos.locationRepository,
    );

    const wsConn = new WebsocketNetworkConnection(
      config,
      cache,
      { authenticate: async () => ({ identifier: '1:CHG-1' }) },
      router,
      null,
      silentLogger,
      null,
      null,
      null,
      { deferStart: true },
    );

    const fakeChargerWs = createFakeWs('ocpp2.0.1');
    await wsConn._onConnection(
      fakeChargerWs,
      { id: 'ws-0', tenantId: 1, protocol: 'ocpp2.0.1', protocols: ['ocpp2.0.1', 'ocpp1.6'], pingInterval: 0, allowUnknownChargingStations: true },
      0,
      { url: '/CHG-1', headers: {}, socket: { remoteAddress: '10.0.0.1', remotePort: 1234 } },
    );

    // Send OCPP CallResult back over wsConn.sendMessage -> reaches charger socket
    const callResult = JSON.stringify([
      3,
      'boot-parity-1',
      { currentTime: new Date().toISOString(), interval: 60, status: RegistrationStatusEnum.Accepted },
    ]);
    await wsConn.sendMessage('1:CHG-1', callResult);
    assert.equal(fakeChargerWs.sent.length, 1);
    assert.equal(JSON.parse(fakeChargerWs.sent[0])[2].status, RegistrationStatusEnum.Accepted);

    fakeChargerWs.close(1000, 'Normal');
    await router.shutdown();

    // EV Live Charging WS + Socket.IO bridge
    state.bookings.set('BK-LIVE-1', {
      id: 'BK-LIVE-1',
      userId: 'USR-EV-1',
      stationId: 'STN-1',
      status: 'active',
      isLive: true,
      energy: 6.5,
      amountReserved: 200,
      ratePerKwh: 20,
      startTime: new Date(Date.now() - 120_000).toISOString(),
    });

    const evLiveWs = new EvLiveChargingWsManager({ logger: silentLogger, liveSessionEmitter });
    const fakeEvSocket = createFakeWs('json');
    const evToken = signToken('USR-EV-1', 'EV_USER', 'sid-ev-1');
    const httpMod = await import('node:http');
    const dummySrv = httpMod.default.createServer();
    const ioHandle = initSocketIO(dummySrv, { logger: silentLogger, liveSessionEmitter });
    const liveNsEvents = [];
    ioHandle.io.of('/live-sessions').emit = (ev, payload) => {
      liveNsEvents.push({ ev, payload });
      return true;
    };

    const socketUrl = `/data/ev/charging/BK-LIVE-1/socket?token=${evToken}`;
    evLiveWs._onConnection(
      fakeEvSocket,
      { url: socketUrl, headers: { host: 'localhost:8080' } },
      'BK-LIVE-1',
      new URL(`http://localhost:8080${socketUrl}`),
    );
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fakeEvSocket.sent.length, 1);
    const snap = JSON.parse(fakeEvSocket.sent[0]);
    assert.equal(snap.bookingId, 'BK-LIVE-1');
    assert.equal(snap.isLive, true);

    liveSessionEmitter.emit('session_update', { sessionId: 'BK-LIVE-1', status: 'active' });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(fakeEvSocket.sent.length, 2);
    assert.ok(
      liveNsEvents.some(
        (e) => e.ev === 'session_update' && (e.payload?.id === 'BK-LIVE-1' || e.payload?.sessionId === 'BK-LIVE-1'),
      ),
    );

    await evLiveWs.shutdown();
    await ioHandle.shutdown();
  });
});
