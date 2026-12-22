import crypto from 'node:crypto';
import { getBrandConfig } from '../config/brandConfig.js';
import { Op, query, withTransaction } from '../db/index.js';
import { createAppModels, RepositoryStore } from '../models/index.js';
import { MemoryCache } from '../integrations/cache.js';
import { sendEmailCustom } from '../integrations/email.js';
import { escapeHtml } from '../utils/escape.js';
import { sendPushNotification } from '../integrations/firebase.js';
import { emitDomainLog, recordCronRun } from '../utils/logger.js';
import { liveSessionEmitter } from '../utils/validation.js';
import { calculateSessionMetrics } from '../../ev-app/stations/EvStationService.js';
import { formatLiveTelemetryPayload } from '../../ev-app/charging/evLiveChargingWs.js';
import {
  calculateSettlementPayoutFees,
  computePartnerSettlementBalance,
  ensureSettlementColumns,
  executePayUSettlementPayout,
  getTenantPayoutFeeConfig,
  getWeeklySettlementWindow,
  normalizePartnerStatus,
  roundCurrency,
} from '../../payments/settlement/settlementUtils.js';

export class CronJobsService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.repos = deps.repos || new RepositoryStore(this.logger);
    this.cache = deps.cache || new MemoryCache();
    this.liveSessionEmitter = deps.liveSessionEmitter || liveSessionEmitter;
    this.evBookingService = deps.evBookingService || null;
    this.stationOwnerService = deps.stationOwnerService || null;
    this.sendPushNotificationFn = deps.sendPushNotification || sendPushNotification;
    this.sendEmailCustomFn = deps.sendEmailCustom || sendEmailCustom;
    this.sent30MinReminders = new Set();
    this.sent10MinReminders = new Set();
    this._autoSettlementRunning = false;
    this._timers = [];
  }

  async ensureAdminColumns() {
    try {
      await query(`
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "campaignName" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "audience" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "scheduleDate" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "scheduleTime" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "createdByAdminId" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "createdByRole" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "tenantId" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "subject" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "preheader" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "templateStyle" VARCHAR(255);
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "status" VARCHAR(255) DEFAULT 'sent';
        ALTER TABLE "Notifications" ADD COLUMN IF NOT EXISTS "sentAt" TIMESTAMP WITH TIME ZONE;
        ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "platformCommission" DOUBLE PRECISION;
        ALTER TABLE "Stations" ALTER COLUMN "platformCommission" DROP DEFAULT;
        ALTER TABLE "SupportTickets" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);
      `);
    } catch (err) {
      this.logger.warn?.('[CronJobsService] Error ensuring columns:', err?.message || err);
    }
  }

  async runFailSafeCron() {
    if (!this.cache) return { checked: 0, stopped: [] };
    const stopped = [];
    const { Booking } = this.models;
    const Transaction = this.repos.Transaction;

    try {
      const activeBookings = await Booking.findAll({ where: { status: 'active' } });
      const now = Date.now();
      const MAX_DURATION_MS = 4 * 60 * 60 * 1000;

      for (const b of activeBookings) {
        try {
          const bookingId = b.id;
          const lockKey = `autostop-lock:${bookingId}`;
          const gotLock = await this.cache.setIfNotExist(lockKey, '1', 'EvAppData', 30);
          if (!gotLock) continue;

          const freshBooking = await Booking.findByPk(bookingId);
          if (!freshBooking) continue;
          const status = freshBooking.status;
          if (status === 'stopping' || status === 'completed' || status === 'cancelled' || status === 'stopped') {
            continue;
          }

          const lastSeenRaw = await this.cache.get(`heartbeat:${bookingId}`, 'EvAppData');
          const lastSeen = lastSeenRaw ? parseInt(String(lastSeenRaw), 10) : 0;

          const meterUpdateRaw = await this.cache.get(`meterUpdate:${bookingId}`, 'EvAppData');
          const meterRecord = meterUpdateRaw ? (typeof meterUpdateRaw === 'string' ? JSON.parse(meterUpdateRaw) : meterUpdateRaw) : null;

          const startTime = freshBooking.startTime || freshBooking.confirmedAt || freshBooking.createdAt;
          const startTimeMs = startTime ? new Date(startTime).getTime() : now;
          const effectiveLastHeartbeat = lastSeen > 0 ? lastSeen : startTimeMs;

          const estimatedMins = Number(freshBooking.estimatedStayMinutes);
          let durationSec = !Number.isNaN(estimatedMins) && estimatedMins > 0 ? estimatedMins * 60 : 3600;
          const powerKw = Number(freshBooking.power || 7.4) || 7.4;

          if (freshBooking.limitKwh && Number(freshBooking.limitKwh) > 0) {
            const conservativePower = Math.min(powerKw, 3.3);
            const energyDurationSecs = Math.floor((Number(freshBooking.limitKwh) / conservativePower) * 3600);
            durationSec = Math.max(durationSec, energyDurationSecs);
          }
          const fallbackMs = (durationSec + 5) * 1000;

          const limitKwh = Number(freshBooking.limitKwh || 0);
          const limitAmount = Number(freshBooking.limitAmount || freshBooking.amount || freshBooking.amountReserved || 0);
          const currentEnergy = Number(freshBooking.energy || 0);
          const currentCostVal = Number(freshBooking.currentCost || 0);

          let stopReason = null;

          if (limitKwh > 0 && currentEnergy >= limitKwh) {
            stopReason = `energy_limit_reached (${currentEnergy}/${limitKwh} kWh)`;
          } else if (limitAmount > 0) {
            const rate = Number(freshBooking.ratePerKwh) || 18;
            const sessionCharge = Number(freshBooking.sessionCharge || 0);
            const convenienceFee = Number(freshBooking.convenienceFee || 0);
            const gstPercent = Number(freshBooking.gstPercent ?? 18);
            const amountWithoutGST = limitAmount / (1 + (gstPercent / 100));
            const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
            const targetEnergyKwh = amountForEnergy > 0 ? amountForEnergy / rate : 0;

            if (currentCostVal >= limitAmount || (targetEnergyKwh > 0 && currentEnergy >= targetEnergyKwh)) {
              stopReason = `cost_limit_reached (₹${currentCostVal}/₹${limitAmount})`;
            }
          }

          if (!stopReason && freshBooking.chargePercent && Number(freshBooking.chargePercent) >= 100) {
            stopReason = 'battery_full_100_percent';
          }

          if (!stopReason) {
            const STALE_TIMEOUT_MS = 10 * 60 * 1000;
            if (now - startTimeMs > MAX_DURATION_MS) {
              stopReason = 'max_duration_exceeded';
            } else if (now - startTimeMs > fallbackMs) {
              stopReason = 'csms_backup_timer_expired';
            } else {
              let isActivelyMetering = false;
              if (freshBooking.linkedTxDbId && Transaction) {
                const activeTx = await Transaction.findByPk(freshBooking.linkedTxDbId);
                if (activeTx && activeTx.isActive) {
                  const txUpdated = activeTx.updatedAt ? new Date(activeTx.updatedAt).getTime() : 0;
                  if (now - txUpdated < 5 * 60 * 1000) {
                    isActivelyMetering = true;
                  }
                }
              }

              if (!isActivelyMetering && now - startTimeMs > 10 * 60 * 1000 && now - effectiveLastHeartbeat > STALE_TIMEOUT_MS) {
                stopReason = 'stale_heartbeat_or_no_meter_received';
              } else if (!isActivelyMetering && meterRecord && now - startTimeMs > 10 * 60 * 1000 && now - meterRecord.timestamp > STALE_TIMEOUT_MS) {
                stopReason = 'same_meter_value_stale_10min';
              }
            }
          }

          if (stopReason) {
            emitDomainLog(this.logger, 'charging', 'warn', `[AUTO-STOP] Auto-disconnecting session ${bookingId}. Reason: ${stopReason}`, {
              bookingId: String(bookingId),
              userId: freshBooking.userId ? String(freshBooking.userId) : undefined,
              stationId: freshBooking.stationId ? String(freshBooking.stationId) : undefined,
            });
            try {
              if (this.evBookingService?.stopCharging) {
                await this.evBookingService.stopCharging(bookingId, null, {});
              } else {
                await Booking.updateByPk(bookingId, { status: 'stopping' });
              }
              stopped.push({ bookingId, stopReason });
            } catch (stopErr) {
              emitDomainLog(this.logger, 'charging', 'error', `[AUTO-STOP] Error executing stopCharging for ${bookingId}: ${stopErr?.message || stopErr}`, {
                bookingId: String(bookingId),
                error: stopErr instanceof Error ? stopErr : undefined,
              });
            }
          }
        } catch (sessionErr) {
          emitDomainLog(this.logger, 'cron', 'error', `[CRON] Error processing active booking ${b.id}: ${sessionErr?.message || sessionErr}`, {
            bookingId: String(b.id),
            error: sessionErr instanceof Error ? sessionErr : undefined,
          });
        }
      }
      recordCronRun(
        this.logger,
        'fail_safe_auto_stop',
        stopped.length > 0 ? { found: activeBookings.length, updated: stopped.length } : { found: 0, updated: 0 },
      );
      return { checked: activeBookings.length, stopped };
    } catch (cronErr) {
      recordCronRun(this.logger, 'fail_safe_auto_stop', { error: cronErr });
      return { checked: 0, stopped, error: cronErr?.message };
    }
  }

  _resolveBookingStartTimeMs(booking) {
    let startTimeMs = null;
    if (booking.startTime) {
      const parsed = new Date(booking.startTime).getTime();
      if (!Number.isNaN(parsed) && parsed > 0) startTimeMs = parsed;
    }
    if (!startTimeMs && booking.slotDate && booking.slotTime) {
      try {
        const timePart = String(booking.slotTime).split('-')[0].trim();
        let datePart = String(booking.slotDate).trim();
        if (datePart.includes('/')) {
          const parts = datePart.split('/');
          if (parts[0].length === 2 && parts[2].length === 4) {
            datePart = `${parts[2]}-${parts[1]}-${parts[0]}`;
          }
        }
        const parsed = new Date(`${datePart} ${timePart}`).getTime();
        if (!Number.isNaN(parsed) && parsed > 0) startTimeMs = parsed;
      } catch {
        // ignore
      }
    }
    if (!startTimeMs && booking.reservedUntil) {
      const parsed = new Date(booking.reservedUntil).getTime();
      if (!Number.isNaN(parsed) && parsed > 0) startTimeMs = parsed - 10 * 60 * 1000;
    }
    if (!startTimeMs && booking.confirmedAt) {
      const parsed = new Date(booking.confirmedAt).getTime();
      if (!Number.isNaN(parsed) && parsed > 0) startTimeMs = parsed;
    }
    if (!startTimeMs && booking.createdAt) {
      const parsed = new Date(booking.createdAt).getTime();
      if (!Number.isNaN(parsed) && parsed > 0) startTimeMs = parsed;
    }
    return startTimeMs;
  }

  async runBookingAutomationCron() {
    const { Booking, Station, EvNotification, User, WalletTransaction, Refund } = this.models;
    const cancelled = [];
    const reminded = [];
    try {
      const now = Date.now();
      const activePendingBookings = await Booking.findAll({
        where: {
          status: { [Op.in]: ['confirmed', 'upcoming', 'pending', 'reserved', 'Confirmed', 'Upcoming', 'Pending', 'Reserved'] },
        },
      });

      for (const booking of activePendingBookings) {
        try {
          const bookingId = booking.id;
          const startTimeMs = this._resolveBookingStartTimeMs(booking);
          if (!startTimeMs) continue;

          const diffMinutes = (startTimeMs - now) / (1000 * 60);

          if (diffMinutes > 25 && diffMinutes <= 35 && !this.sent30MinReminders.has(bookingId)) {
            this.sent30MinReminders.add(bookingId);
            const station = booking.stationId ? await Station.findByPk(booking.stationId) : null;
            const stationName = station?.name || 'EV Station';
            const pushMsg = `Reminder: Your charging booking at ${stationName} starts in 30 minutes!`;

            if (booking.userId) {
              await EvNotification.create({
                id: crypto.randomUUID(),
                userId: booking.userId,
                type: 'booking_reminder_30m',
                title: 'Upcoming Booking Reminder',
                message: pushMsg,
                isRead: false,
                actionLabel: 'View Booking',
                actionRef: bookingId,
              }).catch(() => {});
              this.sendPushNotificationFn(booking.userId, {
                title: 'Upcoming Booking Reminder ⚡',
                body: pushMsg,
                data: { bookingId, event: 'booking_reminder' },
              }).catch((err) => this.logger.error?.('Failed to send 30m reminder push:', err));
              reminded.push({ bookingId, type: '30m' });
            }
          }

          if (diffMinutes > 5 && diffMinutes <= 15 && !this.sent10MinReminders.has(bookingId)) {
            this.sent10MinReminders.add(bookingId);
            const station = booking.stationId ? await Station.findByPk(booking.stationId) : null;
            const stationName = station?.name || 'EV Station';
            const pushMsg = `Hurry up! Your charging booking at ${stationName} starts in 10 minutes!`;

            if (booking.userId) {
              await EvNotification.create({
                id: crypto.randomUUID(),
                userId: booking.userId,
                type: 'booking_reminder_10m',
                title: 'Booking Starting Soon',
                message: pushMsg,
                isRead: false,
                actionLabel: 'Navigate to Station',
                actionRef: bookingId,
              }).catch(() => {});
              this.sendPushNotificationFn(booking.userId, {
                title: 'Booking Starting Soon ⏰',
                body: pushMsg,
                data: { bookingId, event: 'booking_reminder' },
              }).catch((err) => this.logger.error?.('Failed to send 10m reminder push:', err));
              reminded.push({ bookingId, type: '10m' });
            }
          }

          const isReservedExpired = booking.reservedUntil && new Date(booking.reservedUntil).getTime() <= now;
          const isStartTimeExpired = diffMinutes <= -10;

          if (isStartTimeExpired || isReservedExpired) {
            const amountReserved = Number(booking.amountReserved || booking.limitAmount || booking.amount || 0);
            const netRefund = amountReserved;

            await withTransaction(async (tx) => {
              const lockedBooking = await Booking.findByPk(bookingId, { transaction: tx, lock: true });
              if (!lockedBooking) return;
              const curStatus = String(lockedBooking.status || '').toLowerCase();
              if (!['confirmed', 'upcoming', 'pending', 'reserved'].includes(curStatus)) return;

              await Booking.updateByPk(bookingId, {
                status: 'cancelled',
                isLive: false,
                cancelReason: 'no_show_expired',
                cancelRemarks: 'Auto-cancelled due to no-show (10 min timeout). Full amount refunded.',
                actualAmount: 0,
                gstAmount: 0,
                endTime: new Date(),
                durationMinutes: 0,
                refundedAmount: netRefund,
                paymentStatus: netRefund > 0 ? 'refunded' : 'completed',
              }, { transaction: tx });

              if (netRefund > 0 && booking.userId) {
                const user = await User.findByPk(booking.userId, { transaction: tx, lock: true });
                if (user) {
                  const currentWallet = Number(user.walletBalance || 0);
                  const newWallet = Math.round((currentWallet + netRefund) * 100) / 100;
                  await User.updateByPk(booking.userId, { walletBalance: newWallet }, { transaction: tx });

                  await WalletTransaction.create({
                    id: crypto.randomUUID(),
                    userId: booking.userId,
                    type: 'credit',
                    amount: netRefund,
                    title: 'No-show Booking Refund',
                    category: 'refund',
                    status: 'Success',
                    description: 'No-show auto-refund (Full Refund)',
                    reference: bookingId,
                    paymentMode: 'Wallet',
                  }, { transaction: tx }).catch((e) => this.logger.error?.('WalletTx error:', e));
                }

                await Refund.create({
                  id: crypto.randomUUID(),
                  bookingId,
                  userId: booking.userId,
                  amount: netRefund,
                  reason: 'No-show auto-cancellation (10 min expiry) - Full Refund',
                  status: 'approved',
                }, { transaction: tx }).catch((e) => this.logger.error?.('Refund create error:', e));
              }
            });

            try {
              this.liveSessionEmitter?.emit?.('booking_cancelled', { bookingId, reason: 'no_show_expired' });
            } catch {
              // ignore
            }

            if (booking.userId) {
              const pushMsg = `Your booking was auto-cancelled due to no-show. The full amount of ₹${netRefund.toFixed(2)} has been refunded to your wallet.`;
              await EvNotification.create({
                id: crypto.randomUUID(),
                userId: booking.userId,
                type: 'no_show_cancelled',
                title: 'Booking Auto-Cancelled',
                message: pushMsg,
                isRead: false,
                actionLabel: 'View Wallet',
                actionRef: bookingId,
              }).catch(() => {});
              this.sendPushNotificationFn(booking.userId, {
                title: 'Booking Auto-Cancelled ⚠️',
                body: pushMsg,
                data: { bookingId, event: 'no_show_cancelled' },
              }).catch((err) => this.logger.error?.('Failed to send no-show push:', err));
            }
            cancelled.push(bookingId);
          }
        } catch (bErr) {
          emitDomainLog(this.logger, 'cron', 'error', `[CRON] Error in booking automation for booking ${booking.id}: ${bErr?.message || bErr}`, {
            bookingId: String(booking.id),
            error: bErr instanceof Error ? bErr : undefined,
          });
        }
      }
      const actionCount = cancelled.length + reminded.length;
      recordCronRun(
        this.logger,
        'booking_automation',
        actionCount > 0
          ? { found: activePendingBookings.length, updated: actionCount, details: `cancelled=${cancelled.length} reminded=${reminded.length}` }
          : { found: 0, updated: 0 },
      );
      return { checked: activePendingBookings.length, cancelled, reminded };
    } catch (err) {
      recordCronRun(this.logger, 'booking_automation', { error: err });
      return { checked: 0, cancelled, reminded, error: err?.message };
    }
  }

  /**
   * Preserves StationOwner routes.ts checkAndCancelExpiredBookings() (Source Bug #6: unimported Refund throws
   * inside the loop and is caught silently by the outer catch).
   */
  async checkAndCancelExpiredBookings() {
    if (process.env.READ_ONLY_DB === 'true') return;
    const { Booking, User, WalletTransaction } = this.models;
    try {
      const now = Date.now();
      const upcomingBookings = await Booking.findAll({
        where: {
          status: { [Op.in]: ['confirmed', 'upcoming', 'pending', 'reserved', 'Confirmed', 'Upcoming', 'Pending', 'Reserved'] },
        },
      });
      for (const booking of upcomingBookings) {
        const startTimeMs = this._resolveBookingStartTimeMs(booking);
        if (!startTimeMs) continue;
        const diffMinutes = (startTimeMs - now) / (1000 * 60);
        const isReservedExpired = booking.reservedUntil && new Date(booking.reservedUntil).getTime() <= now;
        const isStartTimeExpired = diffMinutes <= -10;
        if (isStartTimeExpired || isReservedExpired) {
          const amountReserved = Number(booking.amountReserved || booking.limitAmount || booking.amount || 0);
          const netRefund = amountReserved;
          const durationMinutes = Math.max(0, Math.floor((now - startTimeMs) / 60000));
          await Booking.updateByPk(booking.id, {
            status: 'cancelled',
            cancelReason: 'no_show_expired',
            cancelRemarks: 'Auto-cancelled due to no-show (10 min timeout). Full amount refunded.',
            actualAmount: 0,
            gstAmount: 0,
            refundedAmount: netRefund,
            paymentStatus: netRefund > 0 ? 'refunded' : 'completed',
            durationMinutes,
          });
          if (netRefund > 0 && booking.userId) {
            const user = await User.findByPk(booking.userId);
            if (user) {
              const currentWallet = Number(user.walletBalance || 0);
              const newWallet = Math.round((currentWallet + netRefund) * 100) / 100;
              await User.updateByPk(user.id, { walletBalance: newWallet });
              await WalletTransaction.create({
                id: crypto.randomUUID(),
                userId: booking.userId,
                type: 'credit',
                amount: netRefund,
                title: 'No-show Booking Refund',
                category: 'refund',
                status: 'Success',
                description: 'No-show auto-refund (Full Refund)',
                reference: booking.id,
              }).catch(() => {});
            }
            // Source Bug #6 parity: Refund was never imported in apps/Server/src/stationOwner/routes.ts
            // causing ReferenceError caught by outer try/catch
            // eslint-disable-next-line no-undef
            await UnimportedRefund.create({
              id: crypto.randomUUID(),
              bookingId: booking.id,
              userId: booking.userId,
              amount: netRefund,
              reason: 'No-show auto-cancellation (10 min expiry) - Full Refund',
              status: 'approved',
            }).catch(() => {});
          }
        }
      }
    } catch {
      // silent fallback
    }
  }

  /**
   * 5-second live-session updater matching apps/Server/src/stationOwner/routes.ts:
   * runs expired no-show cancellation and refreshes Booking.durationMinutes + live telemetry
   * for active/ongoing/Charging sessions.
   */
  async runLiveSessionSimulationTick() {
    await this.checkAndCancelExpiredBookings();
    if (process.env.READ_ONLY_DB === 'true') return { checked: 0, updated: 0 };

    const { Booking } = this.models;
    try {
      const activeBookings = await Booking.findAll({
        where: {
          status: { [Op.in]: ['active', 'ongoing', 'Charging'] },
        },
      });

      let updated = 0;
      for (const b of activeBookings) {
        if (this.stationOwnerService?.isSessionStopped?.(b.id)) continue;

        const power = Number(b.power || 0);
        const newEnergy = Number(b.energy || 0);
        let durationMinutes = b.durationMinutes || 0;
        if (b.startTime) {
          const diffMs = Date.now() - new Date(b.startTime).getTime();
          durationMinutes = Math.max(0, Math.floor(diffMs / 60000));
        }

        if (Number(b.durationMinutes || 0) !== durationMinutes) {
          await Booking.updateByPk(b.id, { durationMinutes });
          updated += 1;
        }

        const bUpdated = { ...b, durationMinutes };
        const updatedMetrics = calculateSessionMetrics(bUpdated);
        const activeChargePercent = updatedMetrics.percentComplete;
        const liveTelemetry = formatLiveTelemetryPayload(bUpdated, updatedMetrics);

        this.liveSessionEmitter?.emitSessionUpdate?.({
          sessionId: b.id,
          energy: Number(newEnergy.toFixed(2)),
          power,
          duration: durationMinutes,
          status: 'charging',
          chargePercent: activeChargePercent,
          batteryLevel: activeChargePercent,
          battery: activeChargePercent,
          ...liveTelemetry,
        });
      }

      return { checked: activeBookings.length, updated };
    } catch (err) {
      this.logger.error?.('[LIVE SESSION TICK] Error:', err?.message || err);
      return { checked: 0, updated: 0, error: err?.message || String(err) };
    }
  }

  async runAutoSettlementCron(options = {}) {
    if (this._autoSettlementRunning) {
      return { skipped: true, reason: 'Auto-settlement cron already in progress', createdCount: 0, details: [] };
    }
    this._autoSettlementRunning = true;
    const results = [];
    const { User, Settlement } = this.models;
    const Tenant = this.repos.Tenant;

    try {
      await ensureSettlementColumns();
      const now = new Date();
      const window = getWeeklySettlementWindow(now);

      if (!options.force && window.istWeekday !== 1) {
        recordCronRun(this.logger, 'auto_settlement', { found: 0, updated: 0 });
        return {
          skipped: true,
          reason: `Scheduled for Monday IST (7-day cycle); current IST weekday=${window.istWeekday}`,
          weekKey: window.weekKey,
          createdCount: 0,
          details: [],
        };
      }

      const roleGroups = [
        {
          role: 'LAND_OWNER',
          where: {
            [Op.or]: [{ role: 'LAND_OWNER' }, { role: 'land_owner' }, { defaultRentAmount: { [Op.gt]: 0 } }],
          },
        },
        {
          role: 'STATION_OWNER',
          where: {
            [Op.or]: [{ role: 'STATION_OWNER' }, { role: 'station_owner' }],
          },
        },
        {
          role: 'ADMIN',
          where: {
            [Op.or]: [{ role: 'ADMIN' }, { role: 'admin' }],
          },
        },
      ];

      for (const group of roleGroups) {
        const users = await User.findAll({ where: group.where }).catch(() => []);
        for (const u of users) {
          const userId = String(u.id || '').trim();
          if (!userId) continue;

          try {
            const bank = {
              accountHolder: String(u.accountHolder || u.accountHolderName || u.name || '').trim(),
              bankName: String(u.bankName || '').trim(),
              accountNumber: String(u.accountNumber || '').trim(),
              ifsc: String(u.ifsc || u.ifscCode || '').trim().toUpperCase(),
            };
            const hasBank = Boolean(bank.bankName && bank.accountNumber && bank.ifsc);

            const cronMarker = `[AUTO-CRON:${window.weekKey}]`;
            const ownerCondition =
              group.role === 'LAND_OWNER'
                ? { [Op.or]: [{ landOwnerId: userId }, { ownerId: userId }], settlementType: 'LAND_OWNER' }
                : group.role === 'ADMIN'
                  ? { [Op.or]: [{ adminId: userId }, { ownerId: userId }], settlementType: 'ADMIN' }
                  : { ownerId: userId, settlementType: { [Op.in]: ['STATION_OWNER', null] } };

            const existingWeekAuto = await Settlement.findOne({
              where: {
                [Op.and]: [
                  ownerCondition,
                  { notes: { [Op.like]: `%${cronMarker}%` } },
                  { status: { [Op.in]: ['Paid', 'paid', 'Processing', 'processing', 'Approved', 'approved'] } },
                ],
              },
            }).catch(() => null);

            if (existingWeekAuto) {
              const exStatus = normalizePartnerStatus(existingWeekAuto.status);
              if (exStatus === 'Paid' || exStatus === 'Processing' || !options.force) {
                continue;
              }
            }

            if (!hasBank) {
              const preview = await computePartnerSettlementBalance(group.role, userId, { cutoffDate: window.cutoffEnd });
              if (preview.availableBalance > 0) {
                results.push({
                  type: group.role,
                  userId,
                  name: u.name || userId,
                  status: 'skipped_no_bank',
                  availableBalance: preview.availableBalance,
                  onHoldBalance: preview.onHoldBalance,
                });
              }
              continue;
            }

            let createdSettlement = null;
            const rejectedIds = [];
            let calcResult = null;
            let skippedBelowFee = null;

            try {
              await withTransaction(async (tx) => {
                const openManualRequests = await Settlement.findAll({
                  where: {
                    [Op.and]: [
                      ownerCondition,
                      {
                        status: {
                          [Op.in]: ['pending', 'Pending', 'approved', 'Approved', 'verified', 'Verified', 'forwarded', 'Forwarded'],
                        },
                      },
                      {
                        [Op.or]: [
                          { notes: { [Op.is]: null } },
                          { notes: { [Op.notLike]: '%[AUTO-CRON:%' } },
                        ],
                      },
                    ],
                  },
                  transaction: tx,
                });

                for (const reqRow of openManualRequests) {
                  const rStatus = normalizePartnerStatus(reqRow.status);
                  if (rStatus === 'Pending' || rStatus === 'Approved') {
                    await Settlement.updateByPk(
                      reqRow.id,
                      {
                        status: 'Rejected',
                        rejectionReason: `Auto-rejected: Consolidated into 7-day scheduled PayU bank settlement (${window.periodLabel})`,
                        notes: `${reqRow.notes ? String(reqRow.notes) + ' | ' : ''}Auto-rejected by ${cronMarker}`,
                      },
                      { transaction: tx }
                    );
                    rejectedIds.push(String(reqRow.id));
                  }
                }

                calcResult = await computePartnerSettlementBalance(group.role, userId, {
                  transaction: tx,
                  cutoffDate: window.cutoffEnd,
                });

                if (calcResult.availableBalance <= 0) {
                  return;
                }

                const tenantRow = await Tenant.findOne({ transaction: tx }).catch(() => null);
                const feeConfig = getTenantPayoutFeeConfig(tenantRow);
                const feeCalc = calculateSettlementPayoutFees(calcResult.availableBalance, {
                  role: group.role,
                  mode: 'payu',
                  feeConfig,
                });

                if (!feeCalc.isPayable) {
                  const err = new Error('BELOW_PAYOUT_FEE');
                  err.availableBalance = calcResult.availableBalance;
                  err.feeTotal = feeCalc.payoutGatewayFeeTotal;
                  throw err;
                }

                const rolePrefix = group.role === 'LAND_OWNER' ? 'LND' : group.role === 'ADMIN' ? 'ADM' : 'SO';
                const userSuffix = userId.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || '01';
                const rand = Math.floor(100 + Math.random() * 900);
                const autoId = `AUTO-${rolePrefix}-${window.weekKey.replace(/[^a-zA-Z0-9]/g, '')}-${userSuffix}-${rand}`;

                createdSettlement = await Settlement.create(
                  {
                    id: autoId,
                    ownerId: userId,
                    landOwnerId: group.role === 'LAND_OWNER' ? userId : null,
                    adminId: group.role === 'ADMIN' ? userId : null,
                    stationId: calcResult.primaryStationId || 'PLATFORM',
                    tenantId: u.tenantId ? String(u.tenantId) : '1',
                    amount: feeCalc.netPayable,
                    grossRevenue: feeCalc.grossAmount,
                    platformCommission: 0,
                    netPayable: feeCalc.netPayable,
                    commissionRate: `${group.role} Auto 7-Day`,
                    taxDeduction: feeCalc.tdsDeduction,
                    payoutGatewayFee: feeCalc.payoutGatewayFee,
                    payoutGatewayFeeGst: feeCalc.payoutGatewayFeeGst,
                    payoutGatewayFeeTotal: feeCalc.payoutGatewayFeeTotal,
                    period: window.periodLabel,
                    periodStart: window.cutoffStart,
                    periodEnd: window.cutoffEnd,
                    payoutMethod: 'BANK_TRANSFER',
                    status: 'Approved',
                    settlementType: group.role,
                    totalChargingUnits: 0,
                    notes: `${cronMarker} Automated 7-day PayU bank payout (${window.periodLabel}) | PayU Fee: ₹${feeCalc.payoutGatewayFeeTotal.toFixed(2)}`,
                  },
                  { transaction: tx }
                );
              });
            } catch (prepErr) {
              if (prepErr?.message === 'BELOW_PAYOUT_FEE') {
                skippedBelowFee = {
                  availableBalance: prepErr.availableBalance || 0,
                  feeTotal: prepErr.feeTotal || 0,
                };
              } else {
                throw prepErr;
              }
            }

            if (skippedBelowFee) {
              results.push({
                type: group.role,
                userId,
                name: u.name || userId,
                status: 'skipped_below_payout_fee',
                availableBalance: skippedBelowFee.availableBalance,
                requiredMinAboveFee: skippedBelowFee.feeTotal,
              });
              continue;
            }

            if (!createdSettlement) {
              if (rejectedIds.length > 0) {
                results.push({
                  type: group.role,
                  userId,
                  status: 'rejected_stale_only',
                  rejectedManualRequests: rejectedIds,
                  availableBalance: calcResult?.availableBalance || 0,
                  onHoldBalance: calcResult?.onHoldBalance || 0,
                });
              }
              continue;
            }

            const payoutRes = await executePayUSettlementPayout({
              settlement: createdSettlement,
              beneficiaryUser: u,
              paymentMode: 'IMPS',
              log: this.logger,
            });

            results.push({
              type: group.role,
              id: createdSettlement.id,
              userId,
              name: u.name || userId,
              grossRevenue: roundCurrency(Number(createdSettlement.grossRevenue) || 0),
              payoutGatewayFeeTotal: roundCurrency(Number(createdSettlement.payoutGatewayFeeTotal) || 0),
              netPayable: roundCurrency(Number(createdSettlement.netPayable) || 0),
              onHoldBalance: calcResult.onHoldBalance,
              rejectedManualRequests: rejectedIds,
              payoutStatus: payoutRes.status,
              payoutSuccess: payoutRes.success,
              payoutReference: payoutRes.merchantRefNo,
              utr: payoutRes.utr || null,
              message: payoutRes.message,
            });
          } catch (partnerErr) {
            emitDomainLog(this.logger, 'cron', 'error', `[AUTO-SETTLEMENT CRON] Error processing ${group.role} ${userId}: ${partnerErr?.message || partnerErr}`, {
              userId: String(userId),
              error: partnerErr instanceof Error ? partnerErr : undefined,
            });
            results.push({
              type: group.role,
              userId,
              status: 'error',
              error: partnerErr?.message || 'Unexpected error',
            });
          }
        }
      }
      const createdTotal = results.filter((r) => r.id).length;
      recordCronRun(this.logger, 'auto_settlement', { found: results.length, updated: createdTotal });
    } catch (err) {
      recordCronRun(this.logger, 'auto_settlement', { error: err });
    } finally {
      this._autoSettlementRunning = false;
    }

    return {
      createdCount: results.filter((r) => r.id).length,
      processedCount: results.length,
      details: results,
    };
  }

  async reconcileStaleBookings() {
    const STALE_THRESHOLD_MS = 2 * 60 * 60 * 1000;
    const { Booking } = this.models;
    try {
      const cutoff = new Date(Date.now() - STALE_THRESHOLD_MS);
      const staleBookings = await Booking.findAll({
        where: {
          finalMeterReceived: false,
          status: { [Op.in]: ['active', 'stopping'] },
          startTime: { [Op.lt]: cutoff },
        },
        order: [['startTime', 'ASC']],
        limit: 50,
      });

      if (staleBookings.length === 0) {
        recordCronRun(this.logger, 'reconcile_stale_bookings', { found: 0, updated: 0 });
        return [];
      }

      recordCronRun(this.logger, 'reconcile_stale_bookings', {
        found: staleBookings.length,
        updated: 0,
        details: 'manual_review_required',
      });
      emitDomainLog(
        this.logger,
        'charging',
        'warn',
        `[Reconcile] Found ${staleBookings.length} bookings with finalMeterReceived=false older than 2 h. Manual review required.`,
      );
      for (const bj of staleBookings) {
        emitDomainLog(
          this.logger,
          'charging',
          'warn',
          `[Reconcile] STALE BOOKING: id=${bj.id}, stationId=${bj.stationId}, chargerId=${bj.chargerId}, connectorId=${bj.connectorId}, linkedTxDbId=${bj.linkedTxDbId ?? 'null'}, userId=${bj.userId ?? 'null'}, startTime=${bj.startTime}, status=${bj.status}, energy=${bj.energy} kWh`,
          { bookingId: String(bj.id), userId: bj.userId ? String(bj.userId) : undefined, stationId: bj.stationId ? String(bj.stationId) : undefined },
        );
      }
      return staleBookings;
    } catch (err) {
      recordCronRun(this.logger, 'reconcile_stale_bookings', { error: err });
      return [];
    }
  }

  async dispatchOfferNotification(offer) {
    const { Notification, User, EvNotification, Offer } = this.models;
    try {
      const o = offer || {};
      const name = o.title || o.name || o.basicInfo?.name || `Special Offer: ${o.code}`;
      const code = o.code || o.basicInfo?.code || 'OFFER';
      const type = o.discountType || o.type || o.discount?.type || 'percentage';
      const value = o.value || o.discount?.discountValue || 0;
      const discountText = type === 'percentage' ? `${value}% OFF` : `₹${value} OFF`;
      const description = o.basicInfo?.description || `Get ${discountText} on your EV charging with code ${code}!`;

      const notifTitle = `🎉 Special Offer: ${name} (${code})!`;
      const notifMsg = `${description} Use promo code "${code}" at checkout.`;
      const notifId = `NOTIF-OFR-${Date.now()}`;

      await Notification.create({
        id: notifId,
        title: notifTitle,
        message: notifMsg,
        type: 'Push',
        audience: 'All Users',
        campaignName: name,
        status: 'sent',
        sentAt: new Date(),
      }).catch(() => {});

      const targetUsers = await User.findAll({ where: { role: 'EV_USER' } });
      await Promise.all(targetUsers.map(async (user) => {
        try {
          await EvNotification.create({
            id: crypto.randomUUID(),
            userId: user.id,
            type: 'special_offer',
            title: notifTitle,
            message: notifMsg,
            isRead: false,
            actionLabel: 'Use Offer',
            actionRef: code,
          });
          if (user.fcmToken) {
            await this.sendPushNotificationFn(user.id, {
              title: notifTitle,
              text: notifMsg,
              data: {
                type: 'OFFER_PROMOTION',
                offerId: String(o.id),
                offerCode: String(code),
                discountType: String(type),
                value: String(value),
              },
            }).catch(() => {});
          }
        } catch {
          // ignore per-user failure
        }
      }));

      const scheduleObj = typeof o.schedule === 'object' ? { ...(o.schedule || {}), notificationSent: true } : { notificationSent: true };
      if (o.id) {
        await Offer.updateByPk(o.id, { status: 'Active', schedule: scheduleObj });
      }
      this.liveSessionEmitter?.emitOfferNotification?.({
        id: notifId,
        title: notifTitle,
        message: notifMsg,
        offerCode: code,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      this.logger.error?.('Failed to dispatch offer notification:', err);
    }
  }

  async runOfferScheduleCron() {
    const { Offer } = this.models;
    let updatedCount = 0;
    try {
      const now = new Date();
      const scheduledOffers = await Offer.findAll({ where: { status: 'Scheduled' } });
      for (const o of scheduledOffers) {
        const validFromDate = o.validFrom ? new Date(o.validFrom) : null;
        const sched = o.schedule || {};
        let targetTime = validFromDate;
        if (sched.startDate) {
          const timeStr = sched.startTime || '00:00';
          targetTime = new Date(`${sched.startDate}T${timeStr}:00`);
        }
        if (targetTime && targetTime <= now && !sched.notificationSent) {
          await this.dispatchOfferNotification(o);
          updatedCount += 1;
        }
      }

      const activeOffers = await Offer.findAll({ where: { status: 'Active' } });
      for (const o of activeOffers) {
        const sched = o.schedule || {};
        let endTime = null;
        if (sched.endDate) {
          const timeStr = sched.endTime || '23:59';
          endTime = new Date(`${sched.endDate}T${timeStr}:00`);
        } else if (o.validTo) {
          endTime = new Date(o.validTo);
        }
        if (endTime && endTime <= now) {
          const updated = await Offer.updateByPk(o.id, { status: 'Expired' });
          this.liveSessionEmitter?.emitOfferCreated?.(updated || { ...o, status: 'Expired' });
          updatedCount += 1;
        }
      }
      recordCronRun(this.logger, 'offer_schedule', { found: updatedCount, updated: updatedCount });
    } catch (err) {
      recordCronRun(this.logger, 'offer_schedule', { error: err });
    }
  }

  async _getScopeForAdminId(adminId) {
    if (!adminId) return { ownerIds: null, evUserIds: null };
    const { User, Station, Booking } = this.models;

    let adminUser = await User.findByPk(adminId).catch(() => null);
    if (!adminUser) {
      adminUser = await User.findOne({
        where: {
          [Op.or]: [{ userCode: adminId }, { email: adminId }, { mobile: adminId }, { id: adminId }],
        },
      }).catch(() => null);
    }

    const adminKeys = [adminId];
    if (adminUser) {
      if (adminUser.id && !adminKeys.includes(String(adminUser.id))) adminKeys.push(String(adminUser.id));
      if (adminUser.email && !adminKeys.includes(String(adminUser.email))) adminKeys.push(String(adminUser.email));
      if (adminUser.userCode && !adminKeys.includes(String(adminUser.userCode))) adminKeys.push(String(adminUser.userCode));
      if (adminUser.name && !adminKeys.includes(String(adminUser.name))) adminKeys.push(String(adminUser.name));
    }

    const assignedStationIds = Array.isArray(adminUser?.assignedStations || adminUser?.stations)
      ? (adminUser.assignedStations || adminUser.stations).map((s) => String(s)).filter(Boolean)
      : [];
    const assignedOwnerIds = Array.isArray(adminUser?.assignedOwners || adminUser?.owners)
      ? (adminUser.assignedOwners || adminUser.owners).map((o) => String(o)).filter(Boolean)
      : [];

    const OWNER_ROLES_SCOPE = ['STATION_OWNER', 'station_owner', 'Station Owner', 'StationOwner', 'STATIONOWNER', 'owner', 'OWNER'];
    const stationOwners = await User.findAll({
      where: {
        role: { [Op.or]: [{ [Op.in]: OWNER_ROLES_SCOPE }, { [Op.iLike]: '%owner%' }] },
        [Op.or]: [
          { createdBy: { [Op.in]: adminKeys } },
          { assignedAdminId: { [Op.in]: adminKeys } },
          { adminId: { [Op.in]: adminKeys } },
          { parentAdminId: { [Op.in]: adminKeys } },
          ...(assignedOwnerIds.length > 0 ? [{ id: { [Op.in]: assignedOwnerIds } }, { userCode: { [Op.in]: assignedOwnerIds } }] : []),
        ],
      },
    }).catch(() => []);

    const allOwnerKeys = [...new Set([...assignedOwnerIds, ...stationOwners.map((o) => String(o.id))])];
    const stationsForAdmin = await Station.findAll({
      where: {
        [Op.or]: [
          { adminId: { [Op.in]: adminKeys } },
          ...(allOwnerKeys.length > 0 ? [{ ownerId: { [Op.in]: allOwnerKeys } }] : []),
          ...(assignedStationIds.length > 0 ? [{ id: { [Op.in]: assignedStationIds } }] : []),
        ],
      },
    }).catch(() => []);

    const ownerIds = [...new Set([...allOwnerKeys, ...stationsForAdmin.map((s) => String(s.ownerId)).filter(Boolean)])];
    const stationIds = [...new Set([...assignedStationIds, ...stationsForAdmin.map((s) => String(s.id))])];

    const bookingWhere = [];
    if (stationIds.length > 0) bookingWhere.push({ stationId: { [Op.in]: stationIds } });
    if (ownerIds.length > 0) bookingWhere.push({ ownerId: { [Op.in]: ownerIds } });
    if (adminKeys.length > 0) bookingWhere.push({ adminId: { [Op.in]: adminKeys } });

    const bookings = bookingWhere.length > 0
      ? await Booking.findAll({ where: { [Op.or]: bookingWhere }, attributes: ['userId', 'customerPhone', 'customerEmail'] }).catch(() => [])
      : [];

    const rawBookingUserIds = [...new Set(bookings.map((b) => String(b.userId)).filter(Boolean))];
    const rawBookingPhones = [...new Set(bookings.map((b) => String(b.customerPhone)).filter(Boolean))];
    const rawBookingEmails = [...new Set(bookings.map((b) => String(b.customerEmail)).filter(Boolean))];

    const userOrConditions = [
      { createdBy: { [Op.in]: adminKeys } },
      { assignedAdminId: { [Op.in]: adminKeys } },
      { adminId: { [Op.in]: adminKeys } },
    ];
    if (ownerIds.length > 0) {
      userOrConditions.push({ createdBy: { [Op.in]: ownerIds } }, { ownerId: { [Op.in]: ownerIds } });
    }
    if (rawBookingUserIds.length > 0) {
      userOrConditions.push({ id: { [Op.in]: rawBookingUserIds } }, { userCode: { [Op.in]: rawBookingUserIds } });
    }
    if (rawBookingPhones.length > 0) {
      userOrConditions.push({ mobile: { [Op.in]: rawBookingPhones } }, { phone: { [Op.in]: rawBookingPhones } });
    }
    if (rawBookingEmails.length > 0) {
      userOrConditions.push({ email: { [Op.in]: rawBookingEmails } });
    }

    const EV_USER_ROLES_SCOPE = [
      'EV_USER', 'ev_user', 'EV User', 'EvUser', 'EVUSER', 'user', 'USER', 'B2C_USER', 'B2B_USER',
      'DRIVER', 'driver', 'Driver', 'ev_driver', 'EV_DRIVER', 'EV_Driver', 'customer', 'CUSTOMER', 'Customer',
    ];
    const evUsers = await User.findAll({
      where: {
        role: {
          [Op.or]: [
            { [Op.in]: EV_USER_ROLES_SCOPE },
            { [Op.iLike]: '%user%' },
            { [Op.iLike]: '%driver%' },
            { [Op.iLike]: '%customer%' },
          ],
        },
        [Op.or]: userOrConditions,
      },
      attributes: ['id'],
    }).catch(() => []);

    return {
      ownerIds,
      evUserIds: [...new Set([...rawBookingUserIds, ...evUsers.map((u) => String(u.id))])],
    };
  }

  async dispatchCampaignNotification(notif) {
    const { User, EvNotification } = this.models;
    try {
      const adminId = notif.createdByAdminId || null;
      const audience = notif.audience || 'All Users';

      let isSuperAdmin = String(notif.createdByRole || '').toUpperCase() === 'SUPER_ADMIN';
      if (!isSuperAdmin && !adminId) {
        isSuperAdmin = true;
      } else if (!isSuperAdmin && adminId) {
        const creatorUser = await User.findByPk(adminId).catch(() => null);
        if (creatorUser) {
          const creatorRole = String(creatorUser.role || '').toUpperCase();
          isSuperAdmin = creatorRole === 'SUPER_ADMIN' || creatorRole === 'SUPERADMIN' || creatorRole === 'SUPER_ADMINISTRATOR' || adminId === 'SA_001';
        }
      }

      const scope = isSuperAdmin ? { ownerIds: null, evUserIds: null } : await this._getScopeForAdminId(adminId);

      const OWNER_ROLES = ['STATION_OWNER', 'station_owner', 'Station Owner', 'StationOwner', 'STATIONOWNER', 'owner', 'OWNER'];
      const EV_USER_ROLES = [
        'EV_USER', 'ev_user', 'EV User', 'EvUser', 'EVUSER', 'user', 'USER', 'B2C_USER', 'B2B_USER',
        'DRIVER', 'driver', 'Driver', 'ev_driver', 'EV_DRIVER', 'EV_Driver', 'customer', 'CUSTOMER', 'Customer',
      ];
      const ADMIN_ROLES = ['ADMIN', 'admin', 'Admin', 'ADMINISTRATOR', 'administrator', 'scoped_admin', 'SCOPED_ADMIN'];
      const TECH_ROLES = ['TECHNICIAN', 'technician', 'Technician', 'tech', 'TECH'];
      const ALL_SYSTEM_ROLES = [...OWNER_ROLES, ...EV_USER_ROLES, ...ADMIN_ROLES, ...TECH_ROLES];
      const ACTIVE_STATUSES = ['Active', 'active', 'Approved', 'approved', 'Available', 'available', 'ACTIVE', 'APPROVED'];
      const INACTIVE_STATUSES = ['Inactive', 'inactive', 'Suspended', 'suspended', 'Deactivated', 'deactivated', 'Blocked', 'blocked', 'INACTIVE', 'BLOCKED'];

      const activeStatusFilter = {
        [Op.or]: [
          { [Op.in]: ACTIVE_STATUSES },
          { [Op.eq]: null },
          { [Op.eq]: '' },
          { [Op.notIn]: INACTIVE_STATUSES },
        ],
      };

      const userQuery = {};
      const normAudience = String(audience || '').trim().toLowerCase();

      if (normAudience === 'admins' || normAudience === 'admin' || (normAudience.includes('admin') && !normAudience.includes('all users'))) {
        userQuery.role = {
          [Op.and]: [
            { [Op.or]: [{ [Op.in]: ADMIN_ROLES }, { [Op.iLike]: '%admin%' }] },
            { [Op.notIn]: ['SUPER_ADMIN', 'superadmin', 'Super Admin', 'super_admin', 'SUPERADMIN'] },
          ],
        };
      } else if (normAudience === 'technicians' || normAudience === 'technician' || normAudience.includes('tech')) {
        userQuery.role = { [Op.or]: [{ [Op.in]: TECH_ROLES }, { [Op.iLike]: '%tech%' }] };
      } else if (normAudience.includes('active') && (normAudience.includes('ev') || normAudience.includes('mobile') || normAudience.includes('driver') || normAudience.includes('user'))) {
        userQuery.role = { [Op.or]: [{ [Op.in]: EV_USER_ROLES }, { [Op.iLike]: '%user%' }, { [Op.iLike]: '%driver%' }, { [Op.iLike]: '%customer%' }] };
        userQuery.status = activeStatusFilter;
        if (!isSuperAdmin) {
          userQuery.id = scope.evUserIds?.length > 0 ? { [Op.in]: scope.evUserIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('owner') || normAudience.includes('station')) {
        userQuery.role = { [Op.or]: [{ [Op.in]: OWNER_ROLES }, { [Op.iLike]: '%owner%' }] };
        if (!isSuperAdmin) {
          userQuery.id = scope.ownerIds?.length > 0 ? { [Op.in]: scope.ownerIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('driver') || normAudience.includes('ev user') || normAudience.includes('mobile') || normAudience === 'ev users') {
        userQuery.role = { [Op.or]: [{ [Op.in]: EV_USER_ROLES }, { [Op.iLike]: '%user%' }, { [Op.iLike]: '%driver%' }, { [Op.iLike]: '%customer%' }] };
        if (!isSuperAdmin) {
          userQuery.id = scope.evUserIds?.length > 0 ? { [Op.in]: scope.evUserIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('inactive')) {
        userQuery.status = { [Op.in]: INACTIVE_STATUSES };
        if (!isSuperAdmin) {
          const allowedIds = [...(scope.ownerIds || []), ...(scope.evUserIds || [])];
          if (allowedIds.length > 0) {
            userQuery.id = { [Op.in]: allowedIds };
            userQuery.role = { [Op.or]: [{ [Op.in]: [...OWNER_ROLES, ...EV_USER_ROLES] }, { [Op.iLike]: '%owner%' }, { [Op.iLike]: '%user%' }] };
          } else {
            userQuery.id = 'NO_AUTHORIZED_USERS_FOUND';
          }
        } else {
          userQuery.role = { [Op.in]: ALL_SYSTEM_ROLES };
        }
      } else if (!isSuperAdmin) {
        const allowedIds = [...(scope.ownerIds || []), ...(scope.evUserIds || [])];
        if (allowedIds.length > 0) {
          userQuery.id = { [Op.in]: allowedIds };
          userQuery.role = { [Op.or]: [{ [Op.in]: [...OWNER_ROLES, ...EV_USER_ROLES] }, { [Op.iLike]: '%owner%' }, { [Op.iLike]: '%user%' }] };
        } else {
          userQuery.id = 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else {
        userQuery.role = { [Op.in]: ALL_SYSTEM_ROLES };
      }

      const targetUsers = await User.findAll({ where: userQuery });
      if (targetUsers.length === 0) return;

      const rawType = String(notif.type || notif.channel || '').toLowerCase();
      const isEmail = rawType.includes('email') || rawType.includes('mail');
      const isPush = rawType.includes('push') || rawType === '' || rawType.includes('sms') || isEmail;
      const senderLabel = isSuperAdmin ? 'Super Admin' : 'Admin';
      const emailSubject = notif.subject || notif.title || notif.campaignName || 'Important Update';

      await Promise.all(targetUsers.map((user, idx) => {
        if (adminId && String(user.id) === String(adminId)) return Promise.resolve();
        return EvNotification.create({
          id: `EV-NOTIF-${Date.now()}-${idx}-${Math.floor(Math.random() * 9999)}`,
          userId: String(user.id),
          title: isEmail ? `Mail Received from ${senderLabel}` : (notif.title || notif.campaignName || 'New Notification'),
          message: isEmail ? `Mail Received from ${senderLabel} (${emailSubject})` : (notif.message || ''),
          type: isEmail ? 'Email' : (notif.type || 'Push'),
          category: 'campaign',
          isRead: false,
          createdAt: new Date(),
        }).catch(() => {});
      }));

      if (isPush) {
        const usersWithToken = targetUsers.filter((u) => Boolean(u.fcmToken) && (!adminId || String(u.id) !== String(adminId)));
        await Promise.allSettled(usersWithToken.map((user) => this.sendPushNotificationFn(user.id, {
          title: isEmail ? `Mail Received from ${senderLabel}` : (notif.title || notif.campaignName || 'New Notification'),
          text: isEmail ? `Mail Received from ${senderLabel} (${emailSubject})` : (notif.message || ''),
          data: {
            campaignName: notif.campaignName || notif.title || '',
            notifId: notif.id || '',
            type: isEmail ? 'EMAIL_NOTIFICATION' : 'CAMPAIGN',
          },
        })));
      }

      if (isEmail) {
        const safeHeading = escapeHtml(notif.title || emailSubject);
        const safeBody = escapeHtml(notif.message || '').replace(/\n/g, '<br/>');
        const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="text-align: center; padding-bottom: 20px; border-bottom: 2px solid #1da039;">
            <h1 style="color: #1da039; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 0.5px;">${escapeHtml(getBrandConfig().shortName.toUpperCase())}</h1>
            <p style="color: #64748b; margin: 4px 0 0 0; font-size: 13px; font-weight: 600;">OFFICIAL ANNOUNCEMENT</p>
          </div>
          <div style="padding: 24px 0;">
            <h2 style="color: #1e293b; font-size: 20px; font-weight: 700; margin-top: 0; margin-bottom: 16px;">${safeHeading}</h2>
            <div style="color: #334155; font-size: 15px; line-height: 1.6; white-space: pre-wrap;">${safeBody}</div>
          </div>
          <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; margin-top: 24px; text-align: center; color: #94a3b8; font-size: 12px;">
            <p style="margin: 0;">&copy; 2026 ${escapeHtml(getBrandConfig().shortName)}. All rights reserved.</p>
          </div>
        </div>`;
        const emailUsers = targetUsers.filter((u) => Boolean(u.email));
        await Promise.allSettled(emailUsers.map((user) => this.sendEmailCustomFn(user.email, emailSubject, html)));
      }

      try {
        const globalIo = globalThis.__appSocketIo || globalThis.__jakharSocketIo;
        if (globalIo) {
          const notifPayload = {
            id: notif.id,
            title: isEmail ? `Mail Received from ${senderLabel}` : (notif.title || notif.campaignName),
            message: isEmail ? `Mail Received from ${senderLabel} (${emailSubject})` : notif.message,
            type: isEmail ? 'Email' : notif.type,
            channel: notif.channel || (isEmail ? 'Email' : 'Push'),
            category: 'campaign',
            isCampaign: true,
            createdByRole: notif.createdByRole,
            createdByAdminId: notif.createdByAdminId,
            createdAt: new Date(),
          };
          const emitToRoom = (room, ev, payload) => {
            try { globalIo.to(room).emit(ev, payload); } catch { /* ignore */ }
            try { globalIo.of('/live-sessions').to(room).emit(ev, payload); } catch { /* ignore */ }
            try { globalIo.of('/overview').to(room).emit(ev, payload); } catch { /* ignore */ }
          };
          targetUsers.forEach((u) => {
            if (adminId && String(u.id) === String(adminId)) return;
            emitToRoom(`user_${u.id}`, 'new_notification', notifPayload);
          });
          if (normAudience === 'admins' || normAudience === 'admin' || (normAudience.includes('admin') && !normAudience.includes('all users'))) {
            emitToRoom('role_ADMIN', 'new_notification', notifPayload);
          }
          if (normAudience === 'technicians' || normAudience === 'technician' || normAudience.includes('tech')) {
            emitToRoom('role_TECHNICIAN', 'new_notification', notifPayload);
          }
          if (normAudience.includes('owner') || normAudience.includes('station')) {
            emitToRoom('role_STATION_OWNER', 'new_notification', notifPayload);
          }
          if (adminId) emitToRoom(`user_${adminId}`, 'campaign_created', notifPayload);
          if (isSuperAdmin) emitToRoom('role_SUPER_ADMIN', 'campaign_created', notifPayload);
        }
      } catch {
        // ignore socket errors
      }
    } catch (err) {
      this.logger.error?.('[CAMPAIGN DISPATCH] Failed:', err);
    }
  }

  async runNotificationScheduleCron() {
    const { Notification } = this.models;
    let dispatchedCount = 0;
    try {
      const now = new Date();
      const scheduledNotifications = await Notification.findAll({
        where: { status: { [Op.in]: ['scheduled', 'Scheduled'] } },
      });

      for (const notif of scheduledNotifications) {
        if (!notif.scheduleDate || !notif.scheduleTime) continue;

        let dateStr = String(notif.scheduleDate || '').trim();
        const ddmmyyyy = dateStr.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
        if (ddmmyyyy) {
          dateStr = `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
        } else {
          const yyyymmdd = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
          if (yyyymmdd) {
            dateStr = `${yyyymmdd[1]}-${yyyymmdd[2].padStart(2, '0')}-${yyyymmdd[3].padStart(2, '0')}`;
          }
        }

        let timeStr = String(notif.scheduleTime || '').trim();
        const h12Match = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (h12Match) {
          let h = parseInt(h12Match[1], 10);
          const m = h12Match[2];
          const ampm = h12Match[3].toUpperCase();
          if (ampm === 'PM' && h !== 12) h += 12;
          if (ampm === 'AM' && h === 12) h = 0;
          timeStr = `${String(h).padStart(2, '0')}:${m}`;
        } else {
          const h24Match = timeStr.match(/^(\d{1,2}):(\d{2})/);
          if (!h24Match) continue;
          timeStr = `${String(parseInt(h24Match[1], 10)).padStart(2, '0')}:${h24Match[2]}`;
        }

        const hasTimezone = timeStr.includes('+') || timeStr.includes('Z');
        const isoStr = hasTimezone ? `${dateStr}T${timeStr}` : `${dateStr}T${timeStr}:00+05:30`;
        let scheduledTime = new Date(isoStr);
        if (Number.isNaN(scheduledTime.getTime())) {
          scheduledTime = new Date(`${dateStr}T${timeStr}:00`);
        }
        if (Number.isNaN(scheduledTime.getTime())) continue;

        if (scheduledTime <= now) {
          await Notification.updateByPk(notif.id, { status: 'Sent', sentAt: new Date() });
          this.dispatchCampaignNotification(notif).catch(() => {});
          dispatchedCount += 1;
        }
      }
      recordCronRun(this.logger, 'notification_schedule', { found: dispatchedCount, updated: dispatchedCount });
    } catch (err) {
      recordCronRun(this.logger, 'notification_schedule', { error: err });
    }
  }

  async runAllCronTasks() {
    await this.runFailSafeCron();
    await this.runBookingAutomationCron();
    const settlements = await this.runAutoSettlementCron({ force: false, triggerSource: 'CRON_RUN' });
    return {
      success: true,
      message: 'Background cron tasks executed successfully',
      settlements,
      executedAt: new Date().toISOString(),
    };
  }

  startTimers() {
    this.stopTimers();
    this._timers.push(setInterval(() => { this.runFailSafeCron().catch(() => {}); }, 60_000));
    this._timers.push(setInterval(() => { this.runLiveSessionSimulationTick().catch(() => {}); }, 5_000));
    this._timers.push(setInterval(() => { this.runBookingAutomationCron().catch(() => {}); }, 10_000));
    this._timers.push(setInterval(() => { this.runAutoSettlementCron({ force: false }).catch(() => {}); }, 60_000));
    this._timers.push(setInterval(() => {
      this.runOfferScheduleCron().catch(() => {});
      this.runNotificationScheduleCron().catch(() => {});
    }, 15_000));
    this._timers.push(setInterval(() => { this.reconcileStaleBookings().catch(() => {}); }, 30 * 60_000));
  }

  stopTimers() {
    for (const t of this._timers) clearInterval(t);
    this._timers = [];
  }
}
