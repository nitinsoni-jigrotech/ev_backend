import crypto from 'node:crypto';
import { EventGroup, OCPPVersion, OCPP_CallAction } from '../../common/config/constants.js';
import { Op, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';
import { liveSessionEmitter } from '../../common/utils/validation.js';
import {
  AbstractModule,
  AuthorizationStatusEnum,
  ErrorCode,
  MessageOrigin,
  OcppCacheNamespace,
  OcppError,
  getAppHooks,
} from '../base.js';
import { OCPP1_6_Mapper } from '../mappers.js';
import { RealTimeAuthorizer } from '../evdriver/RealTimeAuthorizer.js';
import { CostCalculator } from './CostCalculator.js';
import { CostNotifier } from './CostNotifier.js';
import { SignedMeterValuesUtil } from './SignedMeterValuesUtil.js';
import { StatusNotificationService } from './StatusNotificationService.js';
import { TransactionService } from './TransactionService.js';
import {
  checkChargerClockDrift,
  emitChargerStream,
  emitSessionSummary,
  recordAuthRejection,
  recordSessionEndOrigin,
  resolveSessionEndOrigin,
  trackMeterAnomaly,
} from '../utils/chargerFaultDetector.js';
import {
  DEFAULT_ADMIN_SHARE_RATE,
  DEFAULT_OWNER_SHARE_RATE,
  calculateSessionFinancials,
  resolveCommissionAndFeeRates,
} from './financialBridge.js';

const predictiveAutoStopTimers = new Map();
const triggerMessageCooldowns = new Map();
const zombieStopAttempts = new Map();

export function clearPredictiveAutoStopTimer(bookingId) {
  if (predictiveAutoStopTimers.has(bookingId)) {
    clearTimeout(predictiveAutoStopTimers.get(bookingId));
    predictiveAutoStopTimers.delete(bookingId);
  }
}

export function clearAllPredictiveAutoStopTimers() {
  for (const timer of predictiveAutoStopTimers.values()) {
    clearTimeout(timer);
  }
  predictiveAutoStopTimers.clear();
  triggerMessageCooldowns.clear();
  zombieStopAttempts.clear();
}

export class TransactionsModule extends AbstractModule {
  constructor(
    config,
    cache,
    fileStorage,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repositories = null,
    realTimeAuthorizer = null,
    authorizers = [],
    appModels = null,
  ) {
    super(
      config,
      cache,
      handler,
      sender,
      EventGroup.Transactions,
      logger,
      ocppValidator,
    );

    const store = repositories || new RepositoryStore(this._logger);
    this._appModels = appModels;
    this._requests = config.modules?.transactions?.requests ?? [];
    this._responses = config.modules?.transactions?.responses ?? [];
    this._fileStorage = fileStorage;

    this._transactionEventRepository = store.transactionEventRepository;
    this._authorizeRepository = store.authorizationRepository;
    this._deviceModelRepository = store.deviceModelRepository;
    this._componentRepository = store.componentRepository;
    this._locationRepository = store.locationRepository;
    this._tariffRepository = store.tariffRepository;
    this._reservationRepository = store.reservationRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;
    this._chargingProfileRepository = store.chargingProfileRepository;

    this._authorizers = authorizers || [];
    this._realTimeAuthorizer =
      realTimeAuthorizer ||
      new RealTimeAuthorizer(this._locationRepository, this._config, this._logger);

    this._signedMeterValuesUtil = new SignedMeterValuesUtil(
      fileStorage,
      config,
      this._logger,
      store.chargingStationSecurityInfoRepository,
    );

    this._sendCostUpdatedOnMeterValue =
      config.modules?.transactions?.sendCostUpdatedOnMeterValue;
    this._costUpdatedInterval = config.modules?.transactions?.costUpdatedInterval;

    this._transactionService = new TransactionService(
      this._transactionEventRepository,
      this._authorizeRepository,
      this._locationRepository,
      this._reservationRepository,
      this._ocppMessageRepository,
      this._realTimeAuthorizer,
      this._authorizers,
      this._logger,
    );

    this._statusNotificationService = new StatusNotificationService(
      this._componentRepository,
      this._deviceModelRepository,
      this._locationRepository,
      this._cache,
      this._logger,
    );

    this._costCalculator = new CostCalculator(
      this._tariffRepository,
      this._transactionService,
      this._logger,
    );

    this._costNotifier = new CostNotifier(
      this,
      this._transactionEventRepository,
      this._costCalculator,
      this._logger,
    );

    this._scheduledAutoStops = new Map();
    this._registerHandlers();
  }

  _registerHandlers() {
    const ocpp2Versions = [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1];

    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.TransactionEvent,
      this._handleTransactionEvent,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.MeterValues,
      this._handleMeterValues,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.StatusNotification,
      this._handleStatusNotification,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.CostUpdated,
      this._handleCostUpdated,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.GetTransactionStatus,
      this._handleGetTransactionStatus,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_1],
      OCPP_CallAction.NotifySettlement,
      this._handleNotifySettlement,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_1],
      OCPP_CallAction.SetDefaultTariff,
      this._handleSetDefaultTariff,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetTariffs,
      this._handleGetTariffs,
    );

    // OCPP 1.6 handlers
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.StatusNotification,
      this._handleOcpp16StatusNotification,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.MeterValues,
      this._handleOcpp16MeterValues,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.StartTransaction,
      this._handleOcpp16StartTransaction,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.StopTransaction,
      this._handleOcpp16StopTransaction,
    );
  }

  get transactionEventRepository() {
    return this._transactionEventRepository;
  }

  get authorizeRepository() {
    return this._authorizeRepository;
  }

  get deviceModelRepository() {
    return this._deviceModelRepository;
  }

  get tariffRepository() {
    return this._tariffRepository;
  }

  get ocppMessageRepository() {
    return this._ocppMessageRepository;
  }

  async shutdown() {
    this._costNotifier.stopAll();
    clearAllPredictiveAutoStopTimers();
    for (const timer of this._scheduledAutoStops.values()) {
      clearTimeout(timer);
    }
    this._scheduledAutoStops.clear();
    await super.shutdown();
  }

  async _resolveBookingConnectorNumber(booking) {
    const raw = booking?.connectorId;
    const s = raw == null ? '' : String(raw).trim();
    if (s === '' || s === '0') return null;
    if (/^\d+$/.test(s)) {
      const n = parseInt(s, 10);
      return n > 0 ? n : null;
    }
    try {
      const { ConnectorType } = createAppModels(this._logger);
      if (booking.chargerId) {
        const recs = await ConnectorType.findAll({
          where: { chargerId: booking.chargerId },
          orderBy: [['createdAt', 'ASC']],
        });
        const idx = recs.findIndex((c) => c.id === s);
        if (idx !== -1) return idx + 1;
      }
    } catch (err) {
      this._logger?.warn?.(`Failed to resolve booking connector number for "${s}":`, err);
    }
    const n = parseInt(s, 10);
    return !isNaN(n) && n > 0 ? n : null;
  }

  async _pickBookingForConnector(bookings, connectorId) {
    if (!bookings || bookings.length === 0) return null;
    if (connectorId != null && Number(connectorId) > 0) {
      let legacyMatch = null;
      for (const b of bookings) {
        const bConn = await this._resolveBookingConnectorNumber(b);
        if (bConn === Number(connectorId)) return b;
        if (bConn == null && !legacyMatch) legacyMatch = b;
      }
      if (legacyMatch) return legacyMatch;
      return null;
    }
    if (bookings.length === 1) return bookings[0];
    return null;
  }

  async _findActiveBookingForStationOrTx(
    ocppConnectionName,
    transactionId,
    _tenantId = 1,
    connectorId = null,
    txDbId = null,
    allowCompleted = false,
  ) {
    try {
      const { Booking, Charger, Station } = createAppModels(this._logger);
      const txStr = transactionId != null ? transactionId.toString() : null;
      const ACTIVE = ['active', 'stopping', 'starting'];

      // Step 0: Direct linkedTxDbId lookup
      if (txDbId != null && Number(txDbId) > 0) {
        const bookingByDbId = await Booking.findOne({
          where: { linkedTxDbId: txDbId },
        });
        if (bookingByDbId) {
          return bookingByDbId;
        }
      }

      // Step 1: Primary lookup by OCPP transactionId string
      if (txStr) {
        const cleanedTx = txStr.replace(/[^0-9]/g, '');
        const paddedTx = cleanedTx ? cleanedTx.padStart(5, '0') : '';
        const txWhere = {
          [Op.or]: [
            { id: txStr },
            { transactionId: txStr },
            ...(paddedTx ? [{ transactionId: { [Op.like]: `%-${paddedTx}` } }] : []),
            ...(cleanedTx ? [{ transactionId: { [Op.like]: `%-${cleanedTx}` } }] : []),
          ],
        };

        let bookingByTx = await Booking.findOne({
          where: {
            status: { [Op.in]: ACTIVE },
            ...txWhere,
          },
          orderBy: [['createdAt', 'DESC']],
        });

        if (!bookingByTx && allowCompleted) {
          const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
          bookingByTx = await Booking.findOne({
            where: {
              status: 'completed',
              updatedAt: { [Op.gte]: since24h },
              [Op.and]: [
                {
                  [Op.or]: [
                    { chargerId: ocppConnectionName },
                    { stationId: ocppConnectionName },
                  ],
                },
                txWhere,
              ],
            },
            orderBy: [['createdAt', 'DESC']],
          });
        }

        if (bookingByTx) {
          if (connectorId != null && Number(connectorId) > 0) {
            const bConn = await this._resolveBookingConnectorNumber(bookingByTx);
            if (bConn === null || bConn === connectorId) {
              return bookingByTx;
            }
          } else {
            return bookingByTx;
          }
        }
      }

      // Step 2: Direct lookup by chargerId or stationId
      let candidates = await Booking.findAll({
        where: {
          status: { [Op.in]: ACTIVE },
          [Op.or]: [
            { chargerId: ocppConnectionName },
            { stationId: ocppConnectionName },
          ],
        },
        orderBy: [['createdAt', 'DESC']],
      });
      let picked = await this._pickBookingForConnector(candidates, connectorId);
      if (picked) return picked;

      // Step 3: Hardware mapping via Charger
      const charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { ocppId: ocppConnectionName },
            { id: ocppConnectionName },
            { name: ocppConnectionName },
          ],
        },
      });
      if (charger) {
        candidates = await Booking.findAll({
          where: {
            status: { [Op.in]: ACTIVE },
            [Op.or]: [
              { chargerId: charger.id },
              { stationId: charger.stationId },
            ],
          },
          orderBy: [['createdAt', 'DESC']],
        });
        picked = await this._pickBookingForConnector(candidates, connectorId);
        if (picked) return picked;
      }

      // Step 4: Station mapping
      const station = await Station.findOne({
        where: {
          [Op.or]: [
            { id: ocppConnectionName },
            { name: ocppConnectionName },
          ],
        },
      });
      if (station) {
        candidates = await Booking.findAll({
          where: {
            status: { [Op.in]: ACTIVE },
            stationId: station.id,
          },
          orderBy: [['createdAt', 'DESC']],
        });
        picked = await this._pickBookingForConnector(candidates, connectorId);
        if (picked) return picked;
      }
    } catch (err) {
      this._logger?.error?.(`Error resolving active booking for ${ocppConnectionName}:`, err);
    }
    return null;
  }

  async _resendStopForZombieTransaction(tenantId, ocppConnectionName, transaction) {
    try {
      const transactionId = transaction.transactionId;
      const closedAt = transaction.endTime
        ? new Date(transaction.endTime).getTime()
        : transaction.updatedAt
          ? new Date(transaction.updatedAt).getTime()
          : 0;
      if (!closedAt || Date.now() - closedAt < 180_000) return;

      const key = `${ocppConnectionName}:${transactionId}`;
      const now = Date.now();
      const rec = zombieStopAttempts.get(key) ?? { count: 0, last: 0 };
      if (now - rec.last < 60_000) return;
      if (rec.count >= 10) return;
      rec.count += 1;
      rec.last = now;
      zombieStopAttempts.set(key, rec);

      const numericTxId = parseInt(String(transactionId).replace(/[^0-9]/g, ''), 10);
      if (isNaN(numericTxId)) return;

      this._logger?.warn?.(
        `[ZOMBIE STOP] Charger ${ocppConnectionName} still metering closed transaction ${transactionId} (attempt ${rec.count}/10). Re-sending RemoteStopTransaction.`,
      );
      await this.sendCall(
        ocppConnectionName,
        tenantId,
        OCPPVersion.OCPP1_6,
        OCPP_CallAction.RemoteStopTransaction,
        { transactionId: numericTxId },
      );
    } catch (err) {
      this._logger?.warn?.('[ZOMBIE STOP] Failed to re-send stop for zombie transaction:', err);
    }
  }

  async _sendAutoStopTxProfile(tenantId, ocppConnectionName, transactionId, evseId, _ocppVersion) {
    try {
      const activeBooking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        transactionId,
        tenantId,
        evseId,
      );

      if (!activeBooking) {
        this._logger?.info?.(
          `[Auto-Stop] No active app booking found for tx ${transactionId} on station ${ocppConnectionName} (RFID Card / Local session). Skipping SetChargingProfile.`,
        );
        return;
      }

      if (
        activeBooking &&
        (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))
      ) {
        const { Booking } = createAppModels(this._logger);
        await Booking.updateByPk(activeBooking.id, {
          transactionId: transactionId.toString(),
          status: 'active',
          isLive: true,
        });
      }

      this._logger?.info?.(
        `[Auto-Stop Layer 1] SetChargingProfile is currently disabled/commented out for transaction ${transactionId}`,
      );
    } catch (err) {
      this._logger?.error?.('Failed to set auto-stop TxProfile and backup timer', err);
    }
  }

  async _handleTransactionEvent(message) {
    this._logger.debug('Transaction event received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const isOcpp21 = message.protocol === OCPPVersion.OCPP2_1;

    const transactionEvent = message.payload;
    const transactionId = transactionEvent.transactionInfo.transactionId;
    checkChargerClockDrift(this._logger, ocppConnectionName, transactionEvent.timestamp, {
      action: 'TransactionEvent',
    });
    let response;
    let transaction;

    if (Array.isArray(transactionEvent.meterValue)) {
      for (const mv of transactionEvent.meterValue) {
        for (const sv of mv.sampledValue ?? []) {
          const meas = sv.measurand || 'Energy.Active.Import.Register';
          const val = Number(sv.value);
          if (!Number.isNaN(val) && (meas.includes('Energy.Active.Import') || meas === 'Energy.Active.Import.Register')) {
            const unit = sv.unitOfMeasure?.unit || sv.unit || 'Wh';
            const kwhVal = unit === 'Wh' || unit === 'W' ? val / 1000.0 : val;
            trackMeterAnomaly(this._logger, ocppConnectionName, {
              transactionId,
              connectorId: transactionEvent.evse?.connectorId ?? transactionEvent.evse?.id ?? null,
              kwhValue: kwhVal,
            });
          }
        }
      }
    }

    if (transactionEvent.idToken) {
      if (isOcpp21) {
        response = await this._transactionService.authorizeOcpp21IdToken(
          tenantId,
          transactionEvent,
          message.context,
        );
      } else {
        response = await this._transactionService.authorizeOcpp201IdToken(
          tenantId,
          transactionEvent,
          message.context,
        );
      }
    }

    try {
      transaction =
        await this._transactionEventRepository.createOrUpdateTransactionByTransactionEventAndStationId(
          tenantId,
          message.payload,
          ocppConnectionName,
        );
    } catch (error) {
      if (
        error?.code === '23503' ||
        error?.name === 'SequelizeForeignKeyConstraintError'
      ) {
        await this.sendCallErrorWithMessage(
          message,
          new OcppError(
            message.context.correlationId,
            ErrorCode.PropertyConstraintViolation,
            'Referenced entity does not exist.',
          ),
        );
        return;
      }
      throw error;
    }

    if (message.payload.reservationId) {
      await this._transactionService.deactivateReservation(
        tenantId,
        transactionId,
        message.payload.reservationId,
        ocppConnectionName,
      );
    }
    await this.deactivateOtherActiveTransactionsAtEvse201(
      tenantId,
      transactionId,
      ocppConnectionName,
      transactionEvent,
    );

    if (response) {
      if (
        transactionEvent.eventType === 'Started' &&
        transactionEvent.transactionInfo.remoteStartId &&
        isOcpp21
      ) {
        const remoteStartId = transactionEvent.transactionInfo.remoteStartId;
        try {
          const cacheKey = `remotestart:${tenantId}:${ocppConnectionName}:${remoteStartId}`;
          const cachedLimitStr = await this._cache.get(cacheKey, OcppCacheNamespace.Other);
          if (cachedLimitStr) {
            const remoteStartLimit = JSON.parse(cachedLimitStr);
            if (
              remoteStartLimit.maxCost != null ||
              remoteStartLimit.maxEnergy != null ||
              remoteStartLimit.maxTime != null ||
              remoteStartLimit.maxSoC != null
            ) {
              response.transactionLimit = {};
              if (remoteStartLimit.maxCost != null) {
                response.transactionLimit.maxCost = remoteStartLimit.maxCost;
              }
              if (remoteStartLimit.maxEnergy != null) {
                response.transactionLimit.maxEnergy = remoteStartLimit.maxEnergy;
              }
              if (remoteStartLimit.maxTime != null) {
                response.transactionLimit.maxTime = remoteStartLimit.maxTime;
              }
              if (remoteStartLimit.maxSoC != null) {
                response.transactionLimit.maxSoC = remoteStartLimit.maxSoC;
              }
              await this._cache.remove(cacheKey, OcppCacheNamespace.Other);
            }
          }
        } catch (error) {
          this._logger.error(
            `Failed to read remote start transaction limit from cache for remoteStartId ${remoteStartId}`,
            error,
          );
        }
      }

      if (isOcpp21 && transaction) {
        const stationTransactionLimit = message.payload.transactionInfo?.transactionLimit;
        this._syncTransactionLimitToResponse(
          response,
          transaction,
          stationTransactionLimit,
          ocppConnectionName,
          transactionId,
        );
      }

      if (
        transactionEvent.eventType === 'Started' &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted &&
        isOcpp21 &&
        transactionEvent.idToken?.type === 'DirectPayment'
      ) {
        if (!response.transactionLimit && transactionEvent.evse?.id != null) {
          try {
            const cacheKey = `webpayment:${tenantId}:${ocppConnectionName}:${transactionEvent.evse.id}`;
            const cachedLimitsStr = await this._cache.get(cacheKey, OcppCacheNamespace.Other);
            if (cachedLimitsStr) {
              const qrLimits = JSON.parse(cachedLimitsStr);
              if (
                qrLimits.maxCost != null ||
                qrLimits.maxTime != null ||
                qrLimits.maxEnergy != null
              ) {
                response.transactionLimit = {};
                if (qrLimits.maxCost != null) response.transactionLimit.maxCost = qrLimits.maxCost;
                if (qrLimits.maxTime != null) response.transactionLimit.maxTime = qrLimits.maxTime;
                if (qrLimits.maxEnergy != null) {
                  response.transactionLimit.maxEnergy = qrLimits.maxEnergy;
                }
                await this._cache.remove(cacheKey, OcppCacheNamespace.Other);
              }
            }
          } catch (error) {
            this._logger.error('Failed to read QR payment limits from cache', error);
          }
        }

        if (!response.transactionLimit) {
          try {
            const authAmountAttributes = await this._deviceModelRepository.readAllByQuerystring(
              tenantId,
              {
                tenantId,
                ocppConnectionName,
                component_name: 'PaymentCtrlr',
                variable_name: 'AuthorizationAmount',
                type: 'Actual',
              },
            );
            if (authAmountAttributes.length > 0 && authAmountAttributes[0].value) {
              const authorizationAmount = parseFloat(authAmountAttributes[0].value);
              if (!isNaN(authorizationAmount) && authorizationAmount > 0) {
                response.transactionLimit = { maxCost: authorizationAmount };
              }
            }
          } catch (error) {
            this._logger.error(
              'Failed to read PaymentCtrlr.AuthorizationAmount from device model',
              error,
            );
          }
        }
      }

      if (isOcpp21 && transaction) {
        await this._persistTransactionLimitToDb(
          tenantId,
          response,
          transactionId,
          ocppConnectionName,
        );
      }

      await this.sendCallResultWithMessage(message, response);

      if (
        transactionEvent.eventType === 'Started' &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted
      ) {
        await this._emitLiveSessionStart(
          ocppConnectionName,
          transactionId,
          transactionEvent.timestamp || new Date(),
          transactionEvent.evse?.id,
          transaction?.id ?? null,
        );
        this._sendAutoStopTxProfile(
          tenantId,
          ocppConnectionName,
          transactionId,
          transactionEvent.evse?.id ?? 0,
          OCPPVersion.OCPP2_0_1,
        );
      }

      if (
        transactionEvent.eventType === 'Started' &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted &&
        this._costUpdatedInterval
      ) {
        this._costNotifier.notifyWhileActive(
          ocppConnectionName,
          transactionId,
          tenantId,
          this._costUpdatedInterval,
        );
      }
      return;
    }

    // No idToken on TransactionEvent (Updated / Ended / anonymous)
    const emptyResponse = {};

    if (isOcpp21 && transaction) {
      const stationTransactionLimit = message.payload.transactionInfo?.transactionLimit;
      this._syncTransactionLimitToResponse(
        emptyResponse,
        transaction,
        stationTransactionLimit,
        ocppConnectionName,
        transactionId,
      );
    }

    if (message.payload.eventType === 'Updated') {
      if (
        transaction &&
        transaction.isActive &&
        transaction.totalKwh &&
        this._sendCostUpdatedOnMeterValue
      ) {
        emptyResponse.totalCost = await this._costCalculator.calculateTotalCost(
          tenantId,
          transaction.connectorId,
          transaction.totalKwh,
          ocppConnectionName,
        );
      }

      if (isOcpp21 && transaction && transaction.isActive) {
        if (
          transactionEvent.triggerReason === 'LimitSet' &&
          transactionEvent.transactionInfo?.transactionLimit?.maxCost != null
        ) {
          const newMaxCost = transactionEvent.transactionInfo.transactionLimit.maxCost;
          try {
            const updatedLimit = {
              ...(transaction.transactionLimit ?? {}),
              maxCost: newMaxCost,
            };
            await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
              tenantId,
              { transactionLimit: updatedLimit },
              transactionId,
              ocppConnectionName,
            );
          } catch (error) {
            this._logger.error(
              `Failed to store updated maxCost for transaction ${transactionId}`,
              error,
            );
          }
        }
      }

      if (isOcpp21 && transaction && transaction.isActive && transactionEvent.triggerReason === 'TxResumed') {
        this._logger.info(
          `Transaction ${transactionId} resumed after power loss on station ${ocppConnectionName}.`,
        );
      }
    }

    if (message.payload.eventType === 'Ended' && transaction?.totalKwh) {
      emptyResponse.totalCost = await this._costCalculator.calculateTotalCost(
        tenantId,
        transaction.connectorId,
        transaction.totalKwh,
        ocppConnectionName,
      );
    }

    if (transactionEvent.eventType === 'Started' || transactionEvent.eventType === 'Ended') {
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'transactions',
        'info',
        `TransactionEvent(${transactionEvent.eventType}) txId=${transactionId} totalKwh=${Number(transaction?.totalKwh || 0).toFixed(3)} stopReason=${transactionEvent.transactionInfo?.stoppedReason || 'none'}`,
      );
    }

    if (
      isOcpp21 &&
      transactionEvent.eventType === 'Ended' &&
      (transactionEvent.triggerReason === 'StopAuthorized' ||
        transactionEvent.triggerReason === 'EVConnectTimeout') &&
      (!transaction?.totalKwh || transaction.totalKwh <= 0)
    ) {
      const tariffEnabled = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
        tenantId,
        ocppConnectionName,
        component_name: 'TariffCostCtrlr',
        variable_name: 'Enabled',
        variable_instance: 'Tariff',
        type: 'Actual',
      });
      if (tariffEnabled.length === 0 || !tariffEnabled[0].value) {
        emptyResponse.totalCost = 0;
      }
    }

    if (emptyResponse.totalCost && transaction) {
      await this._transactionEventRepository.updateTransactionTotalCostById(
        tenantId,
        emptyResponse.totalCost,
        transaction.id,
      );
    }

    if (message.payload.eventType === 'Ended' && transaction) {
      try {
        const settlementByCSMSAttrs = await this._deviceModelRepository.readAllByQuerystring(
          tenantId,
          {
            tenantId,
            ocppConnectionName,
            component_name: 'PaymentCtrlr',
            variable_name: 'SettlementByCSMS',
            type: 'Actual',
          },
        );
        const settlementByCSMS =
          settlementByCSMSAttrs.length > 0 &&
          String(settlementByCSMSAttrs[0].value || '').toLowerCase() === 'true';
        if (settlementByCSMS) {
          const totalCost = emptyResponse.totalCost ?? transaction.totalCost;
          this._logger.info?.(
            `SettlementByCSMS is true for station ${ocppConnectionName}, transaction ${transaction.transactionId}. CSMS should settle totalCost=${totalCost} with PSP.`,
          );
        }
      } catch (err) {
        this._logger.error?.('Failed to check PaymentCtrlr.SettlementByCSMS from device model', err);
      }
    }

    if (message.payload.eventType === 'Ended' && transaction) {
      this._finalizeBooking(
        tenantId,
        ocppConnectionName,
        transactionId,
        transaction.totalKwh || 0,
        transactionEvent.evse?.id,
        transaction?.id ?? null,
        {
          stopReason: transactionEvent.transactionInfo?.stoppedReason || transactionEvent.triggerReason || null,
          stopTime: transactionEvent.timestamp || new Date().toISOString(),
          idTag: transactionEvent.idToken?.idToken || null,
          totalCostOverride: emptyResponse.totalCost ?? transaction.totalCost ?? null,
        },
      ).catch((err) => this._logger.error('Failed to finalize booking for ended transaction:', err));
    }

    if (transactionEvent.meterValue) {
      const meterValuesValid = await this._signedMeterValuesUtil.validateMeterValues(
        tenantId,
        ocppConnectionName,
        transactionEvent.meterValue,
      );
      if (!meterValuesValid) {
        this._logger.warn(
          'One or more MeterValues in this TransactionEvent have an invalid signature.',
        );
      }
    }

    if (isOcpp21 && transaction) {
      await this._persistTransactionLimitToDb(
        tenantId,
        emptyResponse,
        transactionId,
        ocppConnectionName,
      );
    }

    if (message.payload.eventType === 'Updated' && transaction && transaction.isActive) {
      try {
        const { Booking, Station } = createAppModels(this._logger);
        const activeBooking = await this._findActiveBookingForStationOrTx(
          ocppConnectionName,
          transaction.transactionId,
          tenantId,
          transactionEvent.evse?.id,
        );

        if (activeBooking && transaction.totalKwh != null) {
          const currentEnergy = Number(transaction.totalKwh);
          let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
          if (!activeBooking.ratePerKwh && activeBooking.stationId) {
            const station = await Station.findByPk(activeBooking.stationId);
            if (station?.pricePerUnit) rate = Number(station.pricePerUnit);
          }

          const sessionCharge = Number(activeBooking.sessionCharge || 0);
          const convenienceFee = Number(activeBooking.convenienceFee || 0);
          const gstPercent = Number(activeBooking.gstPercent ?? 18);
          const baseCost = currentEnergy * rate + sessionCharge + convenienceFee;
          const currentAmount = baseCost + baseCost * (gstPercent / 100);

          let newSoC;
          let currentPower;
          if (message.payload.meterValue) {
            for (const mv of message.payload.meterValue) {
              for (const sv of mv.sampledValue ?? []) {
                const measurand = sv.measurand;
                const value = Number(sv.value);
                if (!isNaN(value)) {
                  if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                    newSoC = value;
                  } else if (measurand === 'Power.Active.Import') {
                    const unit = sv.unit || 'W';
                    currentPower = unit === 'W' || unit === 'Wh' ? value / 1000.0 : value;
                  }
                }
              }
            }
          }

          const updatePayload = {
            energy: currentEnergy,
            currentCost: currentAmount,
          };
          if (newSoC !== undefined && !isNaN(newSoC)) updatePayload.chargePercent = newSoC;
          if (currentPower !== undefined && !isNaN(currentPower)) {
            updatePayload.currentPower = currentPower;
          }

          await Booking.updateByPk(activeBooking.id, updatePayload);

          try {
            const hooks = getAppHooks();
            hooks.recordMeterHeartbeat?.(activeBooking.id, currentEnergy);
          } catch (hbErr) {
            this._logger.error('Failed to record meter heartbeat (2.0.1):', hbErr);
          }

          try {
            const duration = activeBooking.startTime
              ? Math.round((Date.now() - new Date(activeBooking.startTime).getTime()) / 60000)
              : 0;
            liveSessionEmitter.emitSessionUpdate({
              sessionId: activeBooking.id,
              energy: currentEnergy,
              power: currentPower ?? activeBooking.power ?? 0,
              duration,
              vehicleSoC: updatePayload.chargePercent ?? activeBooking.chargePercent,
            });
          } catch (err) {
            this._logger.error('Failed to emit live session update (2.0.1):', err);
          }

          const limitKwh = activeBooking.limitKwh;
          const limitAmount =
            activeBooking.limitAmount || activeBooking.amount || activeBooking.amountReserved;
          const currentCostVal = currentAmount;

          let limitReached = false;
          let targetEnergyKwh = 0;

          if (limitKwh && Number(limitKwh) > 0) {
            targetEnergyKwh = Number(limitKwh);
            if (currentEnergy >= targetEnergyKwh) limitReached = true;
            if (limitAmount && limitAmount > 0 && currentCostVal >= limitAmount) {
              limitReached = true;
            }
          } else if (limitAmount && limitAmount > 0) {
            const amountWithoutGST = limitAmount / (1 + gstPercent / 100);
            const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
            if (amountForEnergy > 0) {
              targetEnergyKwh = amountForEnergy / (Number(activeBooking.ratePerKwh) || 20);
              if (currentEnergy >= targetEnergyKwh) limitReached = true;
            }
            if (currentCostVal >= limitAmount) limitReached = true;
          }

          if (
            (updatePayload.chargePercent && Number(updatePayload.chargePercent) >= 100) ||
            (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100)
          ) {
            limitReached = true;
          }

          if (!limitReached && targetEnergyKwh > currentEnergy && activeBooking?.id) {
            const currentPowerVal = Number(currentPower ?? activeBooking.power ?? 0);
            this._evaluatePredictiveAutoStop(
              activeBooking,
              currentEnergy,
              targetEnergyKwh,
              currentPowerVal,
              ocppConnectionName,
              tenantId,
              message.protocol,
              transactionId,
            ).catch((err) =>
              this._logger.warn('Failed predictive auto-stop evaluation (2.0.1):', err),
            );
          }

          if (limitReached && activeBooking.status === 'active') {
            const updatedRows = await Booking.updateAll(
              { status: 'stopping' },
              { id: activeBooking.id, status: 'active' },
            );
            if (updatedRows.length > 0) {
              recordSessionEndOrigin(activeBooking.id, 'auto-stop');
              recordSessionEndOrigin(String(transactionId), 'auto-stop');
              if (message.protocol === OCPPVersion.OCPP1_6) {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP1_6,
                  OCPP_CallAction.RemoteStopTransaction,
                  { transactionId: isNaN(parseInt(transactionId, 10)) ? 0 : parseInt(transactionId, 10) },
                );
              } else {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP2_0_1,
                  OCPP_CallAction.RequestStopTransaction,
                  { transactionId: transactionId.toString() },
                );
              }
            }
          }
        } else if (!activeBooking && transaction.totalKwh != null) {
          try {
            const currentEnergy = Number(transaction.totalKwh);
            const duration = transaction.createdAt
              ? Math.round((Date.now() - new Date(transaction.createdAt).getTime()) / 60000)
              : 0;
            let currentPower;
            let currentSoC;
            for (const mv of message.payload.meterValue ?? []) {
              for (const sv of mv.sampledValue ?? []) {
                const value = Number(sv.value);
                if (!isNaN(value)) {
                  if (sv.measurand === 'SoC' || sv.measurand === 'StateOfCharge') {
                    currentSoC = value;
                  } else if (sv.measurand === 'Power.Active.Import') {
                    const unit = sv.unit || 'W';
                    currentPower = unit === 'W' || unit === 'Wh' ? value / 1000.0 : value;
                  }
                }
              }
            }
            liveSessionEmitter.emitSessionUpdate({
              sessionId: transactionId,
              energy: currentEnergy,
              power: currentPower ?? 0,
              duration,
              chargePercent: currentSoC,
            });
          } catch (err) {
            this._logger.error('Failed to emit guest live session update (2.0.1):', err);
          }
        }
      } catch (err) {
        this._logger.error('Failed to process software auto-stop limit check', err);
      }
    }

    await this.sendCallResultWithMessage(message, emptyResponse);
  }

  async _handleMeterValues(message) {
    this._logger.debug('MeterValues received:', message);
    const meterValues = message.payload.meterValue;
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const evseId = message.payload.evseId;
    checkChargerClockDrift(this._logger, ocppConnectionName, meterValues?.[0]?.timestamp, {
      action: 'MeterValues',
    });
    const { OrphanedTelemetry, Booking } = createAppModels(this._logger);

    if (evseId === 0) {
      await OrphanedTelemetry.create({
        id: crypto.randomUUID(),
        stationId: ocppConnectionName,
        connectorId: null,
        reportedTransactionId: null,
        reason: 'no_transaction_id',
        rawPayload: message.payload,
      });
      await this._transactionService.createMeterValues(tenantId, meterValues);
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    const activeTransaction =
      await this._transactionEventRepository.getActiveTransactionByStationIdAndEvseId(
        tenantId,
        ocppConnectionName,
        evseId,
      );

    if (!activeTransaction) {
      await OrphanedTelemetry.create({
        id: crypto.randomUUID(),
        stationId: ocppConnectionName,
        connectorId: evseId !== 0 ? evseId : null,
        reportedTransactionId: null,
        reason: 'no_matching_transaction',
        rawPayload: message.payload,
      });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    if (this._sendCostUpdatedOnMeterValue) {
      const meterValuesCreated = await this._transactionService.createMeterValues(
        tenantId,
        meterValues,
        activeTransaction.id,
        activeTransaction.transactionId,
        activeTransaction.tariffId,
      );
      await this._transactionService.recalculateTotalKwh(activeTransaction, meterValuesCreated);
      await this._costNotifier.calculateCostAndNotify(activeTransaction, tenantId);
    } else {
      await this._transactionService.createMeterValues(tenantId, meterValues);
    }

    try {
      const activeBooking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        activeTransaction.transactionId,
        tenantId,
        evseId,
        null,
        true,
      );
      if (
        activeBooking &&
        (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))
      ) {
        await Booking.updateByPk(activeBooking.id, {
          transactionId: activeTransaction.transactionId.toString(),
        }).catch(() => {});
      }

      if (activeBooking && meterValues && meterValues.length > 0) {
        let extractedEnergy;
        let extractedSoC;
        let extractedPower;

        for (const mv of meterValues) {
          for (const sv of mv.sampledValue ?? []) {
            const measurand = sv.measurand || 'Energy.Active.Import.Register';
            const val = Number(sv.value);
            if (!isNaN(val)) {
              if (
                measurand.includes('Energy.Active.Import') ||
                measurand === 'Energy.Active.Import.Register'
              ) {
                const unit = sv.unit || 'Wh';
                extractedEnergy = unit === 'Wh' || unit === 'W' ? val / 1000.0 : val;
                trackMeterAnomaly(this._logger, ocppConnectionName, {
                  transactionId: activeTransaction.transactionId,
                  connectorId: evseId,
                  kwhValue: extractedEnergy,
                });
              } else if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                extractedSoC = val;
              } else if (measurand === 'Power.Active.Import') {
                const unit = sv.unit || 'W';
                extractedPower = unit === 'W' || unit === 'Wh' ? val / 1000.0 : val;
              }
            }
          }
        }
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'transactions',
          'info',
          `MeterValues txId=${activeTransaction.transactionId} evseId=${evseId} kwh=${extractedEnergy !== undefined ? extractedEnergy.toFixed(3) : 'na'}${extractedSoC !== undefined ? ` soc=${extractedSoC}%` : ''}`,
        );

        let finalEnergy = activeBooking.energy;
        let finalAmount = activeBooking.amount;
        let finalChargePercent = activeBooking.chargePercent;
        let hasUpdates = false;

        if (extractedEnergy !== undefined) {
          const startTx = await this._transactionEventRepository.startTransaction.findOne({
            where: { transactionDatabaseId: activeTransaction.id },
          });
          const startMeterKwh = (startTx?.meterStart ?? 0) / 1000.0;
          const sessionEnergy = Math.max(0, extractedEnergy - startMeterKwh);

          if (sessionEnergy > (activeBooking.energy || 0)) {
            const rate = activeBooking.ratePerKwh || 10;
            finalEnergy = sessionEnergy;
            finalAmount = sessionEnergy * rate;
            hasUpdates = true;

            await Booking.updateAll(
              { energy: finalEnergy, currentCost: finalAmount },
              {
                id: activeBooking.id,
                [Op.or]: [{ energy: { [Op.lt]: finalEnergy } }, { energy: null }],
              },
            );
            activeBooking.energy = finalEnergy;
            activeBooking.currentCost = finalAmount;
          }
        }

        if (extractedSoC !== undefined) {
          finalChargePercent = extractedSoC;
          hasUpdates = true;
          await Booking.updateAll(
            { chargePercent: finalChargePercent },
            {
              id: activeBooking.id,
              [Op.or]: [{ chargePercent: { [Op.lt]: finalChargePercent } }, { chargePercent: null }],
            },
          );
          activeBooking.chargePercent = finalChargePercent;
        }

        if (extractedPower !== undefined && !isNaN(extractedPower)) {
          hasUpdates = true;
          await Booking.updateByPk(activeBooking.id, { currentPower: extractedPower });
          activeBooking.currentPower = extractedPower;
        }

        if (hasUpdates) {
          try {
            getAppHooks().recordMeterHeartbeat?.(activeBooking.id, activeBooking.energy);
          } catch (hbErr) {
            this._logger.warn(`Failed to record meter heartbeat (2.0.1)`, hbErr);
          }

          try {
            liveSessionEmitter.emitSessionUpdate({
              sessionId: activeBooking.id,
              energy: activeBooking.energy,
              power: extractedPower ?? activeBooking.power ?? 0,
              duration: activeBooking.startTime
                ? Math.round((Date.now() - new Date(activeBooking.startTime).getTime()) / 60000)
                : 0,
              chargePercent: finalChargePercent,
            });
          } catch (emitErr) {
            this._logger.warn(`Failed to emit live session update (2.0.1)`, emitErr);
          }

          const limitKwh = activeBooking.limitKwh;
          const limitAmount =
            activeBooking.limitAmount || activeBooking.amount || activeBooking.amountReserved;
          const currentEnergy = Number(activeBooking.energy || 0);
          const currentCostVal = Number(activeBooking.currentCost || 0);
          let limitReached = false;

          if (limitKwh && limitKwh > 0) {
            if (currentEnergy >= limitKwh) limitReached = true;
          } else if (limitAmount && limitAmount > 0) {
            const rate = Number(activeBooking.ratePerKwh) || 18;
            const sessionCharge = Number(activeBooking.sessionCharge || 0);
            const convenienceFee = Number(activeBooking.convenienceFee || 0);
            const gstPercent = Number(activeBooking.gstPercent ?? 18);
            const amountWithoutGST = limitAmount / (1 + gstPercent / 100);
            const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
            if (amountForEnergy > 0 && currentEnergy >= amountForEnergy / rate) {
              limitReached = true;
            }
            if (currentCostVal >= limitAmount) limitReached = true;
          }

          if (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100) {
            limitReached = true;
          }

          if (activeBooking.status === 'stopping' && !limitReached) {
            const powerVal = extractedPower ?? activeBooking.power ?? 0;
            if (
              powerVal > 0.1 ||
              (finalEnergy !== undefined && finalEnergy > Number(activeBooking.energy || 0))
            ) {
              await Booking.updateAll(
                { status: 'active' },
                { id: activeBooking.id, status: 'stopping' },
              );
              activeBooking.status = 'active';
            }
          }

          if (limitReached && activeBooking.status === 'active') {
            const updatedRows = await Booking.updateAll(
              { status: 'stopping' },
              { id: activeBooking.id, status: 'active' },
            );
            if (updatedRows.length > 0) {
              await this.sendCall(
                ocppConnectionName,
                tenantId,
                OCPPVersion.OCPP2_0_1,
                OCPP_CallAction.RequestStopTransaction,
                { transactionId: activeTransaction.transactionId.toString() },
              ).catch((stopErr) =>
                this._logger.error(
                  `[Auto-Stop 2.0.1 MeterValues] Failed to send RequestStopTransaction:`,
                  stopErr,
                ),
              );
            }
          }
        }
      }
    } catch (bookingErr) {
      this._logger.error('Failed to update active booking from MeterValues handler:', bookingErr);
    }

    const meterValuesValid = await this._signedMeterValuesUtil.validateMeterValues(
      tenantId,
      ocppConnectionName,
      meterValues,
    );
    if (!meterValuesValid) {
      throw new OcppError(
        message.context.correlationId,
        ErrorCode.SecurityError,
        'One or more MeterValues have an invalid signature.',
      );
    }

    await this.sendCallResultWithMessage(message, {});
  }

  async _handleStatusNotification(message) {
    this._logger.debug('StatusNotification received:', message);
    this._statusNotificationService
      .processStatusNotification(
        message.context.tenantId,
        message.context.ocppConnectionName,
        message.payload,
      )
      .catch((error) => this._logger.error('Failed to process status notification', error));

    await this.sendCallResultWithMessage(message, {});
  }

  _handleCostUpdated(message) {
    this._logger.debug('CostUpdated response received:', message);
  }

  async _handleGetTransactionStatus(message) {
    this._logger.debug('GetTransactionStatus response received:', message);
    const response = message.payload;
    if (response.ongoingIndicator !== null && response.ongoingIndicator !== undefined) {
      await this._transactionService.updateTransactionStatus(
        message.context.tenantId,
        message.context.ocppConnectionName,
        message.context.correlationId,
        response.ongoingIndicator,
      );
    }
  }

  async _handleNotifySettlement(message) {
    this._logger.debug('NotifySettlementRequest received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;

    const isSettled = request.status === 'Settled';
    const isRejected = request.status === 'Rejected';
    const isFailed = request.status === 'Failed';
    const isCancelled = request.status === 'Canceled';

    if (!isSettled && !isRejected && !isFailed && !isCancelled) {
      throw new OcppError(
        message.context.correlationId,
        ErrorCode.PropertyConstraintViolation,
        `Invalid settlement status: ${request.status}. Must be one of 'Settled', 'Rejected', 'Canceled' or 'Failed'.`,
      );
    }

    if (request.transactionId) {
      try {
        const settlementData = {
          pspRef: request.pspRef,
          status: request.status,
          settlementAmount: request.settlementAmount,
          settlementTime: request.settlementTime,
          statusInfo: request.statusInfo,
        };
        if (isSettled) {
          settlementData.receiptId = request.receiptId;
          settlementData.receiptUrl = request.receiptUrl;
          settlementData.vatNumber = request.vatNumber;
        }

        const existingTransaction =
          await this._transactionEventRepository.readTransactionByStationIdAndTransactionId(
            tenantId,
            ocppConnectionName,
            request.transactionId,
          );
        const existingCustomData = existingTransaction?.customData ?? {};

        await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
          tenantId,
          {
            customData: {
              ...existingCustomData,
              settlement: settlementData,
            },
          },
          request.transactionId,
          ocppConnectionName,
        );
      } catch (error) {
        this._logger.error(
          `Failed to store settlement data for transaction ${request.transactionId}`,
          error,
        );
      }
    }

    const response = {};
    if (isSettled) {
      try {
        const receiptByCSMSAttributes = await this._deviceModelRepository.readAllByQuerystring(
          tenantId,
          {
            tenantId,
            ocppConnectionName,
            component_name: 'PaymentCtrlr',
            variable_name: 'ReceiptByCSMS',
            type: 'Actual',
          },
        );
        const receiptByCSMS =
          receiptByCSMSAttributes.length > 0 &&
          receiptByCSMSAttributes[0].value?.toLowerCase() === 'true';

        if (receiptByCSMS) {
          const receiptBaseUrl = this._config.modules?.transactions?.receiptBaseUrl;
          if (receiptBaseUrl) {
            const receiptId = request.transactionId
              ? `${ocppConnectionName}-${request.transactionId}-${request.pspRef}`
              : `${ocppConnectionName}-${request.pspRef}`;
            response.receiptUrl = `${receiptBaseUrl}/${encodeURIComponent(receiptId)}`;
            response.receiptId = receiptId;
          }
        }
      } catch (error) {
        this._logger.error('Failed to read PaymentCtrlr.ReceiptByCSMS from device model', error);
      }
    }

    await this.sendCallResultWithMessage(message, response);

    const finalReceiptUrl = response.receiptUrl ?? request.receiptUrl;
    if (isSettled && finalReceiptUrl) {
      try {
        const displayMessageId = Date.now() % 2147483647;
        await this.sendCall(
          ocppConnectionName,
          tenantId,
          OCPPVersion.OCPP2_1,
          OCPP_CallAction.SetDisplayMessage,
          {
            message: {
              id: displayMessageId,
              priority: 'AlwaysFront',
              transactionId: request.transactionId,
              message: {
                format: 'URI',
                content: finalReceiptUrl,
              },
            },
          },
        );
      } catch (error) {
        this._logger.error(
          `Failed to send SetDisplayMessageRequest to station ${ocppConnectionName}`,
          error,
        );
      }
    }
  }

  async _handleOcpp16StatusNotification(message) {
    this._logger.debug('StatusNotification request received:', message);
    try {
      await this._statusNotificationService.processOcpp16StatusNotification(
        message.context.tenantId,
        message.context.ocppConnectionName,
        message.payload,
      );
    } catch (error) {
      this._logger.warn(
        `[STATUS_WARN] Handled status notification exception for station '${message.context.ocppConnectionName}', connId=${message.payload?.connectorId}:`,
        error,
      );
    }
    await this.sendCallResultWithMessage(message, {});
  }

  async _handleOcpp16MeterValues(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const connectorId = message.payload.connectorId;
    const transactionId = message.payload.transactionId;
    const meterValues = message.payload.meterValue;
    checkChargerClockDrift(this._logger, ocppConnectionName, meterValues?.[0]?.timestamp, {
      action: 'MeterValues',
    });
    const { OrphanedTelemetry, Booking, Station } = createAppModels(this._logger);

    if (transactionId == null) {
      await OrphanedTelemetry.create({
        id: crypto.randomUUID(),
        stationId: ocppConnectionName,
        connectorId,
        reportedTransactionId: null,
        reason: 'no_transaction_id',
        rawPayload: message.payload,
      });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    let transaction = await this._transactionEventRepository.transaction.findOne({
      where: {
        ocppConnectionName,
        tenantId,
        transactionId: transactionId.toString(),
      },
    });

    if (!transaction && transactionId) {
      transaction = await this._transactionEventRepository.transaction.findOne({
        where: { transactionId: transactionId.toString() },
      });
    }

    if (transaction) {
      transaction.startTransaction =
        await this._transactionEventRepository.startTransaction.findOne({
          where: { transactionDatabaseId: transaction.id },
        });
    }

    if (!transaction) {
      await OrphanedTelemetry.create({
        id: crypto.randomUUID(),
        stationId: ocppConnectionName,
        connectorId,
        reportedTransactionId: transactionId,
        reason: 'no_matching_transaction',
        rawPayload: message.payload,
      });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    if (meterValues.length > 0) {
      try {
        const meterValueEntities = [];
        for (const meterValue of meterValues) {
          if (meterValue.sampledValue && meterValue.sampledValue.length > 0) {
            const meterValueEntity = OCPP1_6_Mapper.MeterValueMapper.fromMeterValueType(meterValue);
            meterValueEntity.tenantId = tenantId;
            meterValueEntity.connectorId = connectorId;
            meterValueEntities.push(meterValueEntity);
          }
        }
        if (meterValueEntities.length > 0) {
          await this._transactionEventRepository.updateTransactionByMeterValues(
            tenantId,
            meterValueEntities,
            ocppConnectionName,
            transactionId,
          );

          if (transaction && transaction.isActive === false) {
            void this._resendStopForZombieTransaction(tenantId, ocppConnectionName, transaction);
            return;
          }

          const activeBooking = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            transactionId,
            tenantId,
            connectorId,
            null,
            true,
          );
          if (
            activeBooking &&
            (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))
          ) {
            await Booking.updateByPk(activeBooking.id, {
              transactionId: transactionId.toString(),
            }).catch(() => {});
          }

          if (activeBooking) {
            let extractedEnergy;
            let newSoC;
            let currentPower;

            for (const mv of meterValues) {
              for (const sv of mv.sampledValue ?? []) {
                const measurand = sv.measurand || 'Energy.Active.Import.Register';
                const location = sv.location;
                const value = Number(sv.value);
                if (!isNaN(value)) {
                  if (
                    (measurand === 'Energy.Active.Import.Register' ||
                      measurand === 'Energy.Active.Import' ||
                      String(measurand).includes('Energy.Active.Import')) &&
                    (location === 'Outlet' || location === 'EV' || !location)
                  ) {
                    const unit = sv.unit || 'Wh';
                    extractedEnergy = unit === 'Wh' || unit === 'W' ? value / 1000.0 : value;
                    trackMeterAnomaly(this._logger, ocppConnectionName, {
                      transactionId,
                      connectorId,
                      kwhValue: extractedEnergy,
                    });
                  } else if (
                    (measurand === 'SoC' || measurand === 'StateOfCharge') &&
                    (location === 'EV' || location === 'Outlet' || !location)
                  ) {
                    newSoC = value;
                  } else if (
                    measurand === 'Power.Active.Import' &&
                    (location === 'Outlet' || !location)
                  ) {
                    const unit = sv.unit || 'W';
                    currentPower = unit === 'W' || unit === 'Wh' ? value / 1000.0 : value;
                  }
                }
              }
            }

            let currentEnergy = Number(transaction?.totalKwh || 0);
            let hasUpdates = false;
            let finalChargePercent = activeBooking.chargePercent;

            if (extractedEnergy !== undefined) {
              const startMeterKwh = transaction?.startTransaction
                ? Number(transaction.startTransaction.meterStart) / 1000.0
                : Number(transaction?.meterStart ?? 0);
              const sessionEnergy = Math.max(0, extractedEnergy - startMeterKwh);
              if (sessionEnergy > (activeBooking.energy || 0)) {
                currentEnergy = sessionEnergy;
                hasUpdates = true;

                let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
                if (!activeBooking.ratePerKwh && activeBooking.stationId) {
                  const station = await Station.findByPk(activeBooking.stationId);
                  if (station?.pricePerUnit) rate = Number(station.pricePerUnit);
                }
                const sessionCharge = Number(activeBooking.sessionCharge || 0);
                const convenienceFee = Number(activeBooking.convenienceFee || 0);
                const gstPercent = Number(activeBooking.gstPercent ?? 18);
                const baseCost = currentEnergy * rate + sessionCharge + convenienceFee;
                const currentAmount = baseCost + baseCost * (gstPercent / 100);
                await Booking.updateAll(
                  { energy: currentEnergy, currentCost: currentAmount },
                  {
                    id: activeBooking.id,
                    [Op.or]: [{ energy: { [Op.lt]: currentEnergy } }, { energy: null }],
                  },
                );
                activeBooking.energy = currentEnergy;
                activeBooking.currentCost = currentAmount;
              }
            }

            if (newSoC !== undefined && !isNaN(newSoC)) {
              finalChargePercent = newSoC;
              hasUpdates = true;
              await Booking.updateAll(
                { chargePercent: finalChargePercent },
                {
                  id: activeBooking.id,
                  [Op.or]: [{ chargePercent: { [Op.lt]: finalChargePercent } }, { chargePercent: null }],
                },
              );
              activeBooking.chargePercent = finalChargePercent;
            }

            if (currentPower !== undefined && !isNaN(currentPower)) {
              await Booking.updateByPk(activeBooking.id, { power: currentPower }).catch(() => {});
              activeBooking.power = currentPower;
            }

            if (hasUpdates) {
              try {
                getAppHooks().recordMeterHeartbeat?.(activeBooking.id, activeBooking.energy);
              } catch (hbErr) {
                this._logger.warn(`Failed to record meter heartbeat (1.6)`, hbErr);
              }

              if (activeBooking.status !== 'completed' && activeBooking.status !== 'cancelled') {
                try {
                  const duration = activeBooking.startTime
                    ? Math.round((Date.now() - new Date(activeBooking.startTime).getTime()) / 60000)
                    : 0;
                  liveSessionEmitter.emitSessionUpdate({
                    sessionId: activeBooking.id,
                    energy: currentEnergy,
                    power: currentPower ?? activeBooking.power ?? 0,
                    duration,
                    chargePercent: finalChargePercent,
                  });
                } catch (err) {
                  this._logger.warn(`Failed to emit live session update (1.6)`, err);
                }
              }
            }

            let limitReached = false;
            let targetEnergyKwh = 0;
            const limitAmount = Number(
              activeBooking.limitAmount ?? activeBooking.amountReserved ?? activeBooking.amount ?? 0,
            );
            const limitKwh = Number(activeBooking.limitKwh ?? 0);

            if (limitKwh > 0 && currentEnergy >= limitKwh) {
              limitReached = true;
            } else if (limitAmount > 0) {
              let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
              if (!activeBooking.ratePerKwh && activeBooking.stationId) {
                const station = await Station.findByPk(activeBooking.stationId);
                if (station?.pricePerUnit) rate = Number(station.pricePerUnit);
              }
              const sessionCharge = Number(activeBooking.sessionCharge || 0);
              const convenienceFee = Number(activeBooking.convenienceFee || 0);
              const gstPercent = Number(activeBooking.gstPercent ?? 18);

              const amountWithoutGST = limitAmount / (1 + gstPercent / 100);
              const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
              if (amountForEnergy > 0) {
                targetEnergyKwh = amountForEnergy / rate;
                if (currentEnergy >= targetEnergyKwh) limitReached = true;
              }
              const currentCostVal = Number(activeBooking.currentCost || 0);
              if (currentCostVal >= limitAmount) limitReached = true;
            }

            if (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100) {
              limitReached = true;
            }

            if (activeBooking.status === 'stopping' && !limitReached) {
              const powerVal = currentPower ?? activeBooking.power ?? 0;
              if (powerVal > 0.1 || currentEnergy > Number(activeBooking.energy || 0)) {
                await Booking.updateAll(
                  { status: 'active' },
                  { id: activeBooking.id, status: 'stopping' },
                );
                activeBooking.status = 'active';
              }
            }

            if (!limitReached && targetEnergyKwh > currentEnergy && activeBooking?.id) {
              const currentPowerVal = Number(currentPower ?? activeBooking.power ?? 0);
              this._evaluatePredictiveAutoStop(
                activeBooking,
                currentEnergy,
                targetEnergyKwh,
                currentPowerVal,
                ocppConnectionName,
                tenantId,
                OCPPVersion.OCPP1_6,
                transactionId,
              ).catch((err) =>
                this._logger.warn('Failed predictive auto-stop evaluation (1.6):', err),
              );
            }

            if (limitReached && activeBooking.status === 'active') {
              const updatedRows = await Booking.updateAll(
                { status: 'stopping' },
                { id: activeBooking.id, status: 'active' },
              );
              if (updatedRows.length > 0) {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP1_6,
                  OCPP_CallAction.RemoteStopTransaction,
                  { transactionId: parseInt(transactionId.toString(), 10) },
                );
              }
            }
          } else if (!activeBooking && transaction?.totalKwh != null) {
            try {
              const currentEnergy = Number(transaction.totalKwh);
              const duration = transaction.createdAt
                ? Math.round((Date.now() - new Date(transaction.createdAt).getTime()) / 60000)
                : 0;
              let currentPower;
              let currentSoC;
              for (const mv of meterValues) {
                for (const sv of mv.sampledValue ?? []) {
                  const value = Number(sv.value);
                  if (!isNaN(value)) {
                    if (sv.measurand === 'SoC' || sv.measurand === 'StateOfCharge') {
                      currentSoC = value;
                    } else if (sv.measurand === 'Power.Active.Import') {
                      const unit = sv.unit || 'W';
                      currentPower = unit === 'W' || unit === 'Wh' ? value / 1000.0 : value;
                    }
                  }
                }
              }
              liveSessionEmitter.emitSessionUpdate({
                sessionId: transactionId.toString(),
                energy: currentEnergy,
                power: currentPower ?? 0,
                duration,
                chargePercent: currentSoC,
              });
            } catch (err) {
              this._logger.error('Failed to emit guest live session update:', err);
            }
          }
        }
      } catch (e) {
        this._logger.error('Failed to process MeterValues.', e);
      }
    }

    await this.sendCallResultWithMessage(message, {});
  }

  async _handleOcpp16StartTransaction(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;
    checkChargerClockDrift(this._logger, ocppConnectionName, request.timestamp, {
      action: 'StartTransaction',
    });
    const { Booking } = createAppModels(this._logger);

    const response = await this._transactionService.authorizeOcpp16IdToken(
      message.context,
      request.idTag,
      request.connectorId,
    );

    if (response.idTagInfo.status !== 'Accepted') {
      recordAuthRejection(this._logger, ocppConnectionName, {
        idToken: request.idTag,
        status: response.idTagInfo.status,
        connectorId: request.connectorId,
        protocol: message.protocol,
      });
      await this.sendCallResultWithMessage(message, response);

      try {
        let targetBooking = await this._findActiveBookingForStationOrTx(
          ocppConnectionName,
          undefined,
          tenantId,
          request.connectorId,
        );
        if (!targetBooking) {
          targetBooking = await Booking.findOne({
            where: {
              [Op.or]: [{ chargerId: ocppConnectionName }, { stationId: ocppConnectionName }],
              connectorId: String(request.connectorId),
              status: { [Op.in]: ['confirmed', 'upcoming', 'starting'] },
            },
            orderBy: [['startTime', 'ASC']],
          });
        }
        if (
          targetBooking &&
          ['starting', 'confirmed', 'upcoming', 'active'].includes(targetBooking.status)
        ) {
          const hooks = getAppHooks();
          if (typeof hooks.handleStartRejectionStatic === 'function') {
            await hooks.handleStartRejectionStatic(
              targetBooking,
              targetBooking,
              `Charger authorization rejected: ${response.idTagInfo?.status || 'Rejected'}`,
            );
          }
        }
      } catch (rejErr) {
        this._logger.error(
          '[START_TX_REJECTED] Failed to cancel starting booking on auth rejection:',
          rejErr,
        );
      }
    } else {
      let newTransaction = null;
      try {
        newTransaction = await this._transactionEventRepository.createTransactionByStartTransaction(
          tenantId,
          request,
          ocppConnectionName,
        );
        response.transactionId = parseInt(newTransaction.transactionId, 10);
      } catch (error) {
        this._logger.error(`Failed to create transaction for idTag ${request.idTag}`, error);
        response.transactionId = Math.floor(Date.now() / 1000) % 2147483647;
        response.idTagInfo = { status: 'Accepted' };
      }

      await this.sendCallResultWithMessage(message, response);
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'transactions',
        'info',
        `StartTransaction(1.6) txId=${response.transactionId} connector=${request.connectorId} meterStart=${request.meterStart} status=${response.idTagInfo?.status}`,
      );

      if (response.idTagInfo?.status === 'Accepted' && response.transactionId) {
        try {
          const newTxDbId = newTransaction?.id ?? null;
          const activeBooking = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            response.transactionId.toString(),
            tenantId,
            request.connectorId,
            newTxDbId,
          );
          if (activeBooking) {
            const bindPayload = {
              transactionId: response.transactionId.toString(),
              status: 'active',
              isLive: true,
            };
            if (newTxDbId && !activeBooking.linkedTxDbId) {
              bindPayload.linkedTxDbId = newTxDbId;
            }
            await Booking.updateByPk(activeBooking.id, bindPayload).catch(() => {});
          }
        } catch (syncErr) {
          this._logger.warn(`Failed to sync transactionId to active booking on ${ocppConnectionName}: ${syncErr?.message || syncErr}`);
        }

        try {
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            { status: 'Occupied' },
            { where: { ocppConnectionName, connectorId: request.connectorId } },
          );
          liveSessionEmitter.emitStationStatusChange({
            stationId: ocppConnectionName,
            connectorId: request.connectorId,
            status: 'Occupied',
          });
        } catch (e) {
          this._logger.error('Failed to force update connector status to Occupied:', e);
        }

        await this._emitLiveSessionStart(
          ocppConnectionName,
          response.transactionId.toString(),
          request.timestamp || new Date(),
          request.connectorId,
          newTransaction?.id ?? null,
        );
        this._sendAutoStopTxProfile(
          tenantId,
          ocppConnectionName,
          response.transactionId.toString(),
          request.connectorId,
          OCPPVersion.OCPP1_6,
        );
      }
    }

    await this.deactivateOtherActiveTransactionsAtEvse16(
      tenantId,
      response.transactionId.toString(),
      ocppConnectionName,
      request,
    );

    if (request.reservationId && response.idTagInfo.status === 'Accepted') {
      await this._transactionService.deactivateReservation(
        tenantId,
        response.transactionId.toString(),
        request.reservationId,
        ocppConnectionName,
      );
    }
  }

  async _handleOcpp16StopTransaction(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;
    checkChargerClockDrift(this._logger, ocppConnectionName, request.timestamp, {
      action: 'StopTransaction',
    });

    let authorization;
    if (request.idTag) {
      const auths = await this._authorizeRepository.readAllByQuery(tenantId, {
        where: { idToken: request.idTag },
      });
      if (auths && auths.length > 0) {
        authorization = auths[0];
      }
    }

    let idTokenInfoStatus = authorization?.status;
    if (authorization === undefined && request.idTag) {
      idTokenInfoStatus = 'Invalid';
    }
    switch (idTokenInfoStatus) {
      case AuthorizationStatusEnum.Accepted:
      case AuthorizationStatusEnum.Blocked:
      case AuthorizationStatusEnum.Expired:
      case AuthorizationStatusEnum.ConcurrentTx:
      case AuthorizationStatusEnum.Invalid:
        break;
      default:
        idTokenInfoStatus = AuthorizationStatusEnum.Invalid;
    }

    let parentIdTag;
    if (authorization?.groupAuthorizationId) {
      const parentAuth = await this._authorizeRepository.readOnlyOneByQuery(tenantId, {
        where: { id: authorization.groupAuthorizationId },
      });
      if (parentAuth) parentIdTag = parentAuth.idToken;
    }

    const stopTransactionResponse = {
      ...(request.idTag
        ? {
            idTagInfo: {
              expiryDate: authorization?.cacheExpiryDateTime,
              parentIdTag,
              status: idTokenInfoStatus,
            },
          }
        : {}),
    };

    await this.sendCallResultWithMessage(message, stopTransactionResponse);

    let transaction = await this._transactionEventRepository.transaction.findOne({
      where: {
        ocppConnectionName,
        tenantId,
        transactionId: request.transactionId.toString(),
      },
    });

    if (!transaction) {
      transaction = await this._transactionEventRepository.transaction.findOne({
        where: { transactionId: request.transactionId.toString() },
      });
    }

    if (transaction) {
      transaction.startTransaction =
        await this._transactionEventRepository.startTransaction.findOne({
          where: { transactionDatabaseId: transaction.id },
        });

      if (!transaction.isActive) {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'transactions',
          'warn',
          `StopTransaction duplicate ignored txId=${request.transactionId}`,
        );
        return;
      }

      await this._transactionEventRepository.createStopTransaction(
        tenantId,
        transaction.id,
        ocppConnectionName,
        request.meterStop,
        new Date(request.timestamp),
        request.transactionData?.map((data) =>
          OCPP1_6_Mapper.MeterValueMapper.fromMeterValueType(data),
        ) || [],
        request.reason || (request.idTag ? 'Remote' : 'Local'),
        authorization?.id,
      );

      let totalKwh = 0;
      if (transaction.startTransaction) {
        totalKwh = Math.max(
          0,
          (request.meterStop - transaction.startTransaction.meterStart) / 1000,
        );
      } else if (transaction.meterStart != null) {
        totalKwh = Math.max(0, request.meterStop / 1000 - Number(transaction.meterStart));
      } else {
        const priorEnergy = Number(transaction.totalKwh || 0);
        const rawKwh = Math.max(0, request.meterStop / 1000);
        if (priorEnergy > 0) {
          totalKwh = priorEnergy;
        } else if (rawKwh <= 150) {
          totalKwh = rawKwh;
        } else {
          totalKwh = 0;
        }
      }

      transaction.totalKwh = totalKwh;
      transaction.isActive = false;
      transaction.stoppedReason = request.reason;
      transaction.endTime = request.timestamp;

      await this._transactionEventRepository.transaction.updateByPk(transaction.id, {
        totalKwh,
        isActive: false,
        stoppedReason: request.reason,
        endTime: request.timestamp,
      });
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'transactions',
        'info',
        `StopTransaction(1.6) txId=${request.transactionId} totalKwh=${Number(totalKwh).toFixed(3)} meterStop=${request.meterStop} reason=${request.reason || 'Local'}`,
      );

      let physicalGunId;
      if (transaction.connectorId) {
        const cRec = await this._locationRepository.connector
          .findByPk(transaction.connectorId)
          .catch(() => null);
        if (cRec?.connectorId != null) physicalGunId = Number(cRec.connectorId);
      }

      try {
        const connectorIdToUpdate = physicalGunId ?? transaction.connectorId;
        if (connectorIdToUpdate) {
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            { status: 'Available' },
            { where: { ocppConnectionName, connectorId: connectorIdToUpdate } },
          );
        }
      } catch (connErr) {
        this._logger.warn(`Failed to update connector status to Available on ${ocppConnectionName}: ${connErr?.message || connErr}`);
      }
    }

    let resolvedGunId;
    if (transaction?.connectorId) {
      const cRec = await this._locationRepository.connector
        .findByPk(transaction.connectorId)
        .catch(() => null);
      if (cRec?.connectorId != null) resolvedGunId = Number(cRec.connectorId);
    }

    this._finalizeBooking(
      tenantId,
      ocppConnectionName,
      request.transactionId.toString(),
      transaction?.totalKwh || 0,
      resolvedGunId,
      transaction?.id ?? null,
      {
        stopReason: request.reason || (request.idTag ? 'Remote' : 'Local'),
        meterStart: transaction?.startTransaction?.meterStart ?? transaction?.meterStart ?? null,
        meterStop: request.meterStop ?? null,
        idTag: request.idTag || null,
        startTime: transaction?.startTransaction?.timestamp || transaction?.createdAt || null,
        stopTime: request.timestamp || new Date().toISOString(),
        totalCostOverride: transaction?.totalCost ?? null,
      },
    ).catch((err) =>
      this._logger.error('Failed to finalize booking for stopped 1.6 transaction:', err),
    );
  }

  async _handleSetDefaultTariff(message) {
    this._logger.debug('OCPP 2.1 SetDefaultTariff response received:', message);
    if (message.payload.status !== 'Accepted') {
      this._logger.warn(
        `SetDefaultTariff rejected for station ${message.context.ocppConnectionName}: ${message.payload.status}`,
      );
      return;
    }

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;

    const storedRequest = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
      where: {
        tenantId,
        ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });

    if (!storedRequest) {
      this._logger.error(
        `No SetDefaultTariffRequest found for correlationId ${message.context.correlationId} on station ${ocppConnectionName}`,
      );
      return;
    }

    const request = storedRequest.message[3];
    const tariffData = request.tariff;

    const newTariff = {
      tenantId,
      currency: tariffData.currency,
      pricePerKwh: 0,
      tariffId: tariffData.tariffId,
      validFrom: tariffData.validFrom ?? undefined,
      description: tariffData.description ?? undefined,
      energy: tariffData.energy ?? undefined,
      chargingTime: tariffData.chargingTime ?? undefined,
      idleTime: tariffData.idleTime ?? undefined,
      fixedFee: tariffData.fixedFee ?? undefined,
      reservationTime: tariffData.reservationTime ?? undefined,
      reservationFixed: tariffData.reservationFixed ?? undefined,
      minCost: tariffData.minCost ?? undefined,
      maxCost: tariffData.maxCost ?? undefined,
    };

    const storedTariff = await this._tariffRepository.upsertTariffByTariffId(tenantId, newTariff);
    this._logger.info(`Tariff ${storedTariff.id} stored for station ${ocppConnectionName}`);
  }

  async _handleGetTariffs(message) {
    this._logger.debug('OCPP 2.1 GetTariffs request received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const requestedEvseId = message.payload.evseId;

    let responsePayload;
    try {
      const station = await this._locationRepository.readChargingStationByStationId(
        tenantId,
        ocppConnectionName,
      );

      if (!station) {
        this._logger.error(`Charging station not found: ${ocppConnectionName}`);
        responsePayload = {
          status: 'Rejected',
          statusInfo: {
            reasonCode: 'StationNotFound',
            additionalInfo: `Charging station ${ocppConnectionName} not found`,
          },
        };
        await this.sendCallResultWithMessage(message, responsePayload);
        return responsePayload;
      }

      const tariffAssignmentsMap = new Map();

      // Default tariffs from Connectors
      const connectorRows = await queryAll(
        `SELECT e."evseTypeId" AS "evseTypeId", t."tariffId" AS "tariffId", t."validFrom" AS "validFrom"
         FROM "Connectors" c
         JOIN "Evses" e ON e."id" = c."evseId"
         JOIN "Tariffs" t ON t."id" = c."tariffId" AND t."deletedAt" IS NULL
         WHERE c."tenantId" = $1
           AND c."stationId" = $2
           AND c."tariffId" IS NOT NULL
           ${requestedEvseId > 0 ? 'AND e."evseTypeId" = $3' : ''}`,
        requestedEvseId > 0
          ? [tenantId, station.id, requestedEvseId]
          : [tenantId, station.id],
      );

      for (const row of connectorRows) {
        if (row.tariffId && row.evseTypeId != null) {
          if (!tariffAssignmentsMap.has(row.tariffId)) {
            tariffAssignmentsMap.set(row.tariffId, {
              tariffId: row.tariffId,
              tariffKind: 'DefaultTariff',
              validFrom: row.validFrom,
              evseIds: new Set(),
              idTokens: new Set(),
            });
          }
          tariffAssignmentsMap.get(row.tariffId).evseIds.add(Number(row.evseTypeId));
        }
      }

      // Driver-specific tariffs from Authorizations
      const authRows = await queryAll(
        `SELECT a."idToken" AS "idToken", t."tariffId" AS "tariffId", t."validFrom" AS "validFrom"
         FROM "Authorizations" a
         JOIN "Tariffs" t ON t."id" = a."tariffId" AND t."deletedAt" IS NULL
         WHERE a."tenantId" = $1
           AND a."tariffId" IS NOT NULL
           AND (a."status" != 'Deleted' OR a."status" IS NULL)`,
        [tenantId],
      );

      for (const row of authRows) {
        if (row.tariffId) {
          if (!tariffAssignmentsMap.has(row.tariffId)) {
            tariffAssignmentsMap.set(row.tariffId, {
              tariffId: row.tariffId,
              tariffKind: 'DriverTariff',
              validFrom: row.validFrom,
              evseIds: new Set(),
              idTokens: new Set(),
            });
          }
          tariffAssignmentsMap.get(row.tariffId).idTokens.add(row.idToken);
        }
      }

      // DriverTariff with active transaction includes evseIds
      const activeTxRows = await queryAll(
        `SELECT t."tariffId" AS "tariffId", e."evseTypeId" AS "evseTypeId"
         FROM "Transactions" tx
         JOIN "Authorizations" a ON a."id" = tx."authorizationId"
         JOIN "Tariffs" t ON t."id" = a."tariffId" AND t."deletedAt" IS NULL
         JOIN "Evses" e ON e."id" = tx."evseId"
         WHERE tx."tenantId" = $1
           AND tx."stationId" = $2
           AND tx."isActive" = true
           AND tx."authorizationId" IS NOT NULL
           AND a."tariffId" IS NOT NULL
           ${requestedEvseId > 0 ? 'AND e."evseTypeId" = $3' : ''}`,
        requestedEvseId > 0
          ? [tenantId, station.id, requestedEvseId]
          : [tenantId, station.id],
      );

      for (const row of activeTxRows) {
        if (row.tariffId && row.evseTypeId != null) {
          const assignment = tariffAssignmentsMap.get(row.tariffId);
          if (assignment) {
            assignment.evseIds.add(Number(row.evseTypeId));
          }
        }
      }

      const tariffAssignments = Array.from(tariffAssignmentsMap.values()).map((assignment) => {
        const result = {
          tariffId: assignment.tariffId,
          tariffKind: assignment.tariffKind,
        };
        if (assignment.validFrom) result.validFrom = assignment.validFrom;
        if (assignment.evseIds.size > 0) {
          result.evseIds = Array.from(assignment.evseIds).sort();
        }
        if (assignment.idTokens.size > 0) {
          result.idTokens = Array.from(assignment.idTokens).sort();
        }
        return result;
      });

      if (tariffAssignments.length === 0) {
        responsePayload = { status: 'NoTariff' };
      } else {
        responsePayload = {
          status: 'Accepted',
          tariffAssignments,
        };
      }
    } catch (error) {
      this._logger.error('Error handling GetTariffs request:', error);
      responsePayload = {
        status: 'Rejected',
        statusInfo: {
          reasonCode: 'InternalError',
          additionalInfo: error instanceof Error ? error.message : 'Unknown error',
        },
      };
    }

    await this.sendCallResultWithMessage(message, responsePayload);
    return responsePayload;
  }

  async deactivateOtherActiveTransactionsAtEvse201(
    tenantId,
    transactionId,
    ocppConnectionName,
    request,
  ) {
    const eventType = request.eventType;
    const evse = request.evse;
    if (evse !== null && evse !== undefined) {
      if (eventType === 'Started' || eventType === 'Updated') {
        await this._transactionService.deactivateOtherActiveTransactionsAtEvse(
          tenantId,
          transactionId,
          ocppConnectionName,
          evse,
        );
      }
    }
  }

  async deactivateOtherActiveTransactionsAtEvse16(
    tenantId,
    transactionId,
    ocppConnectionName,
    request,
  ) {
    const connector = await this._locationRepository.readConnectorByStationIdAndOcpp16ConnectorId(
      tenantId,
      ocppConnectionName,
      request.connectorId,
    );
    if (!connector) {
      this._logger.warn(
        `Unable to find connector ${request.connectorId} for station ${ocppConnectionName}, skipping deactivation of prior transactions.`,
      );
      return;
    }
    await this._transactionService.deactivateOtherActiveTransactionsAtEvse(
      tenantId,
      transactionId,
      ocppConnectionName,
      request.connectorId,
    );
  }

  _syncTransactionLimitToResponse(
    response,
    transaction,
    stationTransactionLimit,
    ocppConnectionName,
    transactionId,
  ) {
    const dbTransactionLimit = transaction.transactionLimit;
    if (!dbTransactionLimit) return;

    const limitsMatch =
      stationTransactionLimit &&
      stationTransactionLimit.maxCost === dbTransactionLimit.maxCost &&
      stationTransactionLimit.maxEnergy === dbTransactionLimit.maxEnergy &&
      stationTransactionLimit.maxTime === dbTransactionLimit.maxTime &&
      stationTransactionLimit.maxSoC === dbTransactionLimit.maxSoC;

    if (limitsMatch) return;

    response.transactionLimit = {};
    if (dbTransactionLimit.maxCost !== undefined) {
      response.transactionLimit.maxCost = dbTransactionLimit.maxCost;
    }
    if (dbTransactionLimit.maxEnergy !== undefined) {
      response.transactionLimit.maxEnergy = dbTransactionLimit.maxEnergy;
    }
    if (dbTransactionLimit.maxTime !== undefined) {
      response.transactionLimit.maxTime = dbTransactionLimit.maxTime;
    }
    if (dbTransactionLimit.maxSoC !== undefined) {
      response.transactionLimit.maxSoC = dbTransactionLimit.maxSoC;
    }

    this._logger.info(
      `Including transactionLimit in response for station ${ocppConnectionName}, transaction ${transactionId}: ${JSON.stringify(response.transactionLimit)}`,
    );
  }

  async _persistTransactionLimitToDb(tenantId, response, transactionId, ocppConnectionName) {
    if (!response.transactionLimit) return;
    try {
      await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
        tenantId,
        { transactionLimit: response.transactionLimit },
        transactionId,
        ocppConnectionName,
      );
    } catch (error) {
      this._logger.error(
        `Failed to persist transactionLimit for transaction ${transactionId}`,
        error,
      );
    }
  }

  async _emitLiveSessionStart(
    ocppConnectionName,
    transactionId,
    startTime,
    connectorId = null,
    txDbId = null,
  ) {
    try {
      const { Booking, User, Station, Charger } = createAppModels(this._logger);
      let booking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        transactionId,
        1,
        connectorId,
      );

      if (!booking && connectorId != null) {
        const now = new Date();
        const windowStart = new Date(now.getTime() - 30 * 60 * 1000);
        const windowEnd = new Date(now.getTime() + 60 * 60 * 1000);
        const preBooking = await Booking.findOne({
          where: {
            [Op.or]: [
              { chargerId: ocppConnectionName },
              { stationId: ocppConnectionName },
            ],
            connectorId: String(connectorId),
            status: { [Op.in]: ['confirmed', 'upcoming'] },
            startTime: { [Op.gte]: windowStart, [Op.lte]: windowEnd },
          },
          orderBy: [['startTime', 'ASC']],
        });
        if (preBooking) booking = preBooking;
      }

      let sessionId = transactionId;
      let userName = 'Direct Charger User';
      let location = 'Unknown Location';
      const energy = 0;
      let power = 0;

      if (!booking) {
        const cancelledWhere = {
          [Op.or]: [
            { chargerId: ocppConnectionName },
            { stationId: ocppConnectionName },
          ],
          status: { [Op.in]: ['cancelled', 'failed'] },
          updatedAt: { [Op.gte]: new Date(Date.now() - 3 * 60 * 1000) },
        };
        if (connectorId != null && connectorId !== 0) {
          cancelledWhere.connectorId = String(connectorId);
        }
        const recentCancelled = await Booking.findOne({
          where: cancelledWhere,
          orderBy: [['updatedAt', 'DESC']],
        });
        if (recentCancelled) {
          const numericTxId = parseInt(transactionId.toString(), 10);
          if (!isNaN(numericTxId) && numericTxId > 0) {
            await this.sendCall(
              ocppConnectionName,
              1,
              OCPPVersion.OCPP1_6,
              OCPP_CallAction.RemoteStopTransaction,
              { transactionId: numericTxId },
            ).catch(() => {});
          }
          return;
        }

        const charger = await Charger.findOne({
          where: {
            [Op.or]: [
              { ocppId: ocppConnectionName },
              { id: ocppConnectionName },
              { name: ocppConnectionName },
            ],
          },
        });

        const resolvedStationId = charger?.stationId || ocppConnectionName;
        const resolvedChargerId = charger?.id || ocppConnectionName;
        const station = charger?.stationId
          ? await Station.findByPk(charger.stationId)
          : await Station.findByPk(ocppConnectionName);

        const ratePerKwh = station?.pricePerUnit
          ? Number(station.pricePerUnit)
          : charger?.pricePerUnit
            ? Number(charger.pricePerUnit)
            : station?.ratePerKwh
              ? Number(station.ratePerKwh)
              : 15;

        const resolvedPower = charger?.power || station?.maxPower || 7.4;

        booking = await Booking.create({
          id: crypto.randomUUID(),
          tenantId: 1,
          stationId: resolvedStationId,
          chargerId: resolvedChargerId,
          connectorId: connectorId != null ? String(connectorId) : '1',
          transactionId,
          linkedTxDbId: txDbId ?? null,
          status: 'active',
          isLive: true,
          energy: 0,
          power: resolvedPower,
          chargePercent: 0,
          ratePerKwh,
          totalAmount: 0,
          startTime: startTime || new Date(),
          userId: 'RFID_USER',
          customerName: 'RFID Driver',
          paymentMethod: 'RFID Card',
          paidFrom: 'RFID',
          notes: 'Direct Charger Session',
        });
      } else {
        const updatePayload = { status: 'active', isLive: true };
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const cleanedTx = transactionId.toString().replace(/[^0-9]/g, '');
        const paddedTx = cleanedTx ? cleanedTx.padStart(5, '0') : '00001';
        updatePayload.transactionId = `TXN-${dateStr}-${paddedTx}`;
        if (txDbId && !booking.linkedTxDbId) {
          updatePayload.linkedTxDbId = txDbId;
        }
        booking = (await Booking.updateByPk(booking.id, updatePayload)) || {
          ...booking,
          ...updatePayload,
        };
      }

      if (booking) {
        sessionId = booking.id;
        power = booking.power || 0;
        const user = booking.userId ? await User.findByPk(booking.userId) : null;
        if (user) userName = user.name || userName;
      }

      const station = await Station.findByPk(booking?.stationId || ocppConnectionName);
      if (station) {
        location = `${station.name}, ${station.city || ''}`.trim();
        if (!power) power = station.maxPower || 0;
      }

      liveSessionEmitter.emitSessionStart({
        sessionId,
        userName,
        stationId: booking?.stationId || ocppConnectionName,
        location,
        energy,
        power,
        startTime,
        status: 'charging',
      });
    } catch (err) {
      this._logger.error('Failed to emit live session start:', err);
    }
  }

  async _finalizeBooking(
    tenantId,
    ocppConnectionName,
    transactionId,
    energyDelivered,
    connectorId = null,
    txDbId = null,
    extraMeta = {},
  ) {
    try {
      const {
        Booking,
        User,
        WalletTransaction,
        Refund,
        Station,
        Tenant,
        Charger,
        Transaction,
      } = createAppModels(this._logger);

      let booking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        transactionId,
        tenantId,
        connectorId,
        txDbId,
        true,
      );

      if (!booking) {
        const txStr = transactionId != null ? transactionId.toString() : null;
        if (txStr) {
          const cleanedTx = txStr.replace(/[^0-9]/g, '');
          const paddedTx = cleanedTx ? cleanedTx.padStart(5, '0') : '';
          const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
          booking = await Booking.findOne({
            where: {
              updatedAt: { [Op.gte]: since24h },
              [Op.and]: [
                {
                  [Op.or]: [
                    { chargerId: ocppConnectionName },
                    { stationId: ocppConnectionName },
                  ],
                },
                {
                  [Op.or]: [
                    { id: txStr },
                    { transactionId: txStr },
                    ...(paddedTx ? [{ transactionId: { [Op.like]: `%-${paddedTx}` } }] : []),
                    ...(cleanedTx ? [{ transactionId: { [Op.like]: `%-${cleanedTx}` } }] : []),
                  ],
                },
              ],
            },
            orderBy: [['createdAt', 'DESC']],
          });
        }
      }

      if (!booking) {
        this._logger.info(`[Finalize Booking] No active booking found for station ${ocppConnectionName}`);
        emitSessionSummary(this._logger, {
          txId: transactionId || 'none',
          bookingId: 'none',
          chargerId: ocppConnectionName,
          idTag: extraMeta?.idTag || null,
          startTime: extraMeta?.startTime || null,
          stopTime: extraMeta?.stopTime || new Date().toISOString(),
          meterStart: extraMeta?.meterStart ?? null,
          meterStop: extraMeta?.meterStop ?? null,
          energyKwh: energyDelivered || 0,
          cost: extraMeta?.totalCostOverride ?? 0,
          stopReason: extraMeta?.stopReason || null,
          endedBy: resolveSessionEndOrigin({ transactionId, stopReason: extraMeta?.stopReason }),
        });
        try {
          liveSessionEmitter.emitSessionEnd({
            sessionId: transactionId,
            endTime: new Date(),
            finalEnergy: energyDelivered,
            status: 'completed',
          });
        } catch (err) {
          this._logger.error('Failed to emit guest session end:', err);
        }
        return;
      }

      if (booking.id) {
        clearPredictiveAutoStopTimer(booking.id);
      }

      const b = { ...booking };
      const energyParam =
        energyDelivered != null && Number(energyDelivered) > 0 ? Number(energyDelivered) : 0;
      const currentBookingEnergy = Number(b.energy || 0);

      const rateForBilledCheck = Number(b.ratePerKwh || 20);
      const previouslyBilledEnergy =
        rateForBilledCheck > 0 && b.energyCharge != null
          ? Math.round((Number(b.energyCharge) / rateForBilledCheck) * 1000) / 1000
          : currentBookingEnergy;

      const isHardwareUpdate =
        energyParam > currentBookingEnergy || energyParam > previouslyBilledEnergy;

      if (b.finalMeterReceived && !isHardwareUpdate) {
        this._logger.error(
          `[Finalize Booking] BLOCKED: booking ${booking.id} already has finalMeterReceived=true.`,
        );
        try {
          liveSessionEmitter.emitSessionEnd({
            sessionId: booking.id,
            endTime: new Date(),
            finalEnergy: currentBookingEnergy,
            status: 'completed',
          });
        } catch (_) {}
        return;
      }

      const energy = Math.max(energyParam, currentBookingEnergy);
      const finalStatus = energy > 0 ? 'completed' : 'cancelled';

      const claimedRows = await Booking.updateAll(
        { status: finalStatus, endTime: new Date() },
        { id: booking.id, status: { [Op.in]: ['active', 'stopping', 'starting'] } },
      );
      const affectedRows = claimedRows.length;

      let isMissingSnapshot = false;
      if (affectedRows === 0 && !isHardwareUpdate) {
        const currentDb = await Booking.findByPk(booking.id).catch(() => null);
        if (
          currentDb &&
          !currentDb.finalMeterReceived &&
          (currentDb.adminCommissionAmount == null || currentDb.ownerCommissionAmount == null)
        ) {
          isMissingSnapshot = true;
        }
      }

      if (affectedRows === 0 && !isHardwareUpdate && !isMissingSnapshot) {
        this._logger.warn(
          `[Finalize Booking] Booking ${booking.id} was already finalized by a concurrent request.`,
        );
        try {
          liveSessionEmitter.emitSessionEnd({
            sessionId: booking.id,
            endTime: new Date(),
            finalEnergy: energy,
            status: finalStatus,
          });
        } catch (_) {}
        return;
      }

      let durationMinutes = b.durationMinutes;
      if (b.startTime) {
        const start = new Date(b.startTime);
        const end = new Date();
        const rawDiffMins = Math.round((end.getTime() - start.getTime()) / 60000);
        durationMinutes = energy > 0 ? Math.max(1, rawDiffMins) : rawDiffMins;
      }

      const reservedTotal = Math.round(Number(b.amountReserved || b.amount || 0) * 100) / 100;
      const gstPercent = Number(b.gstPercent ?? 18);
      const sessionCharge = Number(b.sessionCharge || 0);
      const convenienceFee = Number(b.convenienceFee || 0);
      const rate = Number(b.ratePerKwh || 20);
      const initialTotalBase = reservedTotal / (1 + gstPercent / 100);

      let consumedBase = 0;
      let actual = 0;

      if (energy > 0) {
        consumedBase =
          Math.round((energy * rate + sessionCharge + convenienceFee + Number.EPSILON) * 100) / 100;
        actual =
          Math.round((consumedBase * (1 + gstPercent / 100) + Number.EPSILON) * 100) / 100;

        if (reservedTotal > 0 && actual > reservedTotal) {
          const overshoot = Math.round((actual - reservedTotal + Number.EPSILON) * 100) / 100;
          if (overshoot <= 5.0) {
            actual = reservedTotal;
            consumedBase = Math.min(consumedBase, initialTotalBase);
          }
        } else {
          actual = Math.max(
            0,
            Math.min(Math.round((actual + Number.EPSILON) * 100) / 100, reservedTotal),
          );
          consumedBase = Math.min(consumedBase, initialTotalBase);
        }
      }

      const retainedGST =
        energy > 0
          ? Math.round((consumedBase * (gstPercent / 100) + Number.EPSILON) * 100) / 100
          : 0;
      const refund = Math.round((reservedTotal - actual + Number.EPSILON) * 100) / 100;

      let creditedAdminId = booking.adminId || null;
      let creditedOwnerId = booking.ownerId || null;
      let activeAdminRate = DEFAULT_ADMIN_SHARE_RATE;
      let activeOwnerRate = DEFAULT_OWNER_SHARE_RATE;
      let activeSuperAdminRate = 10.0;
      let activeGatewayRate = 2.0;
      let activeGstRate = 18.0;
      let activeSessionFee = 0.0;
      let activeSessionFeeType = 'fixed';
      let activeConvenienceFee = 0.0;
      let activeConvenienceFeeType = 'fixed';
      let activeSuperAdminCommissionType = 'PERCENTAGE';
      let activeSuperAdminPerKwhRate = 0.0;
      let activeAdminCommissionType = 'PERCENTAGE';
      let activeAdminPerKwhRate = 0.0;
      let stationOverrideObj = null;

      let tenantFailed = false;
      try {
        const tenant = await Tenant.findOne({}).catch(() => null);
        if (tenant) {
          if (tenant.superAdminCommissionRate != null && !isNaN(Number(tenant.superAdminCommissionRate))) {
            activeSuperAdminRate = Number(tenant.superAdminCommissionRate);
          } else if (tenant.commissionRate != null && !isNaN(Number(tenant.commissionRate))) {
            activeSuperAdminRate = Number(tenant.commissionRate);
          }
          if (tenant.adminCommissionRate != null && !isNaN(Number(tenant.adminCommissionRate))) {
            activeAdminRate = Number(tenant.adminCommissionRate);
          }
          if (tenant.superAdminCommissionType) {
            activeSuperAdminCommissionType = tenant.superAdminCommissionType;
          }
          if (tenant.superAdminPerKwhRate != null && !isNaN(Number(tenant.superAdminPerKwhRate))) {
            activeSuperAdminPerKwhRate = Number(tenant.superAdminPerKwhRate);
          }
          if (tenant.adminCommissionType) activeAdminCommissionType = tenant.adminCommissionType;
          if (tenant.adminPerKwhRate != null && !isNaN(Number(tenant.adminPerKwhRate))) {
            activeAdminPerKwhRate = Number(tenant.adminPerKwhRate);
          }
          if (tenant.gatewayCommissionRate != null && !isNaN(Number(tenant.gatewayCommissionRate))) {
            activeGatewayRate = Number(tenant.gatewayCommissionRate);
          }
          if (tenant.commissionGstRate != null && !isNaN(Number(tenant.commissionGstRate))) {
            activeGstRate = Number(tenant.commissionGstRate);
          }
          if (tenant.ownerShareRate != null && !isNaN(Number(tenant.ownerShareRate))) {
            activeOwnerRate = Number(tenant.ownerShareRate);
          }
          if (tenant.sessionFee != null && !isNaN(Number(tenant.sessionFee))) {
            activeSessionFee = Number(tenant.sessionFee);
          }
          if (tenant.sessionFeeType) activeSessionFeeType = tenant.sessionFeeType;
          if (tenant.convenienceFee != null && !isNaN(Number(tenant.convenienceFee))) {
            activeConvenienceFee = Number(tenant.convenienceFee);
          }
          if (tenant.convenienceFeeType) activeConvenienceFeeType = tenant.convenienceFeeType;
        } else {
          tenantFailed = true;
        }
      } catch (tenantErr) {
        tenantFailed = true;
        this._logger.warn('[Finalize Booking] Tenant resolution failed:', tenantErr);
      }

      let stationLookupFailed = false;
      let reviewReason = '';
      if (booking.stationId || booking.chargerId || ocppConnectionName) {
        let st = null;
        try {
          if (booking.stationId) {
            st = await Station.findByPk(booking.stationId).catch(() => null);
          }
          if (!st) {
            const chgId = booking.chargerId || ocppConnectionName;
            if (chgId) {
              const charger = await Charger.findOne({
                where: {
                  [Op.or]: [
                    { id: String(chgId) },
                    { ocppId: String(chgId) },
                    { name: String(chgId) },
                  ],
                },
              }).catch(() => null);
              if (charger?.stationId) {
                st = await Station.findByPk(charger.stationId).catch(() => null);
              }
            }
          }
        } catch (stErr) {
          this._logger.error('[Finalize Booking] Error during station lookup:', stErr);
        }

        if (st) {
          stationOverrideObj = st;
          if (!creditedAdminId && st.adminId) creditedAdminId = st.adminId;
          if (!creditedOwnerId && st.ownerId) creditedOwnerId = st.ownerId;

          const resolved = resolveCommissionAndFeeRates({
            station: st,
            creditedAdminId,
            activeGstRate,
            baseSuperAdminRate: activeSuperAdminRate,
            baseAdminRate: activeAdminRate,
            baseGatewayRate: activeGatewayRate,
            baseOwnerRate: activeOwnerRate,
            baseSessionFee: activeSessionFee,
            baseSessionFeeType: activeSessionFeeType,
            baseConvenienceFee: activeConvenienceFee,
            baseConvenienceFeeType: activeConvenienceFeeType,
          });

          activeSuperAdminRate = resolved.activeSuperAdminRate;
          activeAdminRate = resolved.activeAdminRate;
          activeGatewayRate = resolved.activeGatewayRate;
          activeOwnerRate = resolved.activeOwnerRate;
          activeSessionFee = resolved.activeSessionFee;
          activeSessionFeeType = resolved.activeSessionFeeType;
          activeConvenienceFee = resolved.activeConvenienceFee;
          activeConvenienceFeeType = resolved.activeConvenienceFeeType;
        } else if (booking.stationId) {
          stationLookupFailed = true;
          reviewReason = `Station lookup failed for stationId: ${booking.stationId}`;
        }
      }

      let isNeedsReview = false;
      if (stationLookupFailed) isNeedsReview = true;
      const hasStationCustomRates = Boolean(
        stationOverrideObj?.isCustom || stationOverrideObj?.hasCustomCommission,
      );
      if (tenantFailed && !hasStationCustomRates) {
        isNeedsReview = true;
        reviewReason = reviewReason || 'Tenant defaults failed and station has no custom rates';
      }
      if (energy === 0) {
        isNeedsReview = true;
        reviewReason = reviewReason || 'Zero meter reading during session finalization';
      }

      const hasAssignedAdmin = Boolean(
        creditedAdminId &&
          String(creditedAdminId).trim() !== '' &&
          String(creditedAdminId).trim() !== 'null',
      );

      const snapFin = calculateSessionFinancials(
        {
          ...b,
          adminId: creditedAdminId,
          ownerId: creditedOwnerId,
          energy,
          actualAmount: actual,
          durationMinutes,
          sessionCharge: b.sessionCharge ?? activeSessionFee,
          convenienceFee: b.convenienceFee ?? activeConvenienceFee,
          totalFee:
            (b.sessionCharge ?? activeSessionFee) + (b.convenienceFee ?? activeConvenienceFee),
          ratePerKwh: rate,
        },
        {
          hasAssignedAdmin,
          adminId: creditedAdminId,
          superAdminRate: activeSuperAdminRate,
          superAdminCommissionType: activeSuperAdminCommissionType,
          superAdminPerKwhRate: activeSuperAdminPerKwhRate,
          adminShareRate: hasAssignedAdmin ? activeAdminRate : 0.0,
          adminCommissionType: activeAdminCommissionType,
          adminPerKwhRate: activeAdminPerKwhRate,
          ownerShareRate: activeOwnerRate,
          gatewayRate: activeGatewayRate,
          commissionGstRate: activeGstRate,
          sessionFee: activeSessionFee,
          sessionFeeType: activeSessionFeeType,
          convenienceFee: activeConvenienceFee,
          convenienceFeeType: activeConvenienceFeeType,
          stationOverrides: stationOverrideObj,
          rate,
          forceRecalculate: true,
        },
      );

      let snapshotPayload = snapFin;
      if (typeof snapFin.financialSnapshot === 'string') {
        try {
          snapshotPayload = JSON.parse(snapFin.financialSnapshot);
        } catch (_) {
          snapshotPayload = { ...snapFin };
        }
      }
      snapshotPayload.financialStatus = isNeedsReview ? 'NEEDS_REVIEW' : 'SETTLED';
      if (isNeedsReview) {
        snapshotPayload.reviewReason = reviewReason;
      }
      const finalSnapshotStr = JSON.stringify(snapshotPayload);

      let latestBooking = booking;
      await withTransaction(async (tx) => {
        const lockedBooking = await Booking.findByPk(booking.id, {
          transaction: tx,
          forUpdate: true,
        });
        if (!lockedBooking) return;

        latestBooking =
          (await Booking.updateByPk(
            lockedBooking.id,
            {
              status: finalStatus,
              endTime: new Date(),
              isLive: false,
              isPaused: false,
              energy,
              durationMinutes,
              actualAmount: actual,
              refundedAmount: Math.max(0, refund),
              gstAmount: Math.round(retainedGST * 100) / 100,
              energyCharge: Math.round(energy * rate * 100) / 100,
              paymentStatus: refund > 0 ? 'refunded' : 'completed',
              financialStatus: isNeedsReview ? 'NEEDS_REVIEW' : 'SETTLED',
              finalMeterReceived: true,
              adminId: creditedAdminId,
              ownerId: creditedOwnerId,
              adminCommissionAmount: snapFin.adminCommission,
              ownerCommissionAmount: snapFin.ownerCommission,
              superAdminCommissionAmount: snapFin.superAdminCommission,
              landOwnerCommissionAmount: snapFin.landOwnerCommission,
              gatewayFeeAmount: snapFin.gatewayFee,
              financialSnapshot: finalSnapshotStr,
              adminCommissionRate: hasAssignedAdmin ? activeAdminRate : 0.0,
              ownerCommissionRate: activeOwnerRate,
              superAdminCommissionRate: activeSuperAdminRate,
              gatewayRate: activeGatewayRate,
              commissionGstRate: activeGstRate,
            },
            { transaction: tx },
          )) || lockedBooking;

        if (!isNeedsReview) {
          try {
            const landOwnerComm = Number(snapFin.landOwnerCommission) || 0;
            const creditedLandOwnerId =
              stationOverrideObj?.landOwnerId ?? booking.landOwnerId ?? null;
            if (landOwnerComm > 0 && creditedLandOwnerId) {
              const existingLoTxs = await WalletTransaction.findAll({
                where: {
                  userId: creditedLandOwnerId,
                  reference: booking.id,
                  category: { [Op.in]: ['RENT_CREDIT', 'RENT_ADJUSTMENT'] },
                },
                transaction: tx,
                forUpdate: true,
              });

              const totalPriorCredits = existingLoTxs.reduce(
                (sum, wtx) => sum + (Number(wtx.amount) || 0),
                0,
              );
              const roundedPrior = Math.round(totalPriorCredits * 100) / 100;
              const targetComm = Math.round(landOwnerComm * 100) / 100;
              const delta = Math.round((targetComm - roundedPrior) * 100) / 100;

              if (delta < 0) {
                await Booking.updateByPk(
                  lockedBooking.id,
                  { financialStatus: 'NEEDS_REVIEW' },
                  { transaction: tx },
                );
              } else if (delta > 0) {
                const isInitialCredit = existingLoTxs.length === 0;
                const txCategory = isInitialCredit ? 'RENT_CREDIT' : 'RENT_ADJUSTMENT';
                const txTitle = isInitialCredit
                  ? 'Land Lease Rent — Charging Session'
                  : 'Land Lease Rent — Meter Adjustment';
                const txDesc = isInitialCredit
                  ? `Land rent for session ${booking.bookingCode || booking.id} (${energy.toFixed(3)} kWh)`
                  : `Incremental land rent adjustment for session ${booking.bookingCode || booking.id}`;

                const loUser = await User.findByPk(creditedLandOwnerId, {
                  transaction: tx,
                  forUpdate: true,
                });
                if (loUser) {
                  const currentLoBal = Math.round(Number(loUser.walletBalance || 0) * 100) / 100;
                  const newLoBal = Math.round((currentLoBal + delta) * 100) / 100;
                  await User.updateByPk(
                    creditedLandOwnerId,
                    { walletBalance: newLoBal },
                    { transaction: tx },
                  );
                }
                await WalletTransaction.create(
                  {
                    id: crypto.randomUUID(),
                    userId: creditedLandOwnerId,
                    type: 'credit',
                    amount: delta,
                    title: txTitle,
                    category: txCategory,
                    status: 'Success',
                    description: txDesc,
                    reference: booking.id,
                  },
                  { transaction: tx },
                );
              }
            }
          } catch (loErr) {
            this._logger.error('[Finalize Booking] Failed to create Land Owner wallet entry:', loErr);
          }
        }

        if (isHardwareUpdate) {
          const prevRefund = Number(b.refundedAmount || 0);
          const refundDiff = Math.round((prevRefund - refund) * 100) / 100;
          if (refundDiff > 0 && b.userId && b.userId !== 'RFID_USER') {
            const user = await User.findByPk(b.userId, { transaction: tx, forUpdate: true });
            if (user) {
              const currentWallet = Number(user.walletBalance || 0);
              const newWallet = Math.round((currentWallet - refundDiff) * 100) / 100;
              await User.updateByPk(b.userId, { walletBalance: newWallet }, { transaction: tx });
              await WalletTransaction.create(
                {
                  id: crypto.randomUUID(),
                  userId: b.userId,
                  type: 'debit',
                  amount: refundDiff,
                  title: 'Final Meter Adjustment',
                  category: 'charge',
                  status: 'Success',
                  description: `Final meter adjustment (${energy} kWh delivered)`,
                  reference: b.id,
                  paymentMode: 'Wallet',
                },
                { transaction: tx },
              );
            }
          } else if (prevRefund === 0 && refund > 0 && b.userId && b.userId !== 'RFID_USER') {
            const existingRefund = await Refund.findOne({
              where: { bookingId: lockedBooking.id },
              transaction: tx,
              forUpdate: true,
            });
            if (!existingRefund) {
              const user = await User.findByPk(b.userId, { transaction: tx, forUpdate: true });
              if (user) {
                const currentWallet = Number(user.walletBalance || 0);
                const newWallet = Math.round((currentWallet + refund) * 100) / 100;
                await User.updateByPk(b.userId, { walletBalance: newWallet }, { transaction: tx });
                await WalletTransaction.create(
                  {
                    id: crypto.randomUUID(),
                    userId: b.userId,
                    type: 'credit',
                    amount: refund,
                    title: 'Session Refund',
                    category: 'refund',
                    status: 'Success',
                    description: 'Charging session refund',
                    reference: b.id,
                    paymentMode: 'Wallet',
                  },
                  { transaction: tx },
                );
              }
              await Refund.create(
                {
                  id: crypto.randomUUID(),
                  bookingId: b.id,
                  userId: b.userId,
                  amount: refund,
                  reason: 'Unused charging reservation auto-refunded to wallet',
                  status: 'approved',
                },
                { transaction: tx },
              );
            }
          }
        } else if (refund > 0 && b.userId && b.userId !== 'RFID_USER') {
          const existingRefund = await Refund.findOne({
            where: { bookingId: lockedBooking.id },
            transaction: tx,
            forUpdate: true,
          });
          if (!existingRefund) {
            const user = await User.findByPk(b.userId, { transaction: tx, forUpdate: true });
            if (user) {
              const currentWallet = Number(user.walletBalance || 0);
              const newWallet = Math.round((currentWallet + refund) * 100) / 100;
              await User.updateByPk(b.userId, { walletBalance: newWallet }, { transaction: tx });
              await WalletTransaction.create(
                {
                  id: crypto.randomUUID(),
                  userId: b.userId,
                  type: 'credit',
                  amount: refund,
                  title: 'Session Refund',
                  category: 'refund',
                  status: 'Success',
                  description: 'Charging session refund',
                  reference: b.id,
                  paymentMode: 'Wallet',
                },
                { transaction: tx },
              );
            }
            await Refund.create(
              {
                id: crypto.randomUUID(),
                bookingId: b.id,
                userId: b.userId,
                amount: refund,
                reason: 'Unused charging reservation auto-refunded to wallet',
                status: 'approved',
              },
              { transaction: tx },
            );
          }
        } else if (refund < 0 && b.userId && b.userId !== 'RFID_USER') {
          const extraDue = Math.abs(refund);
          const user = await User.findByPk(b.userId, { transaction: tx, forUpdate: true });
          if (user) {
            const currentWallet = Number(user.walletBalance || 0);
            const newWallet = Math.round((currentWallet - extraDue) * 100) / 100;
            await User.updateByPk(b.userId, { walletBalance: newWallet }, { transaction: tx });
            await WalletTransaction.create(
              {
                id: crypto.randomUUID(),
                userId: b.userId,
                type: 'debit',
                amount: extraDue,
                title: 'Overshoot Recovery',
                category: 'charge',
                status: 'Success',
                description: `Charging session major overshoot recovery (${energy} kWh delivered)`,
                reference: b.id,
                paymentMode: 'Wallet',
              },
              { transaction: tx },
            );
          }
        }

        try {
          if (txDbId) {
            await Transaction.updateAll(
              { totalCost: actual, totalKwh: energy },
              { id: txDbId },
              { transaction: tx },
            );
          } else if (transactionId) {
            await Transaction.updateAll(
              { totalCost: actual, totalKwh: energy },
              { transactionId: String(transactionId) },
              { transaction: tx },
            );
          } else if (b.transactionId) {
            await Transaction.updateAll(
              { totalCost: actual, totalKwh: energy },
              { transactionId: String(b.transactionId) },
              { transaction: tx },
            );
          }
        } catch (txErr) {
          this._logger.warn(`[Finalize Booking] Could not sync Transaction totalCost:`, txErr);
        }
      });

      try {
        liveSessionEmitter.emitSessionEnd({
          sessionId: booking.id,
          endTime: new Date(),
          finalEnergy: energy,
          status: finalStatus,
        });
      } catch (err) {
        this._logger.error('Failed to emit booking session end:', err);
      }

      try {
        const hooks = getAppHooks();
        if (typeof hooks.ensureBookingInvoice === 'function') {
          await hooks.ensureBookingInvoice(latestBooking, true);
        }
      } catch (err) {
        this._logger.error('Failed to send completion invoice email:', err);
      }

      emitSessionSummary(this._logger, {
        txId: transactionId || b.transactionId || 'none',
        bookingId: booking.id,
        chargerId: ocppConnectionName,
        userId: b.userId || null,
        idTag: extraMeta?.idTag || b.idTag || null,
        startTime: extraMeta?.startTime || b.startTime || null,
        stopTime: extraMeta?.stopTime || latestBooking?.endTime || new Date().toISOString(),
        meterStart: extraMeta?.meterStart ?? b.meterStart ?? null,
        meterStop: extraMeta?.meterStop ?? b.meterStop ?? null,
        energyKwh: energy,
        cost: actual,
        stopReason: extraMeta?.stopReason || b.stoppedReason || finalStatus,
        endedBy: resolveSessionEndOrigin({
          bookingId: booking.id,
          transactionId: transactionId || b.transactionId,
          stopReason: extraMeta?.stopReason || b.stoppedReason,
        }),
      });
    } catch (error) {
      this._logger.error('[Finalize Booking] Error during finalizing booking:', error);
    }
  }

  async _evaluatePredictiveAutoStop(
    activeBooking,
    currentEnergyKwh,
    targetEnergyKwh,
    currentPowerKw,
    ocppConnectionName,
    tenantId,
    protocol,
    transactionId,
  ) {
    const bookingId = activeBooking.id;
    if (['stopping', 'completed', 'cancelled'].includes(activeBooking.status)) return;

    if (predictiveAutoStopTimers.has(bookingId)) {
      clearTimeout(predictiveAutoStopTimers.get(bookingId));
      predictiveAutoStopTimers.delete(bookingId);
    }

    if (currentEnergyKwh >= targetEnergyKwh || targetEnergyKwh <= 0) return;

    const remEnergyKwh = targetEnergyKwh - currentEnergyKwh;
    if (currentPowerKw <= 0.05) return;

    const remSecs = (remEnergyKwh / currentPowerKw) * 3600;
    if (remSecs > 0 && remSecs <= 120) {
      const now = Date.now();
      const lastTrigger = triggerMessageCooldowns.get(bookingId) || 0;
      if (now - lastTrigger > 120000 && activeBooking.status !== 'stopping') {
        triggerMessageCooldowns.set(bookingId, now);
        const connectorId = activeBooking.connectorId ? Number(activeBooking.connectorId) : 1;
        if (protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6')) {
          void this.sendCall(
            ocppConnectionName,
            tenantId,
            OCPPVersion.OCPP1_6,
            OCPP_CallAction.TriggerMessage,
            { requestedMessage: 'MeterValues', connectorId },
          ).catch(() => {});
        } else {
          void this.sendCall(
            ocppConnectionName,
            tenantId,
            OCPPVersion.OCPP2_0_1,
            OCPP_CallAction.TriggerMessage,
            { requestedMessage: 'MeterValue', evse: { id: connectorId } },
          ).catch(() => {});
        }
      }

      const bufferSecs = 0.2;
      const delayMs = Math.max(50, Math.floor((remSecs - bufferSecs) * 1000));
      const { Booking } = createAppModels(this._logger);

      const timerHandle = setTimeout(async () => {
        predictiveAutoStopTimers.delete(bookingId);
        try {
          const reCheckBooking = await Booking.findByPk(bookingId);
          if (reCheckBooking && ['active', 'starting'].includes(reCheckBooking.status)) {
            const updatedRows = await Booking.updateAll(
              { status: 'stopping' },
              { id: bookingId, status: { [Op.in]: ['active', 'starting'] } },
            );
            if (updatedRows.length > 0) {
              if (protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6')) {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP1_6,
                  OCPP_CallAction.RemoteStopTransaction,
                  { transactionId: parseInt(transactionId.toString(), 10) },
                );
              } else {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP2_0_1,
                  OCPP_CallAction.RequestStopTransaction,
                  { transactionId: transactionId.toString() },
                );
              }
            }
          }
        } catch (err) {
          this._logger.error(
            `[PREDICTIVE METER ERROR] Failed to execute timer auto-stop for booking ${bookingId}:`,
            err,
          );
        }
      }, delayMs);

      timerHandle.unref?.();
      predictiveAutoStopTimers.set(bookingId, timerHandle);
    }
  }
}
