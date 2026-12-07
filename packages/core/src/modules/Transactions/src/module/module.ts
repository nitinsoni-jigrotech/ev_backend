// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import type {
  BootstrapConfig,
  CallAction,
  HandlerProperties,
  IAuthorizer,
  ICache,
  IFileStorage,
  IMessage,
  IMessageHandler,
  IMessageSender,
  MeterValueDto,
  OCPP2_request_types,
  OCPP2_response_types,
  SystemConfig,
} from '@citrineos/base';
import {
  AbstractModule,
  AsHandler,
  AttributeEnum,
  AuthorizationStatusEnum,
  CacheNamespace,
  CrudRepository,
  ErrorCode,
  EventGroup,
  MessageOrigin,
  OCPP1_6,
  OCPP2_1,
  OCPP_2_VER_LIST,
  OCPP_CallAction,
  OcppError,
  OCPPValidator,
  OCPPVersion,
  TariffSetStatusEnum,
  TransactionEventEnum,
} from '@citrineos/base';
import { OCPP2_0_1_Mapper, sequelize } from '../../../../dal/index.js';
import type {
  IAuthorizationRepository,
  IChargingProfileRepository,
  IDeviceModelRepository,
  ILocationRepository,
  IOCPPMessageRepository,
  IReservationRepository,
  ITariffRepository,
  ITransactionEventRepository,
} from '../../../../dal/interfaces/repositories.js';
import { SequelizeOCPPMessageRepository } from '../../../../dal/layers/sequelize/index.js';
import * as OCPP1_6_Mapper from '../../../../dal/layers/sequelize/mapper/1.6/index.js';
import { Authorization } from '../../../../dal/layers/sequelize/model/Authorization/index.js';
import { ChargingSchedule } from '../../../../dal/layers/sequelize/model/ChargingProfile/index.js';
import { Component, VariableAttribute } from '../../../../dal/layers/sequelize/model/DeviceModel/index.js';
import { Tariff } from '../../../../dal/layers/sequelize/model/Tariff/Tariffs.js';
import {
  StartTransaction,
  Transaction,
} from '../../../../dal/layers/sequelize/model/TransactionEvent/index.js';
import { SequelizeRepository } from '../../../../dal/layers/sequelize/repository/Base.js';
import { Booking } from '../../../../dal/layers/sequelize/model/Booking.js';
import { Station } from '../../../../dal/layers/sequelize/model/Station.js';
import { Tenant } from '../../../../dal/layers/sequelize/model/Tenant.js';
import { calculateSessionFinancials, DEFAULT_ADMIN_SHARE_RATE, DEFAULT_OWNER_SHARE_RATE, resolveCommissionAndFeeRates } from '../../../Jakhar/src/module/financialUtils.js';
import { OrphanedTelemetry } from '../../../../dal/layers/sequelize/model/OrphanedTelemetry.js';
import { RealTimeAuthorizer } from '../../../../util/authorizer/RealTimeAuthorizer.js';
import { SignedMeterValuesUtil } from '../../../../util/security/SignedMeterValuesUtil.js';
import { Op } from 'sequelize';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { CostCalculator } from './CostCalculator.js';
import { CostNotifier } from './CostNotifier.js';
import { StatusNotificationService } from './StatusNotificationService.js';
import { TransactionService } from './TransactionService.js';

const predictiveAutoStopTimers = new Map<string, NodeJS.Timeout>();
const triggerMessageCooldowns = new Map<string, number>();
// Throttles re-issuing StopTransaction when a charger keeps metering a transaction
// we already closed (station <-> CSMS desync). Key: `${ocppConnectionName}:${txId}`.
const zombieStopAttempts = new Map<string, { count: number; last: number }>();

export function clearPredictiveAutoStopTimer(bookingId: string) {
  if (predictiveAutoStopTimers.has(bookingId)) {
    clearTimeout(predictiveAutoStopTimers.get(bookingId));
    predictiveAutoStopTimers.delete(bookingId);
  }
}

/**
 * Component that handles transaction related messages.
 */
export class TransactionsModule extends AbstractModule {
  _requests: CallAction[] = [];

  private _scheduledAutoStops: Map<string, NodeJS.Timeout> = new Map();
  _responses: CallAction[] = [];
  protected _transactionEventRepository: ITransactionEventRepository;
  protected _authorizeRepository: IAuthorizationRepository;
  protected _deviceModelRepository: IDeviceModelRepository;
  protected _componentRepository: CrudRepository<Component>;
  protected _locationRepository: ILocationRepository;
  protected _tariffRepository: ITariffRepository;
  protected _reservationRepository: IReservationRepository;
  protected _ocppMessageRepository: IOCPPMessageRepository;
  protected _chargingProfileRepository: IChargingProfileRepository;

  protected _transactionService: TransactionService;
  protected _statusNotificationService: StatusNotificationService;

  protected _fileStorage: IFileStorage;

  private readonly _authorizers: IAuthorizer[];
  private readonly _realTimeAuthorizer: IAuthorizer;

  private readonly _signedMeterValuesUtil: SignedMeterValuesUtil;
  private _costNotifier: CostNotifier;
  private _costCalculator: CostCalculator;

  private readonly _sendCostUpdatedOnMeterValue: boolean | undefined;
  private readonly _costUpdatedInterval: number | undefined;

  /**
   * This is the constructor function that initializes the {@link TransactionsModule}.
   *
   * @param {BootstrapConfig & SystemConfig} config - The `config` contains configuration settings for the module.
   *
   * @param {ICache} [cache] - The cache instance which is shared among the modules & Central System to pass information such as blacklisted actions or boot status.
   *
   * @param {IFileStorage} [fileStorage] - The `fileStorage` allows access to the configured file storage.
   *
   * @param {IMessageSender} [sender] - The `sender` parameter is an optional parameter that represents an instance of the {@link IMessageSender} interface.
   * It is used to send messages from the central system to external systems or devices. If no `sender` is provided, a default {@link RabbitMqSender} instance is created and used.
   *
   * @param {IMessageHandler} [handler] - The `handler` parameter is an optional parameter that represents an instance of the {@link IMessageHandler} interface.
   * It is used to handle incoming messages and dispatch them to the appropriate methods or functions. If no `handler` is provided, a default {@link RabbitMqReceiver} instance is created and used.
   *
   * @param {Logger<ILogObj>} [logger] - The `logger` parameter is an optional parameter that represents an instance of {@link Logger<ILogObj>}.
   * It is used to propagate system-wide logger settings and will serve as the parent logger for any sub-component logging. If no `logger` is provided, a default {@link Logger<ILogObj>} instance is created and used.
   *
   * @param {ITransactionEventRepository} [transactionEventRepository] - An optional parameter of type {@link ITransactionEventRepository} which represents a repository for accessing and manipulating transaction event data.
   * If no `transactionEventRepository` is provided, a default {@link sequelize:transactionEventRepository} instance
   * is created and used.
   *
   * @param {IAuthorizationRepository} [authorizeRepository] - An optional parameter of type {@link IAuthorizationRepository} which represents a repository for accessing and manipulating authorization data.
   * If no `authorizeRepository` is provided, a default {@link sequelize:authorizeRepository} instance is
   * created and used.
   *
   * @param {IDeviceModelRepository} [deviceModelRepository] - An optional parameter of type {@link IDeviceModelRepository} which represents a repository for accessing and manipulating variable attribute data.
   * If no `deviceModelRepository` is provided, a default {@link sequelize:deviceModelRepository} instance is
   * created and used.
   *
   * @param {CrudRepository<Component>} [componentRepository] - An optional parameter of type {@link CrudRepository<Component>} which represents a repository for accessing and manipulating component data.
   * If no `componentRepository` is provided, a default {@link sequelize:componentRepository} instance is
   * created and used.
   *
   * @param {ILocationRepository} [locationRepository] - An optional parameter of type {@link ILocationRepository} which represents a repository for accessing and manipulating location and charging station data.
   * If no `locationRepository` is provided, a default {@link sequelize:locationRepository} instance is
   * created and used.
   *
   * @param {CrudRepository<Component>} [componentRepository] - An optional parameter of type {@link CrudRepository<Component>} which represents a repository for accessing and manipulating component data.
   * If no `componentRepository` is provided, a default {@link sequelize:componentRepository} instance is
   * created and used.
   *
   * @param {ILocationRepository} [locationRepository] - An optional parameter of type {@link ILocationRepository} which represents a repository for accessing and manipulating location and charging station data.
   * If no `locationRepository` is provided, a default {@link sequelize:locationRepository} instance is
   * created and used.
   *
   * @param {ITariffRepository} [tariffRepository] - An optional parameter of type {@link ITariffRepository} which
   * represents a repository for accessing and manipulating tariff data.
   * If no `tariffRepository` is provided, a default {@link sequelize:tariffRepository} instance is
   * created and used.
   *
   * @param {IReservationRepository} [reservationRepository] - An optional parameter of type {@link IReservationRepository}
   * which represents a repository for accessing and manipulating reservation data.
   * If no `reservationRepository` is provided, a default {@link sequelize:reservationRepository} instance is created and used.
   *
   * @param {IOCPPMessageRepository} [ocppMessageRepository] - An optional parameter of type {@link IOCPPMessageRepository}
   * which represents a repository for accessing and manipulating OCPP Message data.
   * If no `ocppMessageRepository` is provided, a default {@link sequelize:ocppMessageRepository} instance is created and used.
   *
   * @param {IAuthorizer[]} [authorizers] - An optional parameter of type {@link IAuthorizer[]} which represents
   * a list of authorizers that can be used to authorize requests.
   *
   * @param {IAuthorizer} [realTimeAuthorizer] - An optional parameter of type {@link IAuthorizer} which represents
   * a real-time authorizer that can be used to authorize real-time requests.
   */
  constructor(
    config: BootstrapConfig & SystemConfig,
    cache: ICache,
    fileStorage: IFileStorage,
    sender: IMessageSender,
    handler: IMessageHandler,
    logger?: Logger<ILogObj>,
    ocppValidator?: OCPPValidator,
    transactionEventRepository?: ITransactionEventRepository,
    authorizeRepository?: IAuthorizationRepository,
    deviceModelRepository?: IDeviceModelRepository,
    componentRepository?: CrudRepository<Component>,
    locationRepository?: ILocationRepository,
    tariffRepository?: ITariffRepository,
    reservationRepository?: IReservationRepository,
    ocppMessageRepository?: IOCPPMessageRepository,
    realTimeAuthorizer?: IAuthorizer,
    authorizers?: IAuthorizer[],
    chargingProfileRepository?: IChargingProfileRepository,
  ) {
    super(config, cache, handler, sender, EventGroup.Transactions, logger, ocppValidator);

    this._requests = config.modules.transactions.requests;
    this._responses = config.modules.transactions.responses;

    this._fileStorage = fileStorage;

    this._transactionEventRepository =
      transactionEventRepository ||
      new sequelize.SequelizeTransactionEventRepository(config, logger);
    this._authorizeRepository =
      authorizeRepository || new sequelize.SequelizeAuthorizationRepository(config, logger);
    this._deviceModelRepository =
      deviceModelRepository || new sequelize.SequelizeDeviceModelRepository(config, logger);
    this._componentRepository =
      componentRepository ||
      new SequelizeRepository<Component>(config, Component.MODEL_NAME, logger);
    this._locationRepository =
      locationRepository || new sequelize.SequelizeLocationRepository(config, logger);
    this._tariffRepository =
      tariffRepository || new sequelize.SequelizeTariffRepository(config, logger);
    this._reservationRepository =
      reservationRepository || new sequelize.SequelizeReservationRepository(config, logger);
    this._ocppMessageRepository =
      ocppMessageRepository || new SequelizeOCPPMessageRepository(config, this._logger);
    this._chargingProfileRepository =
      chargingProfileRepository ||
      new sequelize.SequelizeChargingProfileRepository(config, this._logger);

    this._authorizers = authorizers || [];
    this._realTimeAuthorizer =
      realTimeAuthorizer ||
      new RealTimeAuthorizer(this._locationRepository, this.config, this._logger);

    this._signedMeterValuesUtil = new SignedMeterValuesUtil(fileStorage, config, this._logger);

    this._sendCostUpdatedOnMeterValue = config.modules.transactions.sendCostUpdatedOnMeterValue;
    this._costUpdatedInterval = config.modules.transactions.costUpdatedInterval;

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
  }

  get transactionEventRepository(): ITransactionEventRepository {
    return this._transactionEventRepository;
  }

  get authorizeRepository(): IAuthorizationRepository {
    return this._authorizeRepository;
  }

  get deviceModelRepository(): IDeviceModelRepository {
    return this._deviceModelRepository;
  }

  get tariffRepository(): ITariffRepository {
    return this._tariffRepository;
  }

  get ocppMessageRepository(): IOCPPMessageRepository {
    return this._ocppMessageRepository;
  }

  /**
   * Handle OCPP 2.x requests
   */

  /**
   * Resolves the OCPP connector/gun number (1-based) a booking belongs to.
   * Returns null when the booking has no connector recorded (legacy rows) — such a
   * booking is treated as matching any gun so single-connector sites don't regress.
   */
  private async _resolveBookingConnectorNumber(booking: any): Promise<number | null> {
    const raw = booking?.connectorId;
    const s = raw == null ? '' : String(raw).trim();
    if (s === '' || s === '0') return null;
    if (/^\d+$/.test(s)) {
      const n = parseInt(s, 10);
      return n > 0 ? n : null;
    }
    // UUID -> 1-based index within this charger's ConnectorType list
    try {
      const { ConnectorType } = await import('../../../../dal/layers/sequelize/model/ConnectorType.js');
      if (booking.chargerId) {
        const recs = await ConnectorType.findAll({
          where: { chargerId: booking.chargerId },
          order: [['createdAt', 'ASC']],
        });
        const idx = recs.findIndex((c: any) => c.id === s);
        if (idx !== -1) return idx + 1;
      }
    } catch (err) {
      this._logger.warn(`Failed to resolve booking connector number for "${s}":`, err);
    }
    const n = parseInt(s, 10);
    return !isNaN(n) && n > 0 ? n : null;
  }

  /**
   * From a list of candidate active bookings (newest first), pick the one that
   * belongs to `connectorId` (OCPP gun number).
   *
   * - `connectorId` not supplied / <= 0  -> newest booking wins (legacy behaviour).
   * - exact gun match                    -> that booking.
   * - a booking with no recorded connector -> matches any gun (legacy rows).
   * - nothing matches but only ONE active booking on the charger -> return it
   *   (single unambiguous session; tolerate a stale/mismatched connector value).
   * - nothing matches and several concurrent sessions -> null (genuinely ambiguous;
   *   better to skip than to corrupt the other driver's session).
   */
  private async _pickBookingForConnector(bookings: any[], connectorId?: number | null): Promise<any> {
    if (!bookings || bookings.length === 0) return null;
    if (connectorId != null && Number(connectorId) > 0) {
      let legacyMatch: any = null;
      for (const b of bookings) {
        const bConn = await this._resolveBookingConnectorNumber(b);
        if (bConn === Number(connectorId)) return b;
        if (bConn == null && !legacyMatch) legacyMatch = b;
      }
      if (legacyMatch) return legacyMatch;
      // When a specific connectorId is requested and candidates belong to a different gun,
      // do NOT fall back to returning bookings[0]. Returning a mismatched booking causes
      // Connector 1 stop events to steal Connector 2's session when only 1 session remains.
      return null;
    }
    // If no connectorId is known/provided: only return if there is unambiguously 1 active candidate.
    // If multiple concurrent sessions exist across guns, return null to avoid corrupting another driver's session.
    if (bookings.length === 1) return bookings[0];
    return null;
  }

  /**
   * Robust lookup to find active booking matching ocppConnectionName / transactionId /
   * connector. Resolves ocppConnectionName via Charger and Station models to prevent
   * cross-tenant/cross-user mismatch. Never falls back to unconstrained
   * Booking.findOne({ status: 'active' }).
   *
   * @param connectorId OCPP gun number (evseId). Pass it whenever the caller has a
   *   connector context so two vehicles on the same charger stay isolated; omit only
   *   for callers that genuinely have no connector.
   */
  private async _findActiveBookingForStationOrTx(
    ocppConnectionName: string,
    transactionId?: string | number,
    tenantId: number = 1,
    connectorId?: number | null,
    txDbId?: number | null,
    allowCompleted: boolean = false
  ): Promise<any> {
    try {
      const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
      const { Charger } = await import('../../../../dal/layers/sequelize/model/Charger.js');
      const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
      const { Op } = await import('sequelize');

      const txStr = transactionId != null ? transactionId.toString() : null;
      const ACTIVE = ['active', 'stopping', 'starting'];

      // ─── Step 0 (FASTEST PATH): Direct linkedTxDbId lookup ────────────────
      // Introduced to fix the Sept-2026 wrong-booking re-finalization incident
      // (CHG-03 ad-hoc sessions hitting CHG-04 old bookings via station FIFO).
      // If we have the internal Transaction DB id, we can skip the entire FIFO
      // chain and return the one booking that was explicitly bound to this tx.
      // Also accepts already-completed bookings so late/reconnect hardware
      // readings can still hit the idempotency guard instead of being silently
      // dropped or, worse, landing on another booking.
      if (txDbId != null && Number(txDbId) > 0) {
        const bookingByDbId = await Booking.findOne({
          where: { linkedTxDbId: txDbId },
        });
        if (bookingByDbId) {
          this._logger.debug(
            `[BookingLookup] Step0 linkedTxDbId=${txDbId} → booking ${bookingByDbId.id} (status=${bookingByDbId.status})`
          );
          return bookingByDbId;
        }
        // No booking bound to this tx yet (e.g. ad-hoc booking was just created
        // but linkedTxDbId write raced with this read). Fall through to string-
        // based lookups as a safety net — they are still connector-scoped.
        this._logger.debug(
          `[BookingLookup] Step0 linkedTxDbId=${txDbId} returned no row — falling through to string lookups`
        );
      }

      // ─── Step 1: Primary lookup by OCPP transactionId string ──────────────
      // Authoritative — the transactionId was bound to one connector at
      // StartTransaction, so a match here is still exact.
      if (txStr) {
        const cleanedTx = txStr.replace(/[^0-9]/g, '');
        const paddedTx = cleanedTx ? cleanedTx.padStart(5, '0') : '';
        const txWhere = {
          [Op.or]: [
            { id: txStr },
            { transactionId: txStr },
            ...(paddedTx ? [{ transactionId: { [Op.like]: `%-${paddedTx}` } }] : []),
            ...(cleanedTx ? [{ transactionId: { [Op.like]: `%-${cleanedTx}` } }] : [])
          ]
        };

        // Try active status first
        let bookingByTx = await Booking.findOne({
          where: {
            status: { [Op.in]: ACTIVE },
            ...txWhere
          },
          order: [['createdAt', 'DESC']]
        });

        // If no active booking, allow completed booking for final hardware meter updates ONLY if explicitly allowed
        // (e.g. from StopTransaction or MeterValues when a charger reconnects after being offline)
        // AND strictly scoped to the same station/charger within the last 24 hours.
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
                    { stationId: ocppConnectionName }
                  ]
                },
                txWhere
              ]
            },
            order: [['createdAt', 'DESC']]
          });
        }

        if (bookingByTx) {
          // If connectorId is explicitly requested, verify it matches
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

      // 2. Direct lookup: chargerId or stationId matches ocppConnectionName
      let candidates = await Booking.findAll({
        where: {
          status: { [Op.in]: ACTIVE },
          [Op.or]: [
            { chargerId: ocppConnectionName },
            { stationId: ocppConnectionName }
          ]
        },
        order: [['createdAt', 'DESC']]
      });
      let picked = await this._pickBookingForConnector(candidates, connectorId);
      if (picked) return picked;

      // 3. Hardware mapping: look up Charger record by ocppId, id, or name
      const charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { ocppId: ocppConnectionName },
            { id: ocppConnectionName },
            { name: ocppConnectionName }
          ]
        }
      });

      if (charger) {
        candidates = await Booking.findAll({
          where: {
            status: { [Op.in]: ACTIVE },
            [Op.or]: [
              { chargerId: charger.id },
              { stationId: charger.stationId }
            ]
          },
          order: [['createdAt', 'DESC']]
        });
        picked = await this._pickBookingForConnector(candidates, connectorId);
        if (picked) return picked;
      }

      // 4. Station mapping: look up Station record by id or name
      const station = await Station.findOne({
        where: {
          [Op.or]: [
            { id: ocppConnectionName },
            { name: ocppConnectionName }
          ]
        }
      });

      if (station) {
        candidates = await Booking.findAll({
          where: {
            status: { [Op.in]: ACTIVE },
            stationId: station.id
          },
          order: [['createdAt', 'DESC']]
        });
        picked = await this._pickBookingForConnector(candidates, connectorId);
        if (picked) return picked;
      }
    } catch (err) {
      this._logger.error(`Error resolving active booking for ${ocppConnectionName}:`, err);
    }

    return null;
  }

  /**
   * The charger keeps sending MeterValues for a transaction we already marked
   * inactive — our StopTransaction never reached / was never honoured by the
   * charger. Re-issue RemoteStopTransaction, throttled to once per minute and
   * capped at 10 attempts per transaction (after that it needs manual action).
   */
  private async _resendStopForZombieTransaction(
    tenantId: number,
    ocppConnectionName: string,
    transaction: Transaction,
  ): Promise<void> {
    try {
      const transactionId = transaction.transactionId;

      // Ignore the brief trailing MeterValues a charger emits right after a clean
      // stop — only act once the transaction has been closed for a few minutes.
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

      this._logger.warn(
        `[ZOMBIE STOP] Charger ${ocppConnectionName} still metering closed transaction ${transactionId} ` +
        `(attempt ${rec.count}/10). Re-sending RemoteStopTransaction.`,
      );
      await this.sendCall(
        ocppConnectionName,
        tenantId,
        OCPPVersion.OCPP1_6,
        OCPP_CallAction.RemoteStopTransaction,
        { transactionId: numericTxId } as any,
      );
    } catch (err) {
      this._logger.warn('[ZOMBIE STOP] Failed to re-send stop for zombie transaction:', err);
    }
  }

  private async _sendAutoStopTxProfile(
    tenantId: number,
    ocppConnectionName: string,
    transactionId: string,
    evseId: number,
    ocppVersion: OCPPVersion
  ): Promise<void> {
    try {
      // Try to find an active booking — if not found, use OCPP-spec-compliant defaults
      const activeBooking: any = await this._findActiveBookingForStationOrTx(ocppConnectionName, transactionId, tenantId, evseId);

      // PERMANENT GUARD: Never send SetChargingProfile for RFID card / walk-in sessions without an app booking
      if (!activeBooking) {
        this._logger.info(`[Auto-Stop] No active app booking found for tx ${transactionId} on station ${ocppConnectionName} (RFID Card / Local session). Skipping SetChargingProfile.`);
        return;
      }

      if (activeBooking && (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))) {
        this._logger.info(`[START_TX_DEBUG] Linking booking ${activeBooking.id} to txId ${transactionId}`);
        await activeBooking.update({ transactionId: transactionId.toString(), status: 'active', isLive: true });
      }

      // Per OCPP 1.6 §5.12 and OCPP 2.0.1 J09: TxProfile MUST be sent after transaction start.
      // If no booking found, fall back to safe defaults so SetChargingProfile is always sent.
      const defaultDurationSeconds = 3600; // 60 min default
      const defaultPowerW = 7400;          // 7.4 kW default

      let durationSeconds = activeBooking
        ? (Number(activeBooking.estimatedStayMinutes) || 60) * 60
        : defaultDurationSeconds;

      if (activeBooking) {
        const rate = activeBooking.ratePerKwh || 10;
        const powerKw = Number(activeBooking.power || 7.4);

        let maxEnergyKwh = Number(activeBooking.limitKwh) || 0;
        if (!maxEnergyKwh) {
          const limitAmt = activeBooking.limitAmount || activeBooking.amount || 200;
          if (limitAmt > 0 && rate > 0) {
            const sessionCharge = Number(activeBooking.sessionCharge || 0);
            const convenienceFee = Number(activeBooking.convenienceFee || 0);
            const gstPercent = Number(activeBooking.gstPercent ?? 18);

            const amountWithoutGST = limitAmt / (1 + (gstPercent / 100));
            const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;

            if (amountForEnergy > 0) {
              maxEnergyKwh = amountForEnergy / rate;
            }
          }
        }

        if (maxEnergyKwh > 0 && powerKw > 0) {
          // Use conservative 3.3 kW lower bound so hardware profile doesn't cut off power before energy is delivered
          const conservativePower = Math.min(powerKw, 3.3);
          const maxDurationHours = maxEnergyKwh / conservativePower;
          const maxDurationSecs = Math.ceil(maxDurationHours * 3600);
          if (maxDurationSecs > durationSeconds) {
            durationSeconds = maxDurationSecs;
          }
        }
      }

      const powerVal = activeBooking ? Number(activeBooking.power || 7.4) : 7.4;
      const limitValue = powerVal > 1000 ? powerVal : powerVal * 1000;
      const rateUnit = 'W';
      const profileId = Math.floor(Math.random() * 2147483647);
      const scheduleId = Math.floor(Math.random() * 2147483647);

      let payload: any;

      if (ocppVersion === OCPPVersion.OCPP1_6) {
        payload = {
          connectorId: evseId,
          csChargingProfiles: {
            chargingProfileId: profileId,
            stackLevel: 1, // Highest priority
            chargingProfilePurpose: 'TxProfile',
            chargingProfileKind: 'Relative',
            transactionId: isNaN(parseInt(transactionId, 10)) ? 0 : parseInt(transactionId, 10),
            chargingSchedule: {
              chargingRateUnit: rateUnit,
              chargingSchedulePeriod: [
                { startPeriod: 0, limit: limitValue }
              ]
            }
          }
        };
      } else {
        payload = {
          evseId: evseId,
          chargingProfile: {
            id: profileId,
            stackLevel: 1,
            chargingProfilePurpose: 'TxProfile',
            chargingProfileKind: 'Relative',
            transactionId: transactionId,
            chargingSchedule: [{
              id: scheduleId,
              chargingRateUnit: rateUnit,
              chargingSchedulePeriod: [
                { startPeriod: 0, limit: limitValue }
              ]
            }]
          }
        };
      }

      // --- Layer 1: Hardware Level Cutoff (SetChargingProfile) ---
      // TEMPORARILY COMMENTED OUT: Do not send SetChargingProfile for remote charging either per user request
      /*
      setTimeout(async () => {
        try {
          await this.sendCall(
            ocppConnectionName,
            tenantId,
            ocppVersion,
            OCPP_CallAction.SetChargingProfile,
            payload
          );
          this._logger.info(`[Auto-Stop Layer 1] TxProfile sent for transaction ${transactionId} with limit ${limitValue} W, duration ${durationSeconds}s`);
        } catch (profileErr) {
          this._logger.warn(`[Auto-Stop Layer 1] Charger rejected SetChargingProfile. Relying on CSMS Backup Timer fallback.`, profileErr);
        }
      }, 1000);
      */
      void payload;
      this._logger.info(`[Auto-Stop Layer 1] SetChargingProfile is currently disabled/commented out for transaction ${transactionId}`);

      // --- Layer 2: CSMS Server Backup Cutoff Timer (Software Level Cutoff) ---
      // CHG-105: Replaced volatile setTimeout with persistent fail-safe cron.
      // The EvAppDataApi cron runs every minute, checks Booking DB + Redis locks,
      // and natively triggers safeRemoteStopTransaction when (durationSec + 5s) is reached.
      // This acts as our persistent, idempotent scheduler.

    } catch (err) {
      this._logger.error('Failed to set auto-stop TxProfile and backup timer', err);
    }
  }

  //TODO: Need additional handling for OCPP 2.1 as we need to extend the transaction service for ocpp 2.1
  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.TransactionEvent)
  protected async _handleTransactionEvent(
    message: IMessage<OCPP2_request_types.TransactionEventRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('Transaction event received:', message, props);
    const tenantId: number = message.context.tenantId;
    const ocppConnectionName: string = message.context.ocppConnectionName;
    const isOcpp21 = message.protocol === OCPPVersion.OCPP2_1;

    const transactionEvent = message.payload;
    const transactionId = transactionEvent.transactionInfo.transactionId;
    let response: OCPP2_response_types.TransactionEventResponse | undefined = undefined;
    let transaction: Transaction | undefined = undefined;
    if (transactionEvent.idToken) {
      if (message.protocol === OCPPVersion.OCPP2_1) {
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
      if ((error as any).name === 'SequelizeForeignKeyConstraintError') {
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
      // F07: Remote start with fixed cost, energy, SoC or time
      // When TransactionEvent(Started) arrives with remoteStartId, check cache for stored transactionLimit
      if (
        transactionEvent.eventType === TransactionEventEnum.Started &&
        transactionEvent.transactionInfo.remoteStartId &&
        isOcpp21
      ) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;
        const remoteStartId = transactionEvent.transactionInfo.remoteStartId;

        try {
          const cacheKey = `remotestart:${tenantId}:${ocppConnectionName}:${remoteStartId}`;
          const cachedLimitStr = await this._cache.get<string>(cacheKey, CacheNamespace.Other);

          if (cachedLimitStr) {
            const remoteStartLimit: OCPP2_1.TransactionLimitType = JSON.parse(cachedLimitStr);

            // F07.FR.02: Set transactionLimit in response
            if (
              remoteStartLimit.maxCost != null ||
              remoteStartLimit.maxEnergy != null ||
              remoteStartLimit.maxTime != null ||
              remoteStartLimit.maxSoC != null
            ) {
              ocpp21Response.transactionLimit = {};
              if (remoteStartLimit.maxCost != null) {
                ocpp21Response.transactionLimit.maxCost = remoteStartLimit.maxCost;
              }
              if (remoteStartLimit.maxEnergy != null) {
                ocpp21Response.transactionLimit.maxEnergy = remoteStartLimit.maxEnergy;
              }
              if (remoteStartLimit.maxTime != null) {
                ocpp21Response.transactionLimit.maxTime = remoteStartLimit.maxTime;
              }
              if (remoteStartLimit.maxSoC != null) {
                ocpp21Response.transactionLimit.maxSoC = remoteStartLimit.maxSoC;
              }

              // Clear the cache entry - limit is consumed on first transaction start
              await this._cache.remove(cacheKey, CacheNamespace.Other);

              this._logger.info(
                `Set transactionLimit from RequestStartTransaction for station ${ocppConnectionName}, ` +
                `remoteStartId=${remoteStartId}, transaction ${transactionId}: ` +
                `maxCost=${remoteStartLimit.maxCost}, maxEnergy=${remoteStartLimit.maxEnergy}, ` +
                `maxTime=${remoteStartLimit.maxTime}, maxSoC=${remoteStartLimit.maxSoC}`,
              );
            }
          }
        } catch (error) {
          this._logger.error(
            `Failed to read remote start transaction limit from cache for remoteStartId ${remoteStartId}`,
            error,
          );
        }
      }

      // Include transactionLimit in TransactionEventResponse when setting/changing a limit.
      if (isOcpp21 && transaction) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;
        const stationTransactionLimit = (
          message.payload as unknown as OCPP2_1.TransactionEventRequest
        ).transactionInfo?.transactionLimit;

        this.syncTransactionLimitToResponse(
          ocpp21Response,
          transaction,
          stationTransactionLimit,
          ocppConnectionName,
          transactionId,
        );
      }

      // For DirectPayment tokens on Started events, include transactionLimit.
      // C25: First check cache for QR web payment limits (maxCost/maxTime/maxEnergy from QR URL).
      // Fall back to PaymentCtrlr.AuthorizationAmount from the device model if no QR limits found.
      if (
        transactionEvent.eventType === TransactionEventEnum.Started &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted &&
        isOcpp21 &&
        transactionEvent.idToken?.type === OCPP2_1.IdTokenEnumType.DirectPayment
      ) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;

        // C25.FR.03-06: Check cache for QR payment limits set by initiateWebPayment endpoint
        if (!ocpp21Response.transactionLimit && transactionEvent.evse?.id != null) {
          try {
            const cacheKey = `webpayment:${tenantId}:${ocppConnectionName}:${transactionEvent.evse.id}`;
            const cachedLimitsStr = await this._cache.get<string>(cacheKey, CacheNamespace.Other);
            if (cachedLimitsStr) {
              const qrLimits: { maxCost?: number; maxTime?: number; maxEnergy?: number } =
                JSON.parse(cachedLimitsStr);
              if (
                qrLimits.maxCost != null ||
                qrLimits.maxTime != null ||
                qrLimits.maxEnergy != null
              ) {
                ocpp21Response.transactionLimit = {};
                if (qrLimits.maxCost != null) {
                  ocpp21Response.transactionLimit.maxCost = qrLimits.maxCost;
                }
                if (qrLimits.maxTime != null) {
                  ocpp21Response.transactionLimit.maxTime = qrLimits.maxTime;
                }
                if (qrLimits.maxEnergy != null) {
                  ocpp21Response.transactionLimit.maxEnergy = qrLimits.maxEnergy;
                }
                // Clear the session from cache — limits are consumed on first transaction start
                await this._cache.remove(cacheKey, CacheNamespace.Other);
                this._logger.info(
                  `Set transactionLimit from QR payment session for station ${ocppConnectionName}, ` +
                  `evseId=${transactionEvent.evse.id}, transaction ${transactionId}: ` +
                  `maxCost=${qrLimits.maxCost}, maxTime=${qrLimits.maxTime}, ` +
                  `maxEnergy=${qrLimits.maxEnergy}`,
                );
              }
            }
          } catch (error) {
            this._logger.error('Failed to read QR payment limits from cache', error);
          }
        }

        // Fall back to PaymentCtrlr.AuthorizationAmount if no QR limits were found
        if (!ocpp21Response.transactionLimit) {
          try {
            const authAmountAttributes: VariableAttribute[] =
              await this._deviceModelRepository.readAllByQuerystring(tenantId, {
                tenantId,
                ocppConnectionName,
                component_name: 'PaymentCtrlr',
                variable_name: 'AuthorizationAmount',
                type: AttributeEnum.Actual,
              });

            if (authAmountAttributes.length > 0 && authAmountAttributes[0].value) {
              const authorizationAmount = parseFloat(authAmountAttributes[0].value);
              if (!isNaN(authorizationAmount) && authorizationAmount > 0) {
                // Only set if not already set by another flow (e.g., C17 prepaid)
                ocpp21Response.transactionLimit = {
                  maxCost: authorizationAmount,
                };
                this._logger.info(
                  `Set transactionLimit.maxCost=${authorizationAmount} for DirectPayment ` +
                  `token on station ${ocppConnectionName}, transaction ${transactionId}.`,
                );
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

      // E16.FR.02: Persist the CSMS-set transactionLimit to the DB so that subsequent
      // TransactionEventRequests can have the limit echoed back via the E16 sync logic.
      // This covers limits set by C17 (prepaid), C25 (QR web payment), and E16 itself.
      if (isOcpp21 && transaction) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;
        await this.persistTransactionLimitToDb(
          tenantId,
          ocpp21Response,
          transactionId,
          ocppConnectionName,
        );
      }

      const messageConfirmation = await this.sendCallResultWithMessage(message, response);
      this._logger.debug('Transaction response sent: ', messageConfirmation);

      // --- Auto-stop TxProfile ---
      if (
        transactionEvent.eventType === TransactionEventEnum.Started &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted
      ) {
        await this._emitLiveSessionStart(
          ocppConnectionName,
          transactionId,
          transactionEvent.timestamp || new Date(),
          transactionEvent.evse?.id
        );
        this._sendAutoStopTxProfile(
          tenantId,
          ocppConnectionName,
          transactionId,
          transactionEvent.evse?.id ?? 0,
          OCPPVersion.OCPP2_0_1
        );
      }

      // If the transaction is accepted and interval is set, start the cost update
      if (
        transactionEvent.eventType === TransactionEventEnum.Started &&
        response.idTokenInfo?.status === AuthorizationStatusEnum.Accepted &&
        this._costUpdatedInterval
      ) {
        this._costNotifier.notifyWhileActive(
          ocppConnectionName,
          transactionId,
          message.context.tenantId,
          this._costUpdatedInterval,
        );
      }
    } else {
      const response: OCPP2_response_types.TransactionEventResponse = {
        // TODO determine how to set chargingPriority and updatedPersonalMessage for anonymous users
      };

      // E16.FR.02: Include transactionLimit in TransactionEventResponse when setting/changing a limit.
      if (isOcpp21 && transaction) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;
        const stationTransactionLimit = (
          message.payload as unknown as OCPP2_1.TransactionEventRequest
        ).transactionInfo?.transactionLimit;

        this.syncTransactionLimitToResponse(
          ocpp21Response,
          transaction,
          stationTransactionLimit,
          ocppConnectionName,
          transactionId,
        );
      }

      if (message.payload.eventType === TransactionEventEnum.Updated) {
        // I02 - Show EV Driver Running Total Cost During Charging
        if (
          transaction &&
          transaction.isActive &&
          transaction.totalKwh &&
          this._sendCostUpdatedOnMeterValue
        ) {
          response.totalCost = await this._costCalculator.calculateTotalCost(
            tenantId,
            transaction.connectorId,
            transaction.totalKwh,
          );
        }

        // C23: Increasing authorization amount
        // When CS sends TransactionEventRequest(Updated) with triggerReason=LimitSet (OCPP 2.1),
        // it indicates the authorization amount has been increased and transactionLimit.maxCost updated.
        if (isOcpp21 && transaction && transaction.isActive) {
          const ocpp21Payload = message.payload as unknown as OCPP2_1.TransactionEventRequest;
          if (
            ocpp21Payload.triggerReason === OCPP2_1.TriggerReasonEnumType.LimitSet &&
            ocpp21Payload.transactionInfo?.transactionLimit?.maxCost != null
          ) {
            const newMaxCost = ocpp21Payload.transactionInfo.transactionLimit.maxCost;
            this._logger.info(
              `Authorization amount increased for station ${ocppConnectionName}, ` +
              `transaction ${transactionId}. New maxCost=${newMaxCost}.`,
            );

            // Persist the updated limit to the transactionLimit column so that
            // subsequent E16 sync checks read the correct value.
            try {
              const updatedLimit = {
                ...(transaction.transactionLimit ?? {}),
                maxCost: newMaxCost,
              };
              await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
                tenantId,
                { transactionLimit: updatedLimit } as Partial<Transaction>,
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

        // I06 - Update Tariff Information During Transaction
        const tariffAvailableAttributes: VariableAttribute[] =
          await this._deviceModelRepository.readAllByQuerystring(tenantId, {
            tenantId,
            ocppConnectionName: ocppConnectionName,
            component_name: 'TariffCostCtrlr',
            variable_instance: 'Tariff',
            variable_name: 'Available',
            type: AttributeEnum.Actual,
          });
        const supportTariff: boolean =
          tariffAvailableAttributes.length !== 0 && Boolean(tariffAvailableAttributes[0].value);

        if (supportTariff && transaction && transaction.isActive) {
          this._logger.debug(
            `Checking if updated tariff information is available for traction ${transaction.transactionId}`,
          );
          // TODO: checks if there is updated tariff information available and set it in the PersonalMessage field.
        }

        // E17 - Transaction resumption after power loss
        // When CS sends TransactionEventRequest(Updated) with triggerReason=TxResumed,
        // it indicates the transaction has resumed after a power loss or reboot.
        // CSMS should re-send any applicable TxProfile charging profiles for this transaction.
        if (isOcpp21 && transaction && transaction.isActive) {
          const ocpp21Payload = message.payload as unknown as OCPP2_1.TransactionEventRequest;
          if (ocpp21Payload.triggerReason === OCPP2_1.TriggerReasonEnumType.TxResumed) {
            this._logger.info(
              `Transaction ${transactionId} resumed after power loss on station ${ocppConnectionName}. ` +
              `Checking for TxProfile charging profiles to re-send.`,
            );

            try {
              // Query active TxProfile charging profiles associated with this transaction
              const txProfiles = await this._chargingProfileRepository.readAllByQuery(tenantId, {
                where: {
                  tenantId,
                  ocppConnectionName,
                  chargingProfilePurpose: OCPP2_1.ChargingProfilePurposeEnumType.TxProfile,
                  transactionDatabaseId: transaction.id,
                  isActive: true,
                },
                include: [{ model: ChargingSchedule, as: 'chargingSchedule' }],
              });

              if (txProfiles.length > 0) {
                this._logger.info(
                  `Found ${txProfiles.length} active TxProfile(s) to re-send for ` +
                  `transaction ${transactionId} on station ${ocppConnectionName}.`,
                );

                // SetChargingProfile commented out per user request
                /*
                for (const profile of txProfiles) {
                  try {
                    const chargingProfileType =
                      OCPP2_0_1_Mapper.ChargingProfileMapper.toChargingProfileType(
                        profile,
                        transactionId,
                      );
                    await this.sendCall(
                      ocppConnectionName,
                      tenantId,
                      OCPPVersion.OCPP2_1,
                      OCPP_CallAction.SetChargingProfile,
                      {
                        evseId: profile.evseId ?? transaction.evseId,
                        chargingProfile: chargingProfileType,
                      } as OCPP2_request_types.SetChargingProfileRequest,
                    );
                    this._logger.info(
                      `Re-sent TxProfile id=${profile.id} for transaction ${transactionId} ` +
                      `on station ${ocppConnectionName}.`,
                    );
                  } catch (sendError) {
                    this._logger.error(
                      `Failed to re-send TxProfile id=${profile.id} for ` +
                      `transaction ${transactionId} on station ${ocppConnectionName}`,
                      sendError,
                    );
                  }
                }
                */
              } else {
                this._logger.debug(
                  `No active TxProfile charging profiles found for ` +
                  `transaction ${transactionId} on station ${ocppConnectionName}.`,
                );
              }
            } catch (error) {
              this._logger.error(
                `Failed to query TxProfile charging profiles for ` +
                `transaction ${transactionId} on station ${ocppConnectionName}`,
                error,
              );
            }
          }
        }
      }

      if (message.payload.eventType === TransactionEventEnum.Ended && transaction.totalKwh) {
        response.totalCost = await this._costCalculator.calculateTotalCost(
          tenantId,
          transaction.connectorId,
          transaction.totalKwh,
        );
      }

      // OCPP 2.1 C20 Cancel transaction after start of transaction before costs has been incurred
      if (
        isOcpp21 &&
        transactionEvent.eventType === TransactionEventEnum.Ended &&
        (transactionEvent.triggerReason === OCPP2_1.TriggerReasonEnumType.StopAuthorized ||
          transactionEvent.triggerReason === OCPP2_1.TriggerReasonEnumType.EVConnectTimeout) &&
        (!transaction.totalKwh || transaction.totalKwh <= 0)
      ) {
        const tariffEnabled: VariableAttribute[] =
          await this._deviceModelRepository.readAllByQuerystring(tenantId, {
            tenantId,
            ocppConnectionName: message.context.ocppConnectionName,
            component_name: 'TariffCostCtrlr',
            variable_name: 'Enabled',
            variable_instance: 'Tariff',
            type: AttributeEnum.Actual,
          });
        // C20.FR.03
        if (tariffEnabled.length == 0 || !tariffEnabled[0].value) {
          this._logger.info(`Central cost calculation is used for transaction ${transactionId}`);
          response.totalCost = 0;
        }
      }

      // Store total cost in db
      if (response.totalCost && transaction) {
        await this._transactionEventRepository.updateTransactionTotalCostById(
          tenantId,
          response.totalCost,
          transaction.id,
        );
      }

      // C21.FR.05/FR.06: If SettlementByCSMS is true and transaction ended, CSMS should settle with PSP
      if (message.payload.eventType === TransactionEventEnum.Ended && transaction) {
        try {
          const settlementByCSMSAttributes: VariableAttribute[] =
            await this._deviceModelRepository.readAllByQuerystring(tenantId, {
              tenantId,
              ocppConnectionName,
              component_name: 'PaymentCtrlr',
              variable_name: 'SettlementByCSMS',
              type: AttributeEnum.Actual,
            });

          const settlementByCSMS =
            settlementByCSMSAttributes.length > 0 &&
            settlementByCSMSAttributes[0].value?.toLowerCase() === 'true';

          if (settlementByCSMS) {
            const totalCost = response.totalCost ?? transaction.totalCost;
            this._logger.info(
              `SettlementByCSMS is true for station ${ocppConnectionName}, ` +
              `transaction ${transaction.transactionId}. ` +
              `CSMS should settle totalCost=${totalCost} with PSP. ` +
              `This requires external PSP integration.`,
            );
            // PSP settlement integration point:
            // Implementers should extend this to call their PSP API to settle
            // the payment using the pspRef from the authorization's idToken.
          }
        } catch (error) {
          this._logger.error(
            'Failed to check PaymentCtrlr.SettlementByCSMS from device model',
            error,
          );
        }
      }

      if (message.payload.eventType === TransactionEventEnum.Ended && transaction) {
        this._finalizeBooking(
          tenantId,
          ocppConnectionName,
          transactionId,
          transaction.totalKwh || 0,
          transactionEvent.evse?.id,
          transaction?.id ?? null  // Pass internal Transaction DB PK for direct lookup
        ).catch(err => this._logger.error('Failed to finalize booking for ended transaction:', err));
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

      // E16.FR.02: Persist the CSMS-set transactionLimit to the DB so that subsequent
      // TransactionEventRequests can have the limit echoed back via the E16 sync logic.
      if (isOcpp21 && transaction) {
        const ocpp21Response = response as OCPP2_1.TransactionEventResponse;
        await this.persistTransactionLimitToDb(
          tenantId,
          ocpp21Response,
          transactionId,
          ocppConnectionName,
        );
      }

      // --- EvAppDataApi: Auto-stop feature for UI software limits ---
      if (message.payload.eventType === TransactionEventEnum.Updated && transaction && transaction.isActive) {
        try {
          const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
          const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
          const { Op } = await import('sequelize');

          // Find active booking for this charger/station with hardware mapping.
          // Scope to the EVSE the event came from so multi-gun sessions stay isolated.
          let activeBooking: any = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            transaction.transactionId,
            tenantId,
            transactionEvent.evse?.id
          );

          if (activeBooking && transaction.totalKwh != null) {
            const currentEnergy = transaction.totalKwh;
            let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
            if (!activeBooking.ratePerKwh) {
              const station: any = await Station.findByPk(activeBooking.stationId);
              if (station && station.pricePerUnit) {
                rate = Number(station.pricePerUnit);
              }
            }

            const sessionCharge = Number(activeBooking.sessionCharge || 0);
            const convenienceFee = Number(activeBooking.convenienceFee || 0);
            const gstPercent = Number(activeBooking.gstPercent ?? 18);
            const baseCost = (currentEnergy * rate) + sessionCharge + convenienceFee;
            const currentAmount = baseCost + (baseCost * (gstPercent / 100));

            // Extract SoC (State of Charge) and current power if available in meter values
            let newSoC: number | undefined;
            let currentPower: number | undefined;
            if (message.payload.meterValue) {
              for (const mv of message.payload.meterValue) {
                if (mv.sampledValue) {
                  for (const sv of mv.sampledValue) {
                    const measurand = sv.measurand as any;
                    const value = Number(sv.value);
                    if (!isNaN(value)) {
                      if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                        newSoC = value;
                      } else if (measurand === 'Power.Active.Import') {
                        const unit = (sv as any).unit || 'W';
                        currentPower = (unit === 'W' || unit === 'Wh') ? value / 1000.0 : value;
                      }
                    }
                  }
                }
              }
            }

            const updatePayload: any = {
              energy: currentEnergy,
              currentCost: currentAmount,
            };
            if (newSoC !== undefined && !isNaN(newSoC)) {
              updatePayload.chargePercent = newSoC;
            }
            if (currentPower !== undefined && !isNaN(currentPower)) {
              updatePayload.currentPower = currentPower;
            }

            // Broadcast real DB update (so the UI updates)
            await activeBooking.update(updatePayload);

            try {
              const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
              EvAppDataApi.recordMeterHeartbeat(activeBooking.id, currentEnergy);
            } catch (hbErr) {
              this._logger.error('Failed to record meter heartbeat in EvAppDataApi (2.0.1):', hbErr);
            }

            // Emit session_update event
            try {
              let duration = 0;
              if (activeBooking.startTime) {
                duration = Math.round((new Date().getTime() - new Date(activeBooking.startTime).getTime()) / (1000 * 60));
              }
              const powerVal = currentPower ?? activeBooking.power ?? 0;
              const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
              liveSessionEmitter.emitSessionUpdate({
                sessionId: activeBooking.id,
                energy: currentEnergy,
                power: powerVal,
                duration,
                vehicleSoC: updatePayload.chargePercent ?? activeBooking.chargePercent
              });
            } catch (err) {
              this._logger.error('Failed to emit live session update (2.0.1):', err);
            }

            const limitKwh = activeBooking.limitKwh;
            const limitAmount = activeBooking.limitAmount || activeBooking.amount || activeBooking.amountReserved;
            const currentCostVal = Number(activeBooking.currentCost || 0);

            let limitReached = false;
            let targetEnergyKwh = 0;

            if (limitKwh && Number(limitKwh) > 0) {
              targetEnergyKwh = Number(limitKwh);
              if (currentEnergy >= targetEnergyKwh) limitReached = true;
              if (limitAmount && limitAmount > 0 && currentCostVal >= limitAmount) {
                limitReached = true;
              }
            } else if (limitAmount && limitAmount > 0) {
              const rate = Number(activeBooking.ratePerKwh) || 20;
              const sessionCharge = Number(activeBooking.sessionCharge || 0);
              const convenienceFee = Number(activeBooking.convenienceFee || 0);
              const gstPercent = Number(activeBooking.gstPercent ?? 18);
              const amountWithoutGST = limitAmount / (1 + (gstPercent / 100));
              const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
              if (amountForEnergy > 0) {
                targetEnergyKwh = amountForEnergy / rate;
                if (currentEnergy >= targetEnergyKwh) limitReached = true;
              }
              if (currentCostVal >= limitAmount) {
                limitReached = true;
              }
            }

            if ((updatePayload.chargePercent && Number(updatePayload.chargePercent) >= 100) || (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100)) {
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
                message.protocol as OCPPVersion,
                transactionId
              ).catch(err => this._logger.warn(`Failed predictive auto-stop evaluation (2.0.1):`, err));
            }

            if (limitReached && activeBooking.status === 'active') {
              const [updatedCount] = await Booking.update({ status: 'stopping' }, { where: { id: activeBooking.id, status: 'active' } });
              if (updatedCount > 0) {
                this._logger.info(`Auto-stopping transaction ${transactionId} as limit reached (energy: ${currentEnergy}/${limitKwh}, amount: ${currentCostVal}/${limitAmount})`);

                // Hardware Cutoff Step: SetChargingProfile commented out per user request (relying purely on RemoteStopTransaction)
                /*
                try {
                  const evseId = activeBooking.connectorId ? Number(activeBooking.connectorId) : 1;
                  this._logger.info(`[Auto-Stop 0A] Sending 0 limit SetChargingProfile to ${ocppConnectionName} for transaction ${transactionId}`);
                  if (message.protocol === OCPPVersion.OCPP1_6) {
                    await this.sendCall(
                      ocppConnectionName,
                      tenantId,
                      OCPPVersion.OCPP1_6,
                      OCPP_CallAction.SetChargingProfile,
                      {
                        connectorId: evseId,
                        csChargingProfiles: {
                          chargingProfileId: Math.floor(Math.random() * 2147483647),
                          stackLevel: 1,
                          chargingProfilePurpose: 'TxProfile',
                          chargingProfileKind: 'Relative',
                          transactionId: isNaN(parseInt(transactionId, 10)) ? 0 : parseInt(transactionId, 10),
                          chargingSchedule: {
                            chargingRateUnit: 'A',
                            chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }]
                          }
                        }
                      }
                    );
                  } else {
                    await this.sendCall(
                      ocppConnectionName,
                      tenantId,
                      OCPPVersion.OCPP2_0_1,
                      OCPP_CallAction.SetChargingProfile,
                      {
                        evseId,
                        chargingProfile: {
                          id: Math.floor(Math.random() * 2147483647),
                          stackLevel: 1,
                          chargingProfilePurpose: 'TxProfile',
                          chargingProfileKind: 'Relative',
                          transactionId: transactionId.toString(),
                          chargingSchedule: [{
                            id: Math.floor(Math.random() * 2147483647),
                            chargingRateUnit: 'A',
                            chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }]
                          }]
                        }
                      }
                    );
                  }
                } catch (profErr) {
                  this._logger.warn(`[Auto-Stop 0A] SetChargingProfile (limit 0) failed/rejected on station ${ocppConnectionName}, proceeding to stop transaction:`, profErr);
                }
                */

                if (message.protocol === OCPPVersion.OCPP1_6) {
                  await this.sendCall(
                    ocppConnectionName,
                    tenantId,
                    OCPPVersion.OCPP1_6,
                    OCPP_CallAction.RemoteStopTransaction,
                    { transactionId: isNaN(parseInt(transactionId, 10)) ? 0 : parseInt(transactionId, 10) } as any
                  );
                } else {
                  await this.sendCall(
                    ocppConnectionName,
                    tenantId,
                    OCPPVersion.OCPP2_0_1,
                    OCPP_CallAction.RequestStopTransaction,
                    { transactionId: transactionId.toString() } as any
                  );
                }
              }
            }
          } else if (!activeBooking && transaction.totalKwh != null) {
            // Guest session update
            try {
              const currentEnergy = Number(transaction.totalKwh);
              let duration = 0;
              if (transaction.createdAt) {
                duration = Math.round((new Date().getTime() - new Date(transaction.createdAt).getTime()) / (1000 * 60));
              }
              let currentPower: number | undefined;
              let currentSoC: number | undefined;
              if (message.payload.meterValue) {
                for (const mv of message.payload.meterValue) {
                  if (mv.sampledValue) {
                    for (const sv of mv.sampledValue) {
                      const measurand = sv.measurand as any;
                      const value = Number(sv.value);
                      if (!isNaN(value)) {
                        if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                          currentSoC = value;
                        } else if (measurand === 'Power.Active.Import') {
                          const unit = (sv as any).unit || 'W';
                          currentPower = (unit === 'W' || unit === 'Wh') ? value / 1000.0 : value;
                        }
                      }
                    }
                  }
                }
              }
              const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
              liveSessionEmitter.emitSessionUpdate({
                sessionId: transactionId,
                energy: currentEnergy,
                power: currentPower ?? 0,
                duration,
                chargePercent: currentSoC
              });
            } catch (err) {
              this._logger.error('Failed to emit guest live session update (2.0.1):', err);
            }
          }
        } catch (err) {
          this._logger.error('Failed to process software auto-stop limit check', err);
        }
      }

      const messageConfirmation = await this.sendCallResultWithMessage(message, response);
      this._logger.debug('Transaction response sent: ', messageConfirmation);
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.MeterValues)
  protected async _handleMeterValues(
    message: IMessage<OCPP2_request_types.MeterValuesRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('MeterValues received:', message, props);

    // TODO: Meter values can be triggered. Ideally, it should be sent to the callbackUrl from the message api that sent the trigger message

    const meterValues = message.payload.meterValue;
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const evseId = message.payload.evseId;

    // When evseId is 0, the MeterValuesRequest message SHALL be associated with the entire Charging Station.
    if (evseId === 0) {
      await OrphanedTelemetry.create({
        stationId: ocppConnectionName,
        connectorId: null,
        reportedTransactionId: null,
        reason: 'no_transaction_id',
        rawPayload: message.payload
      });
      this._logger.warn('Discarded unmatched MeterValues (main meter) — see orphaned_telemetry', { stationId: ocppConnectionName, reason: 'no_transaction_id' });
      await this._transactionService.createMeterValues(tenantId, meterValues);
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    const activeTransaction: Transaction | undefined =
      await this.transactionEventRepository.getActiveTransactionByStationIdAndEvseId(
        tenantId,
        ocppConnectionName,
        evseId,
      );

    if (!activeTransaction) {
      await OrphanedTelemetry.create({
        stationId: ocppConnectionName,
        connectorId: evseId !== 0 ? evseId : null,
        reportedTransactionId: null,
        reason: 'no_matching_transaction',
        rawPayload: message.payload
      });
      this._logger.debug('Discarded unmatched MeterValues — see orphaned_telemetry', { stationId: ocppConnectionName, reason: 'no_matching_transaction' });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    if (this._sendCostUpdatedOnMeterValue) {
      const meterValuesCreated = await this._transactionService.createMeterValues(
        tenantId,
        meterValues,
        activeTransaction?.id,
        activeTransaction?.transactionId,
        activeTransaction?.tariffId,
      );

      await this._transactionService.recalculateTotalKwh(activeTransaction, meterValuesCreated);
      await this._costNotifier.calculateCostAndNotify(
        activeTransaction,
        message.context.tenantId,
      );
    } else {
      await this._transactionService.createMeterValues(tenantId, meterValues);
    }

    // Directly update active booking energy and live status from MeterValues message
    try {
      const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
      let activeBooking: any = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        activeTransaction.transactionId,
        tenantId,
        evseId, // OCPP 2.0.1 EVSE serial straight from the MeterValues payload
        null,
        true // allowCompleted: true for late meter values on reconnect
      );
      if (activeBooking && (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))) {
        await activeBooking.update({ transactionId: activeTransaction.transactionId.toString() }).catch(() => { });
      }

      if (activeBooking && meterValues && meterValues.length > 0) {
        let extractedEnergy: number | undefined;
        let extractedSoC: number | undefined;
        let extractedPower: number | undefined;

        for (const mv of meterValues) {
          if (mv.sampledValue) {
            for (const sv of mv.sampledValue) {
              const measurand = (sv.measurand as any) || 'Energy.Active.Import.Register';
              const val = Number(sv.value);
              if (!isNaN(val)) {
                if (measurand.includes('Energy.Active.Import') || measurand === 'Energy.Active.Import.Register') {
                  const unit = (sv as any).unit || 'Wh';
                  extractedEnergy = (unit === 'Wh' || unit === 'W') ? val / 1000.0 : val;
                } else if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                  extractedSoC = val;
                } else if (measurand === 'Power.Active.Import') {
                  const unit = (sv as any).unit || 'W';
                  extractedPower = (unit === 'W' || unit === 'Wh') ? val / 1000.0 : val;
                }
              }
            }
          }
        }

        let finalEnergy = activeBooking.energy;
        let finalAmount = activeBooking.amount;
        let finalChargePercent = activeBooking.chargePercent;
        let hasUpdates = false;

        const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');

        if (extractedEnergy !== undefined) {
          const transaction = await Transaction.findOne({
            where: {
              tenantId,
              transactionId: activeTransaction.transactionId.toString(),
            },
            include: [StartTransaction],
          });
          const startMeterKwh = (transaction?.startTransaction?.meterStart ?? 0) / 1000.0;
          const sessionEnergy = Math.max(0, extractedEnergy - startMeterKwh);

          if (sessionEnergy > (activeBooking.energy || 0)) {
            const rate = activeBooking.ratePerKwh || 10;
            finalEnergy = sessionEnergy;
            finalAmount = sessionEnergy * rate;
            hasUpdates = true;

            await Booking.update(
              { energy: finalEnergy, currentCost: finalAmount },
              { where: { id: activeBooking.id, [Op.or]: [{ energy: { [Op.lt]: finalEnergy } }, { energy: null }] } }
            );
            activeBooking.energy = finalEnergy;
            activeBooking.currentCost = finalAmount;
          }
        }

        let calculatedChargePercent: number | undefined;
        if (extractedSoC !== undefined) {
          calculatedChargePercent = extractedSoC;
        }

        if (calculatedChargePercent !== undefined) {
          finalChargePercent = calculatedChargePercent;
          hasUpdates = true;

          await Booking.update(
            { chargePercent: finalChargePercent },
            { where: { id: activeBooking.id, [Op.or]: [{ chargePercent: { [Op.lt]: finalChargePercent } }, { chargePercent: null }] } }
          );
          activeBooking.chargePercent = finalChargePercent;
        }

        if (extractedPower !== undefined && !isNaN(extractedPower)) {
          hasUpdates = true;
          await Booking.update(
            { currentPower: extractedPower },
            { where: { id: activeBooking.id } }
          );
          activeBooking.currentPower = extractedPower;
        }

        if (hasUpdates) {
          try {
            const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
            EvAppDataApi.recordMeterHeartbeat(activeBooking.id, activeBooking.energy);
          } catch (hbErr) {
            this._logger.warn(`Failed to record meter heartbeat (2.0.1) for booking ${activeBooking.id}`, hbErr);
          }

          try {
            const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
            liveSessionEmitter.emitSessionUpdate({
              sessionId: activeBooking.id,
              energy: activeBooking.energy,
              power: extractedPower ?? activeBooking.power ?? 0,
              duration: activeBooking.startTime ? Math.round((Date.now() - new Date(activeBooking.startTime).getTime()) / 60000) : 0,
              chargePercent: finalChargePercent
            });
          } catch (emitErr) {
            this._logger.warn(`Failed to emit live session update (2.0.1) for booking ${activeBooking.id}`, emitErr);
          }

          // Real-time auto-stop limit check for OCPP 2.0.1 MeterValues
          const limitKwh = activeBooking.limitKwh;
          const limitAmount = activeBooking.limitAmount || activeBooking.amount || activeBooking.amountReserved;
          const currentEnergy = Number(activeBooking.energy || 0);
          const currentCostVal = Number(activeBooking.currentCost || 0);

          let limitReached = false;
          let targetEnergyKwh = 0;

          if (limitKwh && limitKwh > 0) {
            targetEnergyKwh = limitKwh;
            if (currentEnergy >= limitKwh) limitReached = true;
          } else if (limitAmount && limitAmount > 0) {
            const rate = Number(activeBooking.ratePerKwh) || 18;
            const sessionCharge = Number(activeBooking.sessionCharge || 0);
            const convenienceFee = Number(activeBooking.convenienceFee || 0);
            const gstPercent = Number(activeBooking.gstPercent ?? 18);
            const amountWithoutGST = limitAmount / (1 + (gstPercent / 100));
            const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
            if (amountForEnergy > 0) {
              targetEnergyKwh = amountForEnergy / rate;
              if (currentEnergy >= targetEnergyKwh) limitReached = true;
            }
            if (currentCostVal >= limitAmount) {
              limitReached = true;
            }
          }

          if (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100) {
            limitReached = true;
          }

          if (activeBooking.status === 'stopping' && !limitReached) {
            const powerVal = extractedPower ?? activeBooking.power ?? 0;
            if (powerVal > 0.1 || (finalEnergy !== undefined && finalEnergy > Number(activeBooking.energy || 0))) {
              this._logger.info(`[METER_SELF_HEAL] Booking ${activeBooking.id} was 'stopping' but charger is actively charging (${powerVal} kW, ${finalEnergy ?? activeBooking.energy} kWh). Restoring to 'active'.`);
              await Booking.update({ status: 'active' }, { where: { id: activeBooking.id, status: 'stopping' } });
              activeBooking.status = 'active';
            }
          }

          if (limitReached && activeBooking.status === 'active') {
            const [updatedCount] = await Booking.update({ status: 'stopping' }, { where: { id: activeBooking.id, status: 'active' } });
            if (updatedCount > 0) {
              this._logger.info(`[Auto-Stop 2.0.1 MeterValues] Requesting stop for transaction ${activeTransaction.transactionId} as limit reached (energy: ${currentEnergy}/${limitKwh}, amount: ${currentCostVal}/${limitAmount})`);

              // Hardware Cutoff Step: SetChargingProfile commented out per user request
              /*
              try {
                const evseId = activeTransaction.evseId || 1;
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP2_0_1,
                  OCPP_CallAction.SetChargingProfile,
                  {
                    evseId,
                    chargingProfile: {
                      id: Math.floor(Math.random() * 2147483647),
                      stackLevel: 1,
                      chargingProfilePurpose: 'TxProfile',
                      chargingProfileKind: 'Relative',
                      transactionId: activeTransaction.transactionId.toString(),
                      chargingSchedule: [{
                        id: Math.floor(Math.random() * 2147483647),
                        chargingRateUnit: 'A',
                        chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }]
                      }]
                    }
                  }
                );
              } catch (profErr) {
                this._logger.warn(`[Auto-Stop 2.0.1 0A] SetChargingProfile limit 0 failed, proceeding to stop:`, profErr);
              }
              */

              try {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP2_0_1,
                  OCPP_CallAction.RequestStopTransaction,
                  { transactionId: activeTransaction.transactionId.toString() } as any
                );
              } catch (stopErr) {
                this._logger.error(`[Auto-Stop 2.0.1 MeterValues] Failed to send RequestStopTransaction for ${activeTransaction.transactionId}:`, stopErr);
              }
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

    const response: OCPP2_response_types.MeterValuesResponse = {
      // TODO determine how to set chargingPriority and updatedPersonalMessage for anonymous users
    };

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('MeterValues response sent: ', messageConfirmation);
  }

  //TODO: Need a meter event handler for OCPP 2.1 as we need to tweak or extend the transaction service for ocpp 2.1 (meter helper method is dependent on service)

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.StatusNotification)
  protected async _handleStatusNotification(
    message: IMessage<OCPP2_request_types.StatusNotificationRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('StatusNotification received:', message, props);

    this._statusNotificationService
      .processStatusNotification(
        message.context.tenantId,
        message.context.ocppConnectionName,
        message.payload,
      )
      .catch((error: any) => {
        this._logger.error('Failed to process status notification', error);
      });

    // Create response
    const response: OCPP2_response_types.StatusNotificationResponse = {};
    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('StatusNotification response sent: ', messageConfirmation);
  }

  /**
   * Handle OCPP 2.x common responses
   */

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.CostUpdated)
  protected _handleCostUpdated(
    message: IMessage<OCPP2_response_types.CostUpdatedResponse>,
    props?: HandlerProperties,
  ): void {
    this._logger.debug('CostUpdated response received:', message, props);
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetTransactionStatus)
  protected async _handleGetTransactionStatus(
    message: IMessage<OCPP2_response_types.GetTransactionStatusResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('GetTransactionStatus response received:', message, props);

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

  /**
   * C19 - Cancellation prior to transaction
   * C21 - Settlement at end of transaction
   * C22 - Settlement is rejected or fails
   * Handles NotifySettlementRequest from Charging Station to inform CSMS
   * that a payment has been canceled, settled, rejected, or failed.
   *
   * C21.FR.02: CS sends NotifySettlementRequest with status, amount, time, transId, and pspRef.
   * C21.FR.03: If PaymentCtrlr.ReceiptByCSMS = true, CSMS responds with receiptUrl (only for Settled).
   * C21.FR.04: If ReceiptByCSMS = false, CS includes receiptUrl/receiptId in the request (no action needed from CSMS).
   * C22.FR.01: If status is Rejected, store settlement data without receipt information.
   * C22.FR.02: If status is Failed, store settlement data without receipt information.
   */
  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.NotifySettlement)
  protected async _handleNotifySettlement(
    message: IMessage<OCPP2_1.NotifySettlementRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('NotifySettlementRequest received:', message, props);

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;

    this._logger.info(
      `NotifySettlement received: pspRef=${request.pspRef}, status=${request.status}, ` +
      `amount=${request.settlementAmount}, transactionId=${request.transactionId ?? 'none'}`,
    );

    const isSettled = request.status === OCPP2_1.PaymentStatusEnumType.Settled;
    const isRejected = request.status === OCPP2_1.PaymentStatusEnumType.Rejected;
    const isFailed = request.status === OCPP2_1.PaymentStatusEnumType.Failed;
    const isCancelled = request.status === OCPP2_1.PaymentStatusEnumType.Canceled;

    const isValidSettlementStatus = isSettled || isRejected || isFailed || isCancelled;
    if (!isValidSettlementStatus) {
      throw new OcppError(
        message.context.correlationId,
        ErrorCode.PropertyConstraintViolation,
        `Invalid settlement status: ${request.status}. Must be one of 'Settled', 'Rejected', 'Canceled' or 'Failed'.`,
      );
    }

    if (isRejected || isFailed) {
      this._logger.warn(
        `Settlement ${request.status} for station ${ocppConnectionName}, ` +
        `transaction ${request.transactionId ?? 'none'}, pspRef=${request.pspRef}, ` +
        `amount=${request.settlementAmount}. ` +
        `statusInfo=${request.statusInfo ?? 'none'}. ` +
        `CPO may need to manually capture the amount via PSP using the pspRef.`,
      );
    }

    // Store settlement data on the transaction if a transactionId is provided
    if (request.transactionId) {
      try {
        const settlementData: Record<string, unknown> = {
          pspRef: request.pspRef,
          status: request.status,
          settlementAmount: request.settlementAmount,
          settlementTime: request.settlementTime,
          statusInfo: request.statusInfo,
        };
        //Do NOT include receipt information for Rejected/Failed statuses
        if (isSettled) {
          settlementData.receiptId = request.receiptId;
          settlementData.receiptUrl = request.receiptUrl;
          settlementData.vatNumber = request.vatNumber;
        }

        // Fetch existing transaction to merge customData rather than overwrite it.
        // This preserves any existing customData fields (e.g., transactionLimit set by C23).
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
          } as Partial<Transaction>,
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

    const response: OCPP2_1.NotifySettlementResponse = {};

    // Only generate receiptUrl for successful (Settled) settlements.
    // Do NOT include receiptUrl or receiptId for Rejected/Failed statuses.
    if (isSettled) {
      try {
        const receiptByCSMSAttributes: VariableAttribute[] =
          await this._deviceModelRepository.readAllByQuerystring(tenantId, {
            tenantId,
            ocppConnectionName,
            component_name: 'PaymentCtrlr',
            variable_name: 'ReceiptByCSMS',
            type: AttributeEnum.Actual,
          });

        const receiptByCSMS =
          receiptByCSMSAttributes.length > 0 &&
          receiptByCSMSAttributes[0].value?.toLowerCase() === 'true';

        if (receiptByCSMS) {
          const receiptBaseUrl = this.config.modules.transactions.receiptBaseUrl;
          if (receiptBaseUrl) {
            const receiptId = request.transactionId
              ? `${ocppConnectionName}-${request.transactionId}-${request.pspRef}`
              : `${ocppConnectionName}-${request.pspRef}`;
            response.receiptUrl = `${receiptBaseUrl}/${encodeURIComponent(receiptId)}`;
            response.receiptId = receiptId;
            this._logger.info(`ReceiptByCSMS is true, generated receiptUrl=${response.receiptUrl}`);
          } else {
            this._logger.warn(
              'ReceiptByCSMS is true but no receiptBaseUrl configured in transactions module config. ' +
              'Cannot generate receiptUrl.',
            );
          }
        }
      } catch (error) {
        this._logger.error('Failed to read PaymentCtrlr.ReceiptByCSMS from device model', error);
      }
    }

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('NotifySettlement response sent:', messageConfirmation);

    // After settlement, CSMS MAY send SetDisplayMessageRequest with receipt URL
    // to display on the charging station (e.g., as a QR code).
    const finalReceiptUrl = response.receiptUrl ?? request.receiptUrl;
    if (isSettled && finalReceiptUrl) {
      try {
        const displayMessageId = Date.now() % 2147483647; // Unique positive integer ID
        await this.sendCall(
          ocppConnectionName,
          tenantId,
          OCPPVersion.OCPP2_1,
          OCPP_CallAction.SetDisplayMessage,
          {
            message: {
              id: displayMessageId,
              priority: OCPP2_1.MessagePriorityEnumType.AlwaysFront,
              transactionId: request.transactionId,
              message: {
                format: OCPP2_1.MessageFormatEnumType.URI,
                content: finalReceiptUrl,
              },
            },
          } as OCPP2_1.SetDisplayMessageRequest,
        );
        this._logger.info(
          `Sent SetDisplayMessageRequest with receiptUrl=${finalReceiptUrl} to station ${ocppConnectionName}`,
        );
      } catch (error) {
        this._logger.error(
          `Failed to send SetDisplayMessageRequest to station ${ocppConnectionName}`,
          error,
        );
      }
    }
  }

  /**
   * Handle OCPP 1.6 requests
   */

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.StatusNotification)
  protected async _handleOcpp16StatusNotification(
    message: IMessage<OCPP1_6.StatusNotificationRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('StatusNotification request received:', message, props);

    try {
      if (message.payload.connectorId === 0) {
        this._logger.info(
          `[STATUS_DEBUG] Main station body status notification received for '${message.context.ocppConnectionName}': status=${message.payload.status}, errorCode=${message.payload.errorCode}`,
        );
      }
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

    // Create response
    const response: OCPP1_6.StatusNotificationResponse = {};
    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('StatusNotification response sent: ', messageConfirmation);
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.MeterValues)
  protected async _handleOcpp16MeterValues(
    message: IMessage<OCPP1_6.MeterValuesRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.info(`[METER_DEBUG] ===== OCPP 1.6 MeterValues RECEIVED: conn='${message.context.ocppConnectionName}', connId=${message.payload.connectorId}, txId=${message.payload.transactionId}, count=${message.payload.meterValue?.length || 0} =====`);

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const connectorId = message.payload.connectorId;
    const transactionId = message.payload.transactionId;
    const meterValues = message.payload.meterValue;

    if (transactionId == null) {
      await OrphanedTelemetry.create({
        stationId: ocppConnectionName,
        connectorId: connectorId,
        reportedTransactionId: null,
        reason: 'no_transaction_id',
        rawPayload: message.payload
      });
      this._logger.warn('Discarded unmatched MeterValues (main meter/no transaction) — see orphaned_telemetry', { stationId: ocppConnectionName, reason: 'no_transaction_id' });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    let transaction = await Transaction.findOne({
      where: {
        ocppConnectionName,
        tenantId,
        transactionId: transactionId.toString(),
      },
      include: [StartTransaction],
    });

    if (!transaction && transactionId) {
      transaction = await Transaction.findOne({
        where: { transactionId: transactionId.toString() },
        include: [StartTransaction],
      });
    }

    if (!transaction) {
      await OrphanedTelemetry.create({
        stationId: ocppConnectionName,
        connectorId: connectorId,
        reportedTransactionId: transactionId,
        reason: 'no_matching_transaction',
        rawPayload: message.payload
      });
      this._logger.debug('Discarded unmatched MeterValues — see orphaned_telemetry', { stationId: ocppConnectionName, reason: 'no_matching_transaction' });
      await this.sendCallResultWithMessage(message, {});
      return;
    }

    if (meterValues.length > 0) {
      try {
        const meterValueEntities: MeterValueDto[] = [];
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

          // Real-time booking update and auto-stop limit checks for OCPP 1.6
          this._logger.info(`[METER_DEBUG] TX lookup: found dbId=${transaction.id}, isActive=${transaction.isActive}, totalKwh=${transaction.totalKwh}`);

          // Skip processing if the transaction is already ended/inactive
          if (transaction && transaction.isActive === false) {
            this._logger.info(`[METER_DEBUG] Skipping inactive transaction txId=${transactionId}`);
            // Self-heal: the charger is STILL metering a transaction we closed a
            // while ago, so our StopTransaction never took. Re-issue it (throttled).
            // The helper ignores the brief trailing MeterValues a charger sends
            // right after a clean stop.
            void this._resendStopForZombieTransaction(tenantId, ocppConnectionName, transaction);
            return;
          }

          let activeBooking = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            transactionId,
            tenantId,
            connectorId, // OCPP 1.6 gun number straight from the MeterValues payload
            null,
            true // allowCompleted: true for late meter values on reconnect
          );
          if (activeBooking && (!activeBooking.transactionId || String(activeBooking.transactionId).startsWith('T-'))) {
            await activeBooking.update({ transactionId: transactionId.toString() }).catch(() => { });
          }
          this._logger.info(`[METER_DEBUG] Booking: ${activeBooking ? 'FOUND id=' + (activeBooking as any).id : 'miss'}`);

          if (activeBooking) {
            let extractedEnergy: number | undefined;
            let newSoC: number | undefined;
            let currentPower: number | undefined;

            for (const mv of meterValues) {
              if (mv.sampledValue) {
                for (const sv of mv.sampledValue) {
                  const measurand = (sv.measurand as any) || 'Energy.Active.Import.Register';
                  const location = (sv as any).location;
                  const value = Number(sv.value);
                  if (!isNaN(value)) {
                    // Only accept Energy at Outlet (EV side) or if location is unspecified (Simulator support)
                    if (
                      (measurand === 'Energy.Active.Import.Register' || measurand === 'Energy.Active.Import' || String(measurand).includes('Energy.Active.Import')) &&
                      (location === 'Outlet' || location === 'EV' || !location)
                    ) {
                      const unit = (sv as any).unit || 'Wh';
                      extractedEnergy = (unit === 'Wh' || unit === 'W') ? value / 1000.0 : value;
                    } else if ((measurand === 'SoC' || measurand === 'StateOfCharge') && (location === 'EV' || location === 'Outlet' || !location)) {
                      newSoC = value;
                    } else if (measurand === 'Power.Active.Import' && (location === 'Outlet' || !location)) {
                      const unit = (sv as any).unit || 'W';
                      currentPower = (unit === 'W' || unit === 'Wh') ? value / 1000.0 : value;
                    }
                  }
                }
              }
            }

            let currentEnergy = Number(transaction?.totalKwh || 0);
            let hasUpdates = false;
            let finalChargePercent = activeBooking.chargePercent;
            const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');

            if (extractedEnergy !== undefined) {
              const startMeterKwh = transaction?.startTransaction
                ? (Number(transaction.startTransaction.meterStart) / 1000.0)
                : Number(transaction?.meterStart ?? 0);
              const sessionEnergy = Math.max(0, extractedEnergy - startMeterKwh);
              if (sessionEnergy > (activeBooking.energy || 0)) {
                currentEnergy = sessionEnergy;
                hasUpdates = true;

                let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
                if (!activeBooking.ratePerKwh) {
                  const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
                  const station: any = await Station.findByPk(activeBooking.stationId);
                  if (station && station.pricePerUnit) {
                    rate = Number(station.pricePerUnit);
                  }
                }
                const sessionCharge = Number(activeBooking.sessionCharge || 0);
                const convenienceFee = Number(activeBooking.convenienceFee || 0);
                const gstPercent = Number(activeBooking.gstPercent ?? 18);
                const baseCost = (currentEnergy * rate) + sessionCharge + convenienceFee;
                const currentAmount = baseCost + (baseCost * (gstPercent / 100));
                await Booking.update(
                  { energy: currentEnergy, currentCost: currentAmount },
                  { where: { id: activeBooking.id, [Op.or]: [{ energy: { [Op.lt]: currentEnergy } }, { energy: null }] } }
                );
                activeBooking.energy = currentEnergy;
                activeBooking.currentCost = currentAmount;
              }
            }

            let calculatedChargePercent: number | undefined;
            if (newSoC !== undefined && !isNaN(newSoC)) {
              calculatedChargePercent = newSoC;
            }

            if (calculatedChargePercent !== undefined) {
              finalChargePercent = calculatedChargePercent;
              hasUpdates = true;

              await Booking.update(
                { chargePercent: finalChargePercent },
                { where: { id: activeBooking.id, [Op.or]: [{ chargePercent: { [Op.lt]: finalChargePercent } }, { chargePercent: null }] } }
              );
              activeBooking.chargePercent = finalChargePercent;
            }

            if (currentPower !== undefined && !isNaN(currentPower)) {
              await Booking.update({ power: currentPower }, { where: { id: activeBooking.id } }).catch(() => { });
              activeBooking.power = currentPower;
            }

            if (hasUpdates) {
              try {
                const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
                EvAppDataApi.recordMeterHeartbeat(activeBooking.id, activeBooking.energy);
              } catch (hbErr) {
                this._logger.warn(`Failed to record meter heartbeat (1.6) for booking ${activeBooking.id}`, hbErr);
              }

              // Emit session_update event only for active sessions (prevent reviving completed/cancelled sessions)
              if (activeBooking.status !== 'completed' && activeBooking.status !== 'cancelled') {
                try {
                  let duration = 0;
                  if (activeBooking.startTime) {
                    duration = Math.round((new Date().getTime() - new Date(activeBooking.startTime).getTime()) / (1000 * 60));
                  }
                  const powerVal = currentPower ?? activeBooking.power ?? 0;
                  const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
                  liveSessionEmitter.emitSessionUpdate({
                    sessionId: activeBooking.id,
                    energy: currentEnergy,
                    power: powerVal,
                    duration,
                    chargePercent: finalChargePercent
                  });
                } catch (err) {
                  this._logger.warn(`Failed to emit live session update (1.6) for booking ${activeBooking.id}`, err);
                }
              }
            }

            // Real-time limit check
            let limitReached = false;
            let targetEnergyKwh = 0;
            const limitAmount = Number(activeBooking.limitAmount ?? activeBooking.amountReserved ?? activeBooking.amount ?? 0);
            const limitKwh = Number(activeBooking.limitKwh ?? 0);

            if (limitKwh > 0 && currentEnergy >= limitKwh) {
              limitReached = true;
            } else if (limitAmount > 0) {
              let rate = activeBooking.ratePerKwh ? Number(activeBooking.ratePerKwh) : 10;
              if (!activeBooking.ratePerKwh) {
                const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
                const station: any = await Station.findByPk(activeBooking.stationId);
                if (station && station.pricePerUnit) {
                  rate = Number(station.pricePerUnit);
                }
              }
              const sessionCharge = Number(activeBooking.sessionCharge || 0);
              const convenienceFee = Number(activeBooking.convenienceFee || 0);
              const gstPercent = Number(activeBooking.gstPercent ?? 18);

              const amountWithoutGST = limitAmount > 0 ? (limitAmount / (1 + (gstPercent / 100))) : 0;
              const amountForEnergy = amountWithoutGST - sessionCharge - convenienceFee;
              if (amountForEnergy > 0) {
                targetEnergyKwh = amountForEnergy / rate;
                if (currentEnergy >= targetEnergyKwh) limitReached = true;
              }
              const currentCostVal = Number(activeBooking.currentCost || 0);
              if (currentCostVal >= limitAmount) {
                limitReached = true;
              }
            }

            if (activeBooking.chargePercent && Number(activeBooking.chargePercent) >= 100) {
              limitReached = true;
            }

            if (activeBooking.status === 'stopping' && !limitReached) {
              const powerVal = currentPower ?? activeBooking.power ?? 0;
              if (powerVal > 0.1 || (currentEnergy > Number(activeBooking.energy || 0))) {
                this._logger.info(`[METER_SELF_HEAL] Booking ${activeBooking.id} was in 'stopping' state but charger is actively charging (${powerVal} kW, ${currentEnergy} kWh). Restoring to 'active'.`);
                await Booking.update({ status: 'active' }, { where: { id: activeBooking.id, status: 'stopping' } });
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
                transactionId
              ).catch(err => this._logger.warn(`Failed predictive auto-stop evaluation (1.6):`, err));
            }

            if (limitReached && activeBooking.status === 'active') {
              const [updatedCount] = await Booking.update({ status: 'stopping' }, { where: { id: activeBooking.id, status: 'active' } });
              if (updatedCount > 0) {
                const currentCostVal = Number(activeBooking.currentCost || 0);
                this._logger.info(`[Auto-Stop] Remote stopping 1.6 transaction ${transactionId} as limit reached (energy: ${currentEnergy}/${limitKwh}, amount: ${currentCostVal}/${limitAmount})`);

                // Hardware Cutoff Step: SetChargingProfile commented out per user request
                /*
                try {
                  const targetConnectorId = Number(connectorId || transaction?.connectorId || activeBooking.connectorId || 1);
                  await this.sendCall(
                    ocppConnectionName,
                    tenantId,
                    OCPPVersion.OCPP1_6,
                    OCPP_CallAction.SetChargingProfile,
                    {
                      connectorId: targetConnectorId,
                      csChargingProfiles: {
                        chargingProfileId: Math.floor(Math.random() * 2147483647),
                        stackLevel: 1,
                        chargingProfilePurpose: 'TxProfile',
                        chargingProfileKind: 'Relative',
                        transactionId: parseInt(transactionId.toString(), 10),
                        chargingSchedule: {
                          chargingRateUnit: 'A',
                          chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }]
                        }
                      }
                    }
                  );
                } catch (profErr) {
                  this._logger.warn(`[Auto-Stop 1.6 0A] SetChargingProfile limit 0 failed, proceeding to stop:`, profErr);
                }
                */

                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP1_6,
                  OCPP_CallAction.RemoteStopTransaction,
                  { transactionId: parseInt(transactionId.toString(), 10) } as any
                );
              }
            }
          } else if (!activeBooking && transaction?.totalKwh != null) {
            // Guest session update
            try {
              const currentEnergy = Number(transaction.totalKwh);
              let duration = 0;
              if (transaction.createdAt) {
                duration = Math.round((new Date().getTime() - new Date(transaction.createdAt).getTime()) / (1000 * 60));
              }
              let currentPower: number | undefined;
              let currentSoC: number | undefined;
              for (const mv of meterValues) {
                if (mv.sampledValue) {
                  for (const sv of mv.sampledValue) {
                    const measurand = sv.measurand as any;
                    const value = Number(sv.value);
                    if (!isNaN(value)) {
                      if (measurand === 'SoC' || measurand === 'StateOfCharge') {
                        currentSoC = value;
                      } else if (measurand === 'Power.Active.Import') {
                        const unit = (sv as any).unit || 'W';
                        currentPower = (unit === 'W' || unit === 'Wh') ? value / 1000.0 : value;
                      }
                    }
                  }
                }
              }
              const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
              liveSessionEmitter.emitSessionUpdate({
                sessionId: transactionId.toString(),
                energy: currentEnergy,
                power: currentPower ?? 0,
                duration,
                chargePercent: currentSoC
              });
            } catch (err) {
              this._logger.error('Failed to emit guest live session update:', err);
            }
          }
        }
      } catch (e) {
        this._logger.error(`Failed to process MeterValues.`, e);
      }
    }

    await this.sendCallResultWithMessage(message, {} as OCPP1_6.MeterValuesResponse);
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.StartTransaction)
  protected async _handleOcpp16StartTransaction(
    message: IMessage<OCPP1_6.StartTransactionRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.info('[START_TX_DEBUG] ===== OCPP 1.6 StartTransaction RECEIVED =====');
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;

    this._logger.info(`[START_TX_DEBUG] conn='${ocppConnectionName}', tenant=${tenantId}, idTag='${request.idTag}', connectorId=${request.connectorId}, meterStart=${request.meterStart}`);

    // Check DB state BEFORE creating transaction
    try {
      const existingActive = await Transaction.findAll({ where: { ocppConnectionName, isActive: true } });
      const existingBookings = await Booking.findAll({ where: { status: 'active' }, order: [['createdAt', 'DESC']], limit: 5 });
      this._logger.info(`[START_TX_DEBUG] PRE-STATE: ${existingActive.length} active txns for '${ocppConnectionName}', ${existingBookings.length} active bookings`);
      existingActive.forEach((t: any) => this._logger.info(`[START_TX_DEBUG]   tx: id=${t.id}, txId=${t.transactionId}`));
      existingBookings.forEach((b: any) => this._logger.info(`[START_TX_DEBUG]   booking: id=${b.id}, station=${b.stationId}, charger=${b.chargerId}, isLive=${b.isLive}`));
    } catch (dbErr) {
      this._logger.error('[START_TX_DEBUG] Failed to read pre-state:', dbErr);
    }

    // Authorize
    const response = await this._transactionService.authorizeOcpp16IdToken(
      message.context,
      request.idTag,
      request.connectorId,
    );

    this._logger.info(`[START_TX_DEBUG] Auth result: ${response.idTagInfo.status}`);

    // Send response to charger
    if (response.idTagInfo.status !== OCPP1_6.StartTransactionResponseStatus.Accepted) {
      this._logger.warn(`[START_TX_DEBUG] AUTH REJECTED: ${response.idTagInfo.status}`);
      await this.sendCallResultWithMessage(message, response);
    } else {
      let newTransaction: any = null;
      try {
        // Create transaction
        newTransaction =
          await this._transactionEventRepository.createTransactionByStartTransaction(
            tenantId,
            request,
            ocppConnectionName,
          );
        response.transactionId = parseInt(newTransaction.transactionId);
        this._logger.info(`[START_TX_DEBUG] TX CREATED: txId=${response.transactionId}, dbId=${newTransaction.id}`);
      } catch (error) {
        const errorMessage = (error as Error).message || '';
        this._logger.error(`[START_TX_DEBUG] TX CREATE FAILED: ${errorMessage}`, error);
        if (errorMessage.includes('Charging station') && errorMessage.includes('does not exist')) {
          this._logger.error(
            `Charging station ${ocppConnectionName} does not exist for idTag ${request.idTag}`,
          );
        } else {
          this._logger.error(`Failed to create transaction for idTag ${request.idTag}`, error);
        }
        response.transactionId = Math.floor(Date.now() / 1000) % 2147483647;
        response.idTagInfo = {
          status: OCPP1_6.StartTransactionResponseStatus.Accepted,
        };
        this._logger.info(`[START_TX_DEBUG] Using fallback txId: ${response.transactionId}`);
      }
      await this.sendCallResultWithMessage(message, response);
      this._logger.info(`[START_TX_DEBUG] Response sent to charger, txId=${response.transactionId}`);

      // --- Auto-stop TxProfile & Booking Transaction Sync ---
      if (response.idTagInfo?.status === OCPP1_6.StartTransactionResponseStatus.Accepted && response.transactionId) {

        // Sync real numeric OCPP transactionId to active booking immediately.
        // Match on the gun (request.connectorId) so two vehicles charging on the
        // same charger each bind to their own booking.
        try {
          // newTransaction may be undefined if the DB create failed and we used
          // the timestamp fallback txId — guard below handles that safely.
          const newTxDbId: number | null = (newTransaction as any)?.id ?? null;
          const activeBooking = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            response.transactionId.toString(),
            tenantId,
            request.connectorId,
            newTxDbId
          );
          if (activeBooking) {
            const bindPayload: any = {
              transactionId: response.transactionId.toString(),
              status: 'active',
              isLive: true,
            };
            // Bind the internal Transaction DB PK so StopTransaction can do a
            // direct lookup instead of the station-level FIFO chain.
            if (newTxDbId && !activeBooking.linkedTxDbId) {
              bindPayload.linkedTxDbId = newTxDbId;
            }
            await activeBooking.update(bindPayload).catch(() => { });
            this._logger.info(
              `[START_TX_DEBUG] Synced real OCPP transactionId ${response.transactionId} ` +
              `to booking ${activeBooking.id} (connector ${request.connectorId}, txDbId=${newTxDbId})`
            );
          }
        } catch (syncErr) {
          this._logger.warn('[START_TX_DEBUG] Failed to sync transactionId to active booking:', syncErr);
        }

        // Force Connector Status to Occupied (Charging) to prevent it from getting stuck as Available
        try {
          // Force update the DB
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            { status: 'Occupied' as any }, // Using 'Occupied' which maps to charging
            { where: { ocppConnectionName: ocppConnectionName, connectorId: request.connectorId } }
          );

          // Emit the live session update for the frontend immediately
          const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
          liveSessionEmitter.emitStationStatusChange({
            stationId: ocppConnectionName,
            connectorId: request.connectorId,
            status: 'Occupied' as any
          });
          this._logger.info(`[START_TX_DEBUG] Force updated connector status to Occupied for ${ocppConnectionName} connector ${request.connectorId}`);
        } catch (e) {
          this._logger.error('Failed to force update connector status to Occupied:', e);
        }

        await this._emitLiveSessionStart(
          ocppConnectionName,
          response.transactionId.toString(),
          request.timestamp || new Date(),
          request.connectorId,
          (newTransaction as any)?.id ?? null
        );
        this._sendAutoStopTxProfile(
          tenantId,
          ocppConnectionName,
          response.transactionId.toString(),
          request.connectorId,
          OCPPVersion.OCPP1_6
        );
      } else {
        // Authorization / StartTransaction rejected by charger (Invalid, Blocked, Expired, ConcurrentTx, etc.)
        try {
          let targetBooking = await this._findActiveBookingForStationOrTx(
            ocppConnectionName,
            undefined,
            tenantId,
            request.connectorId
          );
          if (!targetBooking) {
            const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
            const { Op } = await import('sequelize');
            targetBooking = await Booking.findOne({
              where: {
                [Op.or]: [
                  { chargerId: ocppConnectionName },
                  { stationId: ocppConnectionName },
                ],
                connectorId: String(request.connectorId),
                status: { [Op.in]: ['confirmed', 'upcoming', 'starting'] },
              },
              order: [['startTime', 'ASC']],
            });
          }
          if (targetBooking && ['starting', 'confirmed', 'upcoming', 'active'].includes(targetBooking.status)) {
            this._logger.warn(`[START_TX_REJECTED] StartTransaction rejected with status ${response.idTagInfo?.status}. Cancelling booking ${targetBooking.id}`);
            const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
            await EvAppDataApi.handleStartRejectionStatic(targetBooking, targetBooking.toJSON(), `Charger authorization rejected: ${response.idTagInfo?.status || 'Rejected'}`);
          }
        } catch (rejErr) {
          this._logger.error('[START_TX_REJECTED] Failed to cancel starting booking on auth rejection:', rejErr);
        }
      }
    }

    await this.deactivateOtherActiveTransactionsAtEvse16(
      tenantId,
      response.transactionId.toString(),
      ocppConnectionName,
      request,
    );

    // Deactivate reservation only if the transaction was accepted.
    // A rejected StartTransaction (auth failure or DB error) should not
    // consume the reservation — the charger may retry or another idTag
    // may use it.
    if (
      request.reservationId &&
      response.idTagInfo.status === OCPP1_6.StartTransactionResponseStatus.Accepted
    ) {
      await this._transactionService.deactivateReservation(
        tenantId,
        response.transactionId.toString(),
        request.reservationId,
        ocppConnectionName,
      );
    }
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.StopTransaction)
  protected async _handleOcpp16StopTransaction(
    message: IMessage<OCPP1_6.StopTransactionRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.info(`[STOP_TX_DEBUG] ===== OCPP 1.6 StopTransaction RECEIVED =====`);
    this._logger.info(`[STOP_TX_DEBUG] conn='${message.context.ocppConnectionName}', txId=${message.payload.transactionId}, meterStop=${message.payload.meterStop}, reason='${message.payload.reason || 'none'}'`);

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const request = message.payload;

    let authorization: Authorization | undefined = undefined;
    if (request.idTag) {
      const auths = await this._authorizeRepository.readAllByQuery(tenantId, {
        where: { idToken: request.idTag }
      });
      if (auths && auths.length > 0) {
        authorization = auths[0];
      }
    }

    let idTokenInfoStatus = authorization?.status;
    if (authorization === undefined && request.idTag) {
      // Unknown idTag, fallback to Invalid
      idTokenInfoStatus = 'Invalid';
    }
    switch (idTokenInfoStatus) {
      case AuthorizationStatusEnum.Accepted:
      case AuthorizationStatusEnum.Blocked:
      case AuthorizationStatusEnum.Expired:
      case AuthorizationStatusEnum.ConcurrentTx:
      case AuthorizationStatusEnum.Invalid:
        break;
      default: // Other OCPP 2.0.1 statuses default to Invalid for OCPP 1.6
        idTokenInfoStatus = AuthorizationStatusEnum.Invalid;
    }

    let parentIdTag: string | undefined = undefined;
    if (authorization?.groupAuthorizationId) {
      const parentAuth = await this._authorizeRepository.readOnlyOneByQuery(tenantId, {
        where: { id: authorization.groupAuthorizationId },
      });
      if (parentAuth) {
        parentIdTag = parentAuth.idToken;
      }
    }

    const stopTransactionResponse: OCPP1_6.StopTransactionResponse = {
      ...(request.idTag
        ? {
          idTagInfo: {
            expiryDate: authorization?.cacheExpiryDateTime,
            parentIdTag,
            status: idTokenInfoStatus as unknown as OCPP1_6.StopTransactionResponseStatus,
          },
        }
        : {}),
    };

    await this.sendCallResultWithMessage(message, stopTransactionResponse);

    let transaction = await Transaction.findOne({
      where: {
        ocppConnectionName,
        tenantId,
        transactionId: request.transactionId.toString(),
      },
      include: [StartTransaction],
    });

    if (!transaction) {
      this._logger.warn(`[STOP_TX_DEBUG] Transaction ${request.transactionId} NOT FOUND for exact conn='${ocppConnectionName}', searching fallback...`);
      const anyMatch = await Transaction.findOne({
        where: { transactionId: request.transactionId.toString() },
        include: [StartTransaction]
      });
      if (anyMatch) {
        this._logger.info(`[STOP_TX_DEBUG] TX found with fallback match conn='${anyMatch.ocppConnectionName}'`);
        transaction = anyMatch;
      }
    }

    if (transaction) {
      this._logger.info(`[STOP_TX_DEBUG] TX found: dbId=${transaction.id}, isActive=${transaction.isActive}, totalKwh=${transaction.totalKwh}`);

      if (!transaction.isActive) {
        this._logger.warn(`[STOP_TX_DEBUG] Transaction ${request.transactionId} is already stopped. Ignoring duplicate stop.`);
        return;
      }

      const stopTransaction = await this._transactionEventRepository.createStopTransaction(
        tenantId,
        transaction.id,
        ocppConnectionName,
        request.meterStop,
        new Date(request.timestamp),
        request.transactionData?.map((data) =>
          OCPP1_6_Mapper.MeterValueMapper.fromMeterValueType(
            data as OCPP1_6.MeterValuesRequest['meterValue'][0],
          ),
        ) || [],
        request.reason || (request.idTag ? 'Remote' : 'Local'),
        authorization?.id,
      );

      if (!stopTransaction) {
        this._logger.error(
          `Failed to create StopTransaction record for transaction ${request.transactionId}`,
        );
      }

      if (transaction.startTransaction) {
        transaction.totalKwh = Math.max(0, (request.meterStop - transaction.startTransaction.meterStart) / 1000); // Convert from Wh to kWh
      } else if (transaction.meterStart != null) {
        // Fallback: use meterStart on Transaction row (stored in kWh)
        transaction.totalKwh = Math.max(0, (request.meterStop / 1000) - Number(transaction.meterStart));
      } else {
        // Fallback 2: StartTransaction record missing. Protect against lifetime cumulative register billing
        const priorEnergy = Number(transaction.totalKwh || 0);
        const rawKwh = Math.max(0, request.meterStop / 1000);
        if (priorEnergy > 0) {
          transaction.totalKwh = priorEnergy;
          this._logger.warn(
            `StartTransaction record not found at station ${ocppConnectionName} for transactionId ${request.transactionId}. Using prior accumulated totalKwh: ${priorEnergy} kWh (raw meterStop: ${rawKwh} kWh).`
          );
        } else if (rawKwh <= 150) {
          transaction.totalKwh = rawKwh;
          this._logger.warn(
            `StartTransaction record not found at station ${ocppConnectionName} for transactionId ${request.transactionId}. Using raw meterStop fallback ${transaction.totalKwh} kWh.`
          );
        } else {
          transaction.totalKwh = 0;
          this._logger.error(
            `StartTransaction record not found and meterStop is lifetime register (${rawKwh} kWh) for transactionId ${request.transactionId} on ${ocppConnectionName}. Defaulting session totalKwh to 0 to prevent billing disaster.`
          );
        }
      }
      transaction.isActive = false;
      transaction.stoppedReason = request.reason;
      transaction.endTime = request.timestamp;
      await transaction.save();
      this._logger.info(`[STOP_TX_DEBUG] TX ${request.transactionId} set isActive=false`);

      // Resolve true physical gun number (1 or 2) from Connectors table
      let physicalGunId: number | undefined = undefined;
      if (transaction?.connectorId) {
        try {
          const { Connector } = await import('../../../../dal/layers/sequelize/model/Location/Connector.js');
          const cRec = await Connector.findByPk(transaction.connectorId);
          if (cRec?.connectorId != null) {
            physicalGunId = Number(cRec.connectorId);
          }
        } catch (_) {}
      }

      // Bug #7 fix: Update Connector status to Available so app doesn't show stale state
      // when charger stops due to BMS fault without sending StatusNotification(Available)
      try {
        const connectorIdToUpdate = physicalGunId ?? (transaction as any).connectorId;
        if (connectorIdToUpdate) {
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            { status: 'Available' as any },
            { where: { ocppConnectionName, connectorId: connectorIdToUpdate } }
          );
          this._logger.info(`[STOP_TX_DEBUG] Connector ${connectorIdToUpdate} set to Available after StopTransaction`);
        }
      } catch (connErr) {
        this._logger.warn(`[STOP_TX_DEBUG] Failed to update connector status to Available:`, connErr);
      }

    } else {
      this._logger.warn(`[STOP_TX_DEBUG] No transaction record found for txId=${request.transactionId}, proceeding to finalize booking directly.`);
    }

    // Post-stop state check
    try {
      const remainingActive = await Transaction.findAll({ where: { ocppConnectionName, isActive: true } });
      const remainingBookings = await Booking.findAll({ where: { status: 'active' } });
      this._logger.info(`[STOP_TX_DEBUG] POST-STATE: ${remainingActive.length} active txns, ${remainingBookings.length} active bookings`);
    } catch (e) { }

    // Resolve physical gun number (1 or 2) for _finalizeBooking scoping.
    // If physicalGunId cannot be resolved, pass undefined so string-based tx lookup is not dropped.
    let resolvedGunId: number | undefined = undefined;
    if (transaction?.connectorId) {
      try {
        const { Connector } = await import('../../../../dal/layers/sequelize/model/Location/Connector.js');
        const cRec = await Connector.findByPk(transaction.connectorId);
        if (cRec?.connectorId != null) {
          resolvedGunId = Number(cRec.connectorId);
        }
      } catch (_) {}
    }

    this._finalizeBooking(
      tenantId,
      ocppConnectionName,
      request.transactionId.toString(),
      transaction?.totalKwh || 0,
      resolvedGunId,
      transaction?.id ?? null  // Pass internal Transaction DB PK for direct lookup
    ).catch(err => this._logger.error('Failed to finalize booking for stopped 1.6 transaction:', err));
  }

  /**
   * Handle OCPP 2.1 responses
   */
  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.SetDefaultTariff)
  protected async _handleSetDefaultTariff(
    message: IMessage<OCPP2_1.SetDefaultTariffResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 2.1 SetDefaultTariff response received:', message, props);

    if (message.payload.status !== TariffSetStatusEnum.Accepted) {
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

    const request = storedRequest.message[3] as OCPP2_1.SetDefaultTariffRequest;
    const tariffData = request.tariff;

    const newTariff = Tariff.build({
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
    });

    const storedTariff = await this._tariffRepository.upsertTariffByTariffId(tenantId, newTariff);
    this._logger.info(`Tariff ${storedTariff.id} stored for station ${ocppConnectionName}`);
  }

  /**
   * Handle OCPP 2.1 GetTariffs request
   * I09.FR.01: evseId=0 returns tariffs for all EVSEs
   * I09.FR.02: evseId>0 returns tariffs only for that EVSE
   * I09.FR.03: No tariffs returns NoTariff status
   * I09.FR.04: DefaultTariff includes evseIds list
   * I09.FR.05: DriverTariff includes idTokens list
   * I09.FR.06: DriverTariff with active transaction includes evseIds
   * I09.FR.07: Include validFrom when present
   */
  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.GetTariffs)
  protected async _handleGetTariffs(
    message: IMessage<OCPP2_1.GetTariffsRequest>,
    props?: HandlerProperties,
  ): Promise<OCPP2_1.GetTariffsResponse> {
    this._logger.debug('OCPP 2.1 GetTariffs request received:', message, props);

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const requestedEvseId = message.payload.evseId;

    try {
      // Get charging station
      const station = await this._locationRepository.readChargingStationByStationId(
        tenantId,
        ocppConnectionName,
      );

      if (!station) {
        this._logger.error(`Charging station not found: ${ocppConnectionName}`);
        return {
          status: OCPP2_1.TariffGetStatusEnumType.Rejected,
          statusInfo: {
            reasonCode: 'StationNotFound',
            additionalInfo: `Charging station ${ocppConnectionName} not found`,
          },
        };
      }

      // Map to store tariff assignments by tariffId
      // Using a helper type to track Sets before converting to arrays
      type TariffAssignmentBuilder = Omit<OCPP2_1.TariffAssignmentType, 'evseIds' | 'idTokens'> & {
        evseIds: Set<number>;
        idTokens: Set<string>;
      };
      const tariffAssignmentsMap = new Map<string, TariffAssignmentBuilder>();

      // Query default tariffs from Connectors
      // I09.FR.01 & I09.FR.02: Filter by evseId if requested
      const connectors = await sequelize.Connector.findAll({
        where: {
          tenantId,
          ocppConnectionName,
          tariffId: { [Op.ne]: null },
        },
        include: [
          {
            model: sequelize.Evse,
            as: 'evse',
            required: true,
            ...(requestedEvseId > 0 && {
              where: { evseTypeId: requestedEvseId },
            }),
          },
          {
            model: Tariff,
            as: 'tariff',
            required: true,
          },
        ],
      });

      // I09.FR.04: DefaultTariff includes evseIds list
      for (const connector of connectors) {
        const tariff = connector.tariff;
        if (tariff && tariff.tariffId) {
          const evseTypeId = connector.evse?.evseTypeId;
          if (evseTypeId !== undefined && evseTypeId !== null) {
            if (!tariffAssignmentsMap.has(tariff.tariffId)) {
              tariffAssignmentsMap.set(tariff.tariffId, {
                tariffId: tariff.tariffId,
                tariffKind: OCPP2_1.TariffKindEnumType.DefaultTariff,
                validFrom: tariff.validFrom,
                evseIds: new Set(),
                idTokens: new Set(),
              });
            }
            tariffAssignmentsMap.get(tariff.tariffId)!.evseIds.add(evseTypeId);
          }
        }
      }

      // Query driver-specific tariffs from Authorizations
      const authorizations = await Authorization.findAll({
        where: {
          tenantId,
          tariffId: { [Op.ne]: null },
        },
        include: [
          {
            model: Tariff,
            as: 'tariff',
            required: true,
          },
        ],
      });

      // I09.FR.05: DriverTariff includes idTokens list
      for (const authorization of authorizations) {
        const tariff = authorization.tariff;
        if (tariff && tariff.tariffId) {
          if (!tariffAssignmentsMap.has(tariff.tariffId)) {
            tariffAssignmentsMap.set(tariff.tariffId, {
              tariffId: tariff.tariffId,
              tariffKind: OCPP2_1.TariffKindEnumType.DriverTariff,
              validFrom: tariff.validFrom,
              evseIds: new Set(),
              idTokens: new Set(),
            });
          }
          const assignment = tariffAssignmentsMap.get(tariff.tariffId)!;
          assignment.idTokens.add(authorization.idToken);
        }
      }

      // I09.FR.06: DriverTariff with active transaction includes evseIds
      // Query active transactions to associate driver tariffs with EVSEs
      const activeTransactions = await Transaction.findAll({
        where: {
          tenantId,
          ocppConnectionName,
          isActive: true,
          authorizationId: { [Op.ne]: null },
        },
        include: [
          {
            model: Authorization,
            as: 'authorization',
            required: true,
            where: {
              tariffId: { [Op.ne]: null },
            },
            include: [
              {
                model: Tariff,
                as: 'tariff',
                required: true,
              },
            ],
          },
          {
            model: sequelize.Evse,
            as: 'evse',
            required: true,
            ...(requestedEvseId > 0 && {
              where: { evseTypeId: requestedEvseId },
            }),
          },
        ],
      });

      for (const transaction of activeTransactions) {
        // TypeScript doesn't infer nested include types, so we need to access safely
        const authorization = transaction.authorization as typeof transaction.authorization & {
          tariff?: typeof Tariff.prototype;
        };
        const tariff = authorization?.tariff;
        const evseTypeId = transaction.evse?.evseTypeId;
        if (tariff && tariff.tariffId && evseTypeId !== undefined && evseTypeId !== null) {
          const assignment = tariffAssignmentsMap.get(tariff.tariffId);
          if (assignment) {
            assignment.evseIds.add(evseTypeId);
          }
        }
      }

      // Convert map to array
      const tariffAssignments: OCPP2_1.TariffAssignmentType[] = Array.from(
        tariffAssignmentsMap.values(),
      ).map((assignment) => {
        const result: OCPP2_1.TariffAssignmentType = {
          tariffId: assignment.tariffId,
          tariffKind: assignment.tariffKind,
        };

        // I09.FR.07: Include validFrom when present
        if (assignment.validFrom) {
          result.validFrom = assignment.validFrom;
        }

        // I09.FR.04: DefaultTariff includes evseIds
        // I09.FR.06: DriverTariff with active transaction includes evseIds
        if (assignment.evseIds.size > 0) {
          result.evseIds = Array.from(assignment.evseIds).sort() as [number, ...number[]];
        }

        // I09.FR.05: DriverTariff includes idTokens
        if (assignment.idTokens.size > 0) {
          result.idTokens = Array.from(assignment.idTokens).sort() as [string, ...string[]];
        }

        return result;
      });

      // I09.FR.03: No tariffs returns NoTariff status
      if (tariffAssignments.length === 0) {
        this._logger.info(`No tariffs found for station ${ocppConnectionName}`);
        return {
          status: OCPP2_1.TariffGetStatusEnumType.NoTariff,
        };
      }

      this._logger.info(
        `Returning ${tariffAssignments.length} tariff assignments for station ${ocppConnectionName}`,
      );

      return {
        status: OCPP2_1.TariffGetStatusEnumType.Accepted,
        tariffAssignments: tariffAssignments as [
          OCPP2_1.TariffAssignmentType,
          ...OCPP2_1.TariffAssignmentType[],
        ],
      };
    } catch (error) {
      this._logger.error('Error handling GetTariffs request:', error);
      return {
        status: OCPP2_1.TariffGetStatusEnumType.Rejected,
        statusInfo: {
          reasonCode: 'InternalError',
          additionalInfo: error instanceof Error ? error.message : 'Unknown error',
        },
      };
    }
  }

  protected async deactivateOtherActiveTransactionsAtEvse201(
    tenantId: number,
    transactionId: string,
    ocppConnectionName: string,
    request: OCPP2_request_types.TransactionEventRequest,
  ) {
    const eventType = request.eventType;
    const evse = request.evse;
    const evseIsDefined = evse !== null && evse !== undefined;
    if (evseIsDefined) {
      if (
        eventType === TransactionEventEnum.Started ||
        eventType === TransactionEventEnum.Updated
      ) {
        await this._transactionService.deactivateOtherActiveTransactionsAtEvse(
          tenantId,
          transactionId,
          ocppConnectionName,
          evse,
        );
      }
    }
  }

  protected async deactivateOtherActiveTransactionsAtEvse16(
    tenantId: number,
    transactionId: string,
    ocppConnectionName: string,
    request: OCPP1_6.StartTransactionRequest,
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

  /**
   * Helper method to sync transactionLimit between DB and station for OCPP 2.1.
   * Adds transactionLimit to response if DB limit differs from station's reported limit.
   */
  private syncTransactionLimitToResponse(
    response: OCPP2_1.TransactionEventResponse,
    transaction: Transaction,
    stationTransactionLimit: OCPP2_1.TransactionLimitType | null | undefined,
    ocppConnectionName: string,
    transactionId: string,
  ): void {
    const dbTransactionLimit = transaction.transactionLimit;
    if (!dbTransactionLimit) {
      return;
    }

    // Check if station's limit matches DB limit
    const limitsMatch =
      stationTransactionLimit &&
      stationTransactionLimit.maxCost === dbTransactionLimit.maxCost &&
      stationTransactionLimit.maxEnergy === dbTransactionLimit.maxEnergy &&
      stationTransactionLimit.maxTime === dbTransactionLimit.maxTime &&
      stationTransactionLimit.maxSoC === dbTransactionLimit.maxSoC;

    if (limitsMatch) {
      return; // No need to include in response
    }

    // Build response transactionLimit with only defined fields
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
      `Including transactionLimit in response for station ${ocppConnectionName}, ` +
      `transaction ${transactionId}: ${JSON.stringify(response.transactionLimit)}`,
    );
  }

  /**
   * Helper method to persist transactionLimit from response to DB for OCPP 2.1.
   * This ensures subsequent requests can sync the limit via E16 logic.
   */
  private async persistTransactionLimitToDb(
    tenantId: number,
    response: OCPP2_1.TransactionEventResponse,
    transactionId: string,
    ocppConnectionName: string,
  ): Promise<void> {
    if (!response.transactionLimit) {
      return;
    }

    try {
      await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
        tenantId,
        { transactionLimit: response.transactionLimit } as Partial<Transaction>,
        transactionId,
        ocppConnectionName,
      );
      this._logger.debug(
        `Persisted transactionLimit to DB for station ${ocppConnectionName}, ` +
        `transaction ${transactionId}: ${JSON.stringify(response.transactionLimit)}`,
      );
    } catch (error) {
      this._logger.error(
        `Failed to persist transactionLimit for transaction ${transactionId}`,
        error,
      );
    }
  }

  private async _emitLiveSessionStart(
    ocppConnectionName: string,
    transactionId: string,
    startTime: Date | string,
    connectorId?: number | null,
    txDbId?: number | null,
  ): Promise<void> {
    try {
      const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
      const { User } = await import('../../../../dal/layers/sequelize/model/User.js');
      const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
      const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
      const { Op } = await import('sequelize');

      // STRICT MULTI-CONNECTOR ISOLATION:
      // Match by exact transactionId, then by charger + gun (connectorId).
      let booking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        transactionId,
        1,
        connectorId
      );

      // If no active session found, check for an existing scheduled 'confirmed' / 'upcoming'
      // booking on this station and connector within the time window (-30 min to +60 min).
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
          order: [['startTime', 'ASC']],
        });
        if (preBooking) {
          this._logger.info(
            `[Live Session] Bound incoming StartTransaction to scheduled confirmed booking ${preBooking.id} (user: ${preBooking.userId})`
          );
          booking = preBooking;
        }
      }

      let sessionId = transactionId;
      let userName = 'Direct Charger User';
      let location = 'Unknown Location';
      let energy = 0;
      let power = 0;

      if (!booking) {
        // Bug #3 fix: If a booking was recently cancelled/failed for this specific gun (within 3 min of 120s timeout),
        // this is likely a late StartTransaction after timeout — skip ghost creation and stop charger
        const cancelledWhere: any = {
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
          order: [['updatedAt', 'DESC']],
        });
        if (recentCancelled) {
          this._logger.warn(
            `[Live Session] Late StartTransaction after timeout for cancelled booking ${recentCancelled.id} on station ${ocppConnectionName}. Sending RemoteStopTransaction immediately to prevent unmetered/free charge.`
          );
          try {
            const numericTxId = parseInt(transactionId.toString(), 10);
            if (!isNaN(numericTxId) && numericTxId > 0) {
              await this.sendCall(
                ocppConnectionName,
                1,
                OCPPVersion.OCPP1_6,
                OCPP_CallAction.RemoteStopTransaction,
                { transactionId: numericTxId } as any
              );
              this._logger.info(`[Live Session] Dispatched RemoteStopTransaction for late tx ${numericTxId}`);
            }
          } catch (stopErr) {
            this._logger.error(`[Live Session] Failed to send RemoteStopTransaction for late tx ${transactionId}:`, stopErr);
          }
          return;
        }

        // Direct / RFID Charger Start — Auto-create a Booking record so App & Dashboard track live session
        this._logger.info(
          `[Live Session] No active booking found for station ${ocppConnectionName}. Auto-creating ad-hoc booking for direct/RFID start.`,
        );

        // Look up the physical Charger record by ocppId, id, or name
        const { Charger } = await import('../../../../dal/layers/sequelize/model/Charger.js');
        const charger: any = await Charger.findOne({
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

        const station: any = charger?.stationId
          ? await Station.findByPk(charger.stationId)
          : await Station.findByPk(ocppConnectionName);

        const ratePerKwh = station?.pricePerUnit ? Number(station.pricePerUnit)
          : charger?.pricePerUnit ? Number(charger.pricePerUnit)
          : station?.ratePerKwh ? Number(station.ratePerKwh)
          : 15;

        const resolvedPower = charger?.power || station?.maxPower || 7.4;
        const crypto = (await import('crypto')).default;

        booking = await Booking.create({
          id: crypto.randomUUID(),
          tenantId: 1,
          stationId: resolvedStationId,
          chargerId: resolvedChargerId,
          connectorId: connectorId != null ? String(connectorId) : '1',
          transactionId: transactionId,
          linkedTxDbId: txDbId ?? null,  // Bind to internal Transaction PK immediately
          status: 'active',
          isLive: true,
          energy: 0,
          power: resolvedPower,
          chargePercent: 0,
          ratePerKwh: ratePerKwh,
          totalAmount: 0,
          startTime: startTime || new Date(),
          userId: 'RFID_USER',
          customerName: 'RFID Driver',
          paymentMethod: 'RFID Card',
          paidFrom: 'RFID',
          notes: 'Direct Charger Session',
        });
        if (txDbId) {
          this._logger.info(`[Live Session] Ad-hoc booking ${booking.id} bound to txDbId=${txDbId} (station=${resolvedStationId}, charger=${resolvedChargerId}, connector=${connectorId ?? '1'})`);
        }

      } else {
        // ALWAYS update status to 'active' once StartTransaction is received
        // so the 60s timeout guard doesn't cancel it.
        const updatePayload: any = { status: 'active', isLive: true };
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const cleanedTx = transactionId.toString().replace(/[^0-9]/g, '');
        const paddedTx = cleanedTx ? cleanedTx.padStart(5, '0') : '00001';
        updatePayload.transactionId = `TXN-${dateStr}-${paddedTx}`;
        // Bind to internal Transaction PK if not already set
        if (txDbId && !booking.linkedTxDbId) {
          updatePayload.linkedTxDbId = txDbId;
          this._logger.info(`[Live Session] Existing booking ${booking.id} bound to txDbId=${txDbId}`);
        }
        await booking.update(updatePayload);
      }

      if (booking) {
        sessionId = booking.id;
        power = booking.power || 0;
        const user = booking.userId ? await User.findByPk(booking.userId) : null;
        if (user) {
          userName = user.name || userName;
        }
      }

      const station: any = await Station.findByPk(booking?.stationId || ocppConnectionName);
      if (station) {
        location = `${station.name}, ${station.city || ''}`.trim();
        if (!power) {
          power = station.maxPower || 0;
        }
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
      this._logger.info(`[Live Session] Emitted session_start for sessionId: ${sessionId}`);
    } catch (err) {
      this._logger.error('Failed to emit live session start:', err);
    }
  }

  private async _finalizeBooking(
    tenantId: number,
    ocppConnectionName: string,
    transactionId: string,
    energyDelivered: number,
    connectorId?: number | null,
    txDbId?: number | null
  ): Promise<void> {
    try {
      const { Booking } = await import('../../../../dal/layers/sequelize/model/Booking.js');
      const { User } = await import('../../../../dal/layers/sequelize/model/User.js');
      const { WalletTransaction } = await import('../../../../dal/layers/sequelize/model/WalletTransaction.js');
      const { Refund } = await import('../../../../dal/layers/sequelize/model/Refund.js');
      const { EvNotification } = await import('../../../../dal/layers/sequelize/model/EvNotification.js');
      const { sendPushNotification } = await import('../../../../util/firebase/sendPushNotification.js');
      const crypto = (await import('crypto')).default;
      const { Op } = await import('sequelize');
      const { Station } = await import('../../../../dal/layers/sequelize/model/Station.js');
      const { Tenant } = await import('../../../../dal/layers/sequelize/model/Tenant.js');
      const { Charger } = await import('../../../../dal/layers/sequelize/model/Charger.js');

      let booking = await this._findActiveBookingForStationOrTx(
        ocppConnectionName,
        transactionId,
        tenantId,
        connectorId,
        txDbId,
        true // allowCompleted: true for late StopTransaction offline reconciliation
      );

      if (!booking) {
        // Fallback: look up recently completed/finalized booking by transactionId so session_end emits proper booking UUID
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
                    { stationId: ocppConnectionName }
                  ]
                },
                {
                  [Op.or]: [
                    { id: txStr },
                    { transactionId: txStr },
                    ...(paddedTx ? [{ transactionId: { [Op.like]: `%-${paddedTx}` } }] : []),
                    ...(cleanedTx ? [{ transactionId: { [Op.like]: `%-${cleanedTx}` } }] : [])
                  ]
                }
              ]
            },
            order: [['createdAt', 'DESC']]
          });
        }
      }

      if (!booking) {
        this._logger.info(`[Finalize Booking] No active booking found for station ${ocppConnectionName}`);
        try {
          const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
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

      if (booking?.id) {
        clearPredictiveAutoStopTimer(booking.id);
      }

      const b = booking.toJSON() as any;

      const energyParam = (energyDelivered != null && Number(energyDelivered) > 0) ? Number(energyDelivered) : 0;
      const currentBookingEnergy = Number(b.energy || 0);

      // Check previously billed energy: if booking was completed (e.g. offline timeout or provisional stop),
      // b.energyCharge was computed for the older/stale energy reading (energyCharge = billedEnergy * rate).
      const rateForBilledCheck = Number(b.ratePerKwh || 20);
      const previouslyBilledEnergy = (rateForBilledCheck > 0 && b.energyCharge != null)
        ? Math.round((Number(b.energyCharge) / rateForBilledCheck) * 1000) / 1000
        : currentBookingEnergy;

      // isHardwareUpdate is true if incoming energy is higher than recorded booking energy,
      // OR if incoming energy is higher than what was actually billed (e.g. MeterValues updated b.energy
      // upon reconnect before StopTransaction arrived without settling financials).
      const isHardwareUpdate = energyParam > currentBookingEnergy || energyParam > previouslyBilledEnergy;

      // ─── IDEMPOTENCY GUARD ────────────────────────────────────────────────
      // finalMeterReceived=true means the confirmed hardware reading was already
      // applied and wallet operations completed for this booking. Any second
      // StopTransaction, reconnect replay, or duplicate message MUST be blocked
      // here before touching the wallet — UNLESS the incoming reading is a higher
      // physical hardware meter reading (isHardwareUpdate) that delivered extra energy.
      if (b.finalMeterReceived && !isHardwareUpdate) {
        this._logger.error(
          `[Finalize Booking] BLOCKED: booking ${booking.id} already has finalMeterReceived=true. ` +
          `Incoming txId=${transactionId}, txDbId=${txDbId ?? 'n/a'}, energy=${energyDelivered} kWh (current: ${currentBookingEnergy} kWh). ` +
          `This is a duplicate/replay — wallet NOT touched.`
        );
        // Still emit session-end so the app UI closes the live session panel.
        try {
          const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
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

      const [affectedRows] = await Booking.update(
        { status: finalStatus, endTime: new Date() },
        { where: { id: booking.id, status: { [Op.in]: ['active', 'stopping', 'starting'] } } }
      );

      // If affectedRows === 0, booking was already finalized or status changed.
      // Only consider snapshot missing if the actual row in the DB lacks commission amounts.
      let isMissingSnapshot = false;
      if (affectedRows === 0 && !isHardwareUpdate) {
        const currentDb = await Booking.findByPk(booking.id, {
          attributes: ['id', 'status', 'finalMeterReceived', 'adminCommissionAmount', 'ownerCommissionAmount']
        }).catch(() => null);
        if (currentDb && !currentDb.finalMeterReceived && (currentDb.adminCommissionAmount == null || currentDb.ownerCommissionAmount == null)) {
          isMissingSnapshot = true;
        }
      }

      if (affectedRows === 0 && !isHardwareUpdate && !isMissingSnapshot) {
        this._logger.warn(`[Finalize Booking] Booking ${booking.id} was already finalized by a concurrent request. Skipping redundant processing.`);
        if (booking?.id) {
          try {
            const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
            liveSessionEmitter.emitSessionEnd({
              sessionId: booking.id,
              endTime: new Date(),
              finalEnergy: energy,
              status: finalStatus,
            });
          } catch (err) {}
        }
        return;
      }

      if (isHardwareUpdate && (affectedRows === 0 || b.finalMeterReceived)) {
        this._logger.info(`[Finalize Booking] Updating already-completed booking ${booking.id} with final hardware meter reading: ${energy} kWh (previous: ${currentBookingEnergy} kWh)`);
      }
      // ------------------------------------------------------------------

      // Calculate duration in minutes if possible
      let durationMinutes = b.durationMinutes;
      if (b.startTime) {
        const start = new Date(b.startTime);
        const end = new Date();
        const rawDiffMins = Math.round((end.getTime() - start.getTime()) / (1000 * 60));
        // If energy was delivered (> 0), duration should be at least 1 minute (not 0 min)
        durationMinutes = (energy > 0) ? Math.max(1, rawDiffMins) : rawDiffMins;
      }

      const reservedTotal = Math.round(Number(b.amountReserved || b.amount || 0) * 100) / 100;
      const gstPercent = Number(b.gstPercent ?? 18);
      const sessionCharge = Number(b.sessionCharge || 0);
      const convenienceFee = Number(b.convenienceFee || 0);
      const rate = Number(b.ratePerKwh || 20);

      const initialTotalBase = reservedTotal / (1 + (gstPercent / 100));

      let consumedBase = 0;
      let actual = 0;

      if (energy > 0) {
        consumedBase = Math.round(((energy * rate) + sessionCharge + convenienceFee + Number.EPSILON) * 100) / 100;
        actual = Math.round(((consumedBase * (1 + (gstPercent / 100))) + Number.EPSILON) * 100) / 100;

        if (reservedTotal > 0 && actual > reservedTotal) {
          const overshoot = Math.round(((actual - reservedTotal) + Number.EPSILON) * 100) / 100;
          if (overshoot <= 5.0) {
            actual = reservedTotal;
            consumedBase = Math.min(consumedBase, initialTotalBase);
          }
        } else {
          actual = Math.max(0, Math.min(Math.round((actual + Number.EPSILON) * 100) / 100, reservedTotal));
          consumedBase = Math.min(consumedBase, initialTotalBase);
        }
      }

      const retainedGST = energy > 0 ? Math.round(((consumedBase * (gstPercent / 100)) + Number.EPSILON) * 100) / 100 : 0;
      const refund = Math.round(((reservedTotal - actual) + Number.EPSILON) * 100) / 100;

      // ── Commission Snapshot Resolution (Freeze Point-in-Time) ──
      let creditedAdminId = (booking as any).adminId || null;
      let creditedOwnerId = (booking as any).ownerId || null;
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
      let activeSuperAdminPerKwhRate = 0.00;
      let activeAdminCommissionType = 'PERCENTAGE';
      let activeAdminPerKwhRate = 0.00;
      let stationOverrideObj: any = null;

      // ─── 1. ISOLATED TENANT LOOKUP (EXPLICIT ATTRIBUTES) ────────────────────
      let tenantFailed = false;
      try {
        const tenant = await Tenant.findOne({
          attributes: [
            'id', 'superAdminCommissionRate', 'commissionRate', 'adminCommissionRate',
            'gatewayCommissionRate', 'commissionGstRate', 'ownerShareRate',
            'superAdminCommissionType', 'superAdminPerKwhRate', 'adminCommissionType', 'adminPerKwhRate',
            'sessionFee', 'sessionFeeType', 'convenienceFee', 'convenienceFeeType'
          ]
        }).catch((err) => {
          this._logger.warn('[Finalize Booking] Tenant.findOne error:', err?.message || err);
          return null;
        });
        if (tenant) {
          if ((tenant as any).superAdminCommissionRate != null && !isNaN(Number((tenant as any).superAdminCommissionRate))) {
            activeSuperAdminRate = Number((tenant as any).superAdminCommissionRate);
          } else if ((tenant as any).commissionRate != null && !isNaN(Number((tenant as any).commissionRate))) {
            activeSuperAdminRate = Number((tenant as any).commissionRate);
          }
          if ((tenant as any).adminCommissionRate != null && !isNaN(Number((tenant as any).adminCommissionRate))) {
            activeAdminRate = Number((tenant as any).adminCommissionRate);
          }
          if ((tenant as any).superAdminCommissionType) {
            activeSuperAdminCommissionType = (tenant as any).superAdminCommissionType;
          }
          if ((tenant as any).superAdminPerKwhRate != null && !isNaN(Number((tenant as any).superAdminPerKwhRate))) {
            activeSuperAdminPerKwhRate = Number((tenant as any).superAdminPerKwhRate);
          }
          if ((tenant as any).adminCommissionType) {
            activeAdminCommissionType = (tenant as any).adminCommissionType;
          }
          if ((tenant as any).adminPerKwhRate != null && !isNaN(Number((tenant as any).adminPerKwhRate))) {
            activeAdminPerKwhRate = Number((tenant as any).adminPerKwhRate);
          }
          if ((tenant as any).gatewayCommissionRate != null && !isNaN(Number((tenant as any).gatewayCommissionRate))) {
            activeGatewayRate = Number((tenant as any).gatewayCommissionRate);
          }
          if ((tenant as any).commissionGstRate != null && !isNaN(Number((tenant as any).commissionGstRate))) {
            activeGstRate = Number((tenant as any).commissionGstRate);
          }
          if ((tenant as any).ownerShareRate != null && !isNaN(Number((tenant as any).ownerShareRate))) {
            activeOwnerRate = Number((tenant as any).ownerShareRate);
          }
          if ((tenant as any).sessionFee != null && !isNaN(Number((tenant as any).sessionFee))) {
            activeSessionFee = Number((tenant as any).sessionFee);
          }
          if ((tenant as any).sessionFeeType) {
            activeSessionFeeType = (tenant as any).sessionFeeType;
          }
          if ((tenant as any).convenienceFee != null && !isNaN(Number((tenant as any).convenienceFee))) {
            activeConvenienceFee = Number((tenant as any).convenienceFee);
          }
          if ((tenant as any).convenienceFeeType) {
            activeConvenienceFeeType = (tenant as any).convenienceFeeType;
          }
        } else {
          tenantFailed = true;
        }
      } catch (tenantErr) {
        tenantFailed = true;
        this._logger.warn('[Finalize Booking] Tenant resolution failed:', tenantErr);
      }

      // ─── 2. ISOLATED STATION LOOKUP ──────────────────────────────────────────
      let stationLookupFailed = false;
      let reviewReason = '';
      if (booking.stationId || (booking as any).chargerId || ocppConnectionName) {
        let st: any = null;
        try {
          if (booking.stationId) {
            st = await Station.findByPk(booking.stationId).catch(() => null);
          }
          if (!st) {
            const chgId = (booking as any).chargerId || ocppConnectionName;
            if (chgId) {
              const charger: any = await Charger.findOne({
                where: {
                  [Op.or]: [
                    { id: String(chgId) },
                    { ocppId: String(chgId) },
                    { name: String(chgId) },
                  ]
                }
              } as any).catch(() => null);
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
        } else {
          if (booking.stationId) {
            stationLookupFailed = true;
            reviewReason = `Station lookup failed for stationId: ${booking.stationId}`;
          }
        }
      }

      // ─── 3. EVALUATE NEEDS_REVIEW ──────────────────────────────────────────
      let isNeedsReview = false;
      if (stationLookupFailed) {
        isNeedsReview = true;
      }
      const hasStationCustomRates = Boolean((stationOverrideObj as any)?.isCustom || (stationOverrideObj as any)?.hasCustomCommission);
      if (tenantFailed && !hasStationCustomRates) {
        isNeedsReview = true;
        reviewReason = reviewReason || 'Tenant defaults failed and station has no custom rates';
      }
      if (energy === 0) {
        isNeedsReview = true;
        reviewReason = reviewReason || 'Zero meter reading during session finalization';
      }

      const hasAssignedAdmin = Boolean(creditedAdminId && String(creditedAdminId).trim() !== '' && String(creditedAdminId).trim() !== 'null');

      // Always compute full session financials from calculated rates (preserving real amounts)
      const snapFin = calculateSessionFinancials(
        {
          ...(booking.get ? booking.get({ plain: true }) : booking),
          adminId: creditedAdminId,
          ownerId: creditedOwnerId,
          energy,
          actualAmount: actual,
          durationMinutes,
          sessionCharge: (booking as any).sessionCharge ?? activeSessionFee,
          convenienceFee: (booking as any).convenienceFee ?? activeConvenienceFee,
          totalFee: ((booking as any).sessionCharge ?? activeSessionFee) + ((booking as any).convenienceFee ?? activeConvenienceFee),
          ratePerKwh: rate
        },
        {
          hasAssignedAdmin,
          adminId: creditedAdminId,
          superAdminRate: activeSuperAdminRate,
          superAdminCommissionType: activeSuperAdminCommissionType,
          superAdminPerKwhRate: activeSuperAdminPerKwhRate,
          adminShareRate: hasAssignedAdmin ? activeAdminRate : 0.00,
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
          forceRecalculate: true
        }
      );

      let snapshotPayload: any = snapFin;
      if (typeof snapFin.financialSnapshot === 'string') {
        try {
          snapshotPayload = JSON.parse(snapFin.financialSnapshot);
        } catch (_) {
          snapshotPayload = { ...snapFin };
        }
      }
      snapshotPayload.financialStatus = isNeedsReview ? 'NEEDS_REVIEW' : 'SETTLED';
      if (isNeedsReview) {
        this._logger.error(`[CRITICAL][FINANCIAL] Booking ${booking.id} routed to NEEDS_REVIEW: ${reviewReason}`);
        snapshotPayload.reviewReason = reviewReason;
      }
      const finalSnapshotStr = JSON.stringify(snapshotPayload);

      const sequelize = (Booking as any).sequelize;
      if (sequelize) {
        await sequelize.transaction(async (t: any) => {
          const lockedBooking = await Booking.findByPk(booking.id, { transaction: t, lock: t.LOCK.UPDATE });
          if (!lockedBooking) return;

          await lockedBooking.update({
            status: finalStatus,
            endTime: new Date(),
            isLive: false,
            isPaused: false,
            energy,
            durationMinutes,
            actualAmount: actual,
            refundedAmount: Math.max(0, refund),
            gstAmount: Math.round(retainedGST * 100) / 100,
            energyCharge: Math.round((energy * rate) * 100) / 100,
            paymentStatus: refund > 0 ? 'refunded' : 'completed',
            financialStatus: isNeedsReview ? 'NEEDS_REVIEW' : 'SETTLED',
            finalMeterReceived: true,  // Idempotency guard: wallet ops complete, block any replay
            adminId: creditedAdminId,
            ownerId: creditedOwnerId,
            adminCommissionAmount: snapFin.adminCommission,
            ownerCommissionAmount: snapFin.ownerCommission,
            superAdminCommissionAmount: snapFin.superAdminCommission,
            landOwnerCommissionAmount: snapFin.landOwnerCommission,
            gatewayFeeAmount: snapFin.gatewayFee,
            financialSnapshot: finalSnapshotStr,
            adminCommissionRate: hasAssignedAdmin ? activeAdminRate : 0.00,
            ownerCommissionRate: activeOwnerRate,
            superAdminCommissionRate: activeSuperAdminRate,
            gatewayRate: activeGatewayRate,
            commissionGstRate: activeGstRate,
          }, { transaction: t });

          // Land Owner WalletTransaction & balance update — per-session ledger entry (with LOCK.UPDATE & Delta credit)
          if (!isNeedsReview) {
            try {
              const landOwnerComm: number = Number(snapFin.landOwnerCommission) || 0;
              const creditedLandOwnerId = (stationOverrideObj as any)?.landOwnerId ?? (booking as any).landOwnerId ?? null;
              if (landOwnerComm > 0 && creditedLandOwnerId) {
                const existingLoTxs = await WalletTransaction.findAll({
                  where: {
                    userId: creditedLandOwnerId,
                    reference: booking.id,
                    category: { [Op.in]: ['RENT_CREDIT', 'RENT_ADJUSTMENT'] }
                  },
                  transaction: t,
                  lock: t.LOCK.UPDATE
                });

                const totalPriorCredits = existingLoTxs.reduce(
                  (sum: number, tx: any) => sum + (Number(tx.amount) || 0),
                  0
                );
                const roundedPrior = Math.round(totalPriorCredits * 100) / 100;
                const targetComm = Math.round(landOwnerComm * 100) / 100;
                const delta = Math.round((targetComm - roundedPrior) * 100) / 100;

                if (delta < 0) {
                  // Negative delta: DO NOT auto-debit land owner! Mark booking as NEEDS_REVIEW
                  this._logger.error(
                    `[Finalize Booking] CRITICAL: Negative Land Owner delta for booking ${booking.id}: ` +
                    `target=₹${targetComm}, alreadyCredited=₹${roundedPrior}, delta=₹${delta}. ` +
                    `Routing booking to NEEDS_REVIEW without debiting Land Owner.`
                  );
                  await lockedBooking.update({
                    financialStatus: 'NEEDS_REVIEW'
                  }, { transaction: t });
                } else if (delta === 0) {
                  this._logger.info(
                    `[Finalize Booking] Land Owner ${creditedLandOwnerId} already credited full commission (₹${roundedPrior}) for booking ${booking.id}. Skipping duplicate.`
                  );
                } else {
                  // delta > 0: credit difference to Land Owner
                  const isInitialCredit = existingLoTxs.length === 0;
                  const txCategory = isInitialCredit ? 'RENT_CREDIT' : 'RENT_ADJUSTMENT';
                  const txTitle = isInitialCredit ? 'Land Lease Rent — Charging Session' : 'Land Lease Rent — Meter Adjustment';
                  const txDesc = isInitialCredit
                    ? `Land rent for session ${(booking as any).bookingCode || booking.id} ` +
                      `(${energy.toFixed(3)} kWh @ \u20b9${(stationOverrideObj as any)?.landRentAmount ?? 'N/A'}/kWh + GST)`
                    : `Incremental land rent adjustment for session ${(booking as any).bookingCode || booking.id} ` +
                      `(+₹${delta.toFixed(2)} to reach ₹${targetComm.toFixed(2)})`;

                  const loUser = await User.findByPk(creditedLandOwnerId, { transaction: t, lock: t.LOCK.UPDATE });
                  if (loUser) {
                    const currentLoBal = Math.round(Number((loUser as any).walletBalance || 0) * 100) / 100;
                    const newLoBal = Math.round((currentLoBal + delta) * 100) / 100;
                    await loUser.update({ walletBalance: newLoBal }, { transaction: t });
                  }
                  await WalletTransaction.create({
                    id: crypto.randomUUID(),
                    userId: creditedLandOwnerId,
                    type: 'credit',
                    amount: delta,
                    title: txTitle,
                    category: txCategory,
                    status: 'Success',
                    description: txDesc,
                    reference: booking.id,
                  } as any, { transaction: t });
                  this._logger.info(
                    `[Finalize Booking] Land Owner ${creditedLandOwnerId} credited delta ₹${delta} ` +
                    `(category: ${txCategory}, total credited now: ₹${Math.round((roundedPrior + delta) * 100) / 100}) for booking ${booking.id}`
                  );
                }
              }
            } catch (loErr) {
              this._logger.error(`[Finalize Booking] Failed to create Land Owner wallet entry:`, loErr);
            }
          } else {
            this._logger.warn(`[Finalize Booking] Withholding Land Owner wallet credit for booking ${booking.id} due to NEEDS_REVIEW`);
          }

          // User Wallet Refund / Overshoot Recovery / Hardware Update Adjustment (Atomic inside DB transaction)
          if (isHardwareUpdate) {
            const prevRefund = Number(b.refundedAmount || 0);
            const refundDiff = Math.round((prevRefund - refund) * 100) / 100;
            if (refundDiff > 0 && b.userId && b.userId !== 'RFID_USER') {
              const user = await User.findByPk(b.userId, { transaction: t, lock: t.LOCK.UPDATE });
              if (user) {
                const currentWallet = Number((user as any).walletBalance || 0);
                const newWallet = Math.round((currentWallet - refundDiff) * 100) / 100;
                await user.update({ walletBalance: newWallet }, { transaction: t });

                await WalletTransaction.create({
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
                } as any, { transaction: t });
                this._logger.info(`[Finalize Booking] Adjusted wallet by ₹${refundDiff} for final meter reading ${energy} kWh`);
              }
            } else if (prevRefund === 0 && refund > 0 && b.userId && b.userId !== 'RFID_USER') {
              const existingRefund = typeof (Refund as any).findOne === 'function'
                ? await Refund.findOne({
                    where: { bookingId: lockedBooking.id },
                    transaction: t,
                    lock: t?.LOCK?.UPDATE,
                  })
                : null;
              if (existingRefund) {
                this._logger.warn(
                  `[Finalize Booking] Refund already processed for booking ${booking.id} (Refund ID: ${existingRefund.id}, Amount: ₹${existingRefund.amount}). Skipping duplicate refund.`
                );
              } else {
                const user = await User.findByPk(b.userId, { transaction: t, lock: t.LOCK.UPDATE });
                if (user) {
                  const currentWallet = Number((user as any).walletBalance || 0);
                  const newWallet = Math.round((currentWallet + refund) * 100) / 100;
                  await user.update({ walletBalance: newWallet }, { transaction: t });

                  await WalletTransaction.create({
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
                  } as any, { transaction: t });
                }
                await Refund.create({
                  id: crypto.randomUUID(),
                  bookingId: b.id,
                  userId: b.userId,
                  amount: refund,
                  reason: 'Unused charging reservation auto-refunded to wallet',
                  status: 'approved',
                } as any, { transaction: t });
              }
            }
          } else if (refund > 0 && b.userId && b.userId !== 'RFID_USER') {
            const existingRefund = typeof (Refund as any).findOne === 'function'
              ? await Refund.findOne({
                  where: { bookingId: lockedBooking.id },
                  transaction: t,
                  lock: t?.LOCK?.UPDATE,
                })
              : null;
            if (existingRefund) {
              this._logger.warn(
                `[Finalize Booking] Refund already processed for booking ${booking.id} (Refund ID: ${existingRefund.id}, Amount: ₹${existingRefund.amount}). Skipping duplicate refund.`
              );
            } else {
              const user = await User.findByPk(b.userId, { transaction: t, lock: t.LOCK.UPDATE });
              if (user) {
                const currentWallet = Number((user as any).walletBalance || 0);
                const newWallet = Math.round((currentWallet + refund) * 100) / 100;
                await user.update({ walletBalance: newWallet }, { transaction: t });

                await WalletTransaction.create({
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
                } as any, { transaction: t });
              }
              await Refund.create({
                id: crypto.randomUUID(),
                bookingId: b.id,
                userId: b.userId,
                amount: refund,
                reason: 'Unused charging reservation auto-refunded to wallet',
                status: 'approved',
              }, { transaction: t });
            }
          } else if (refund < 0 && b.userId && b.userId !== 'RFID_USER') {
            const extraDue = Math.abs(refund);
            const user = await User.findByPk(b.userId, { transaction: t, lock: t.LOCK.UPDATE });
            if (user) {
              const currentWallet = Number((user as any).walletBalance || 0);
              const newWallet = Math.round((currentWallet - extraDue) * 100) / 100;
              await user.update({ walletBalance: newWallet }, { transaction: t });

              await WalletTransaction.create({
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
              } as any, { transaction: t });
              this._logger.warn(`[MAJOR OVERSHOOT RECOVERY] Deducted ₹${extraDue} from user ${b.userId} wallet. New balance: ₹${newWallet}`);
            }
          }

          // Synchronize Transactions table with exact same actualAmount inside transaction
          try {
            if (txDbId) {
              await Transaction.update({ totalCost: actual, totalKwh: energy }, { where: { id: txDbId }, transaction: t });
            } else if (transactionId) {
              await Transaction.update({ totalCost: actual, totalKwh: energy }, { where: { transactionId: String(transactionId) }, transaction: t });
            } else if (b.transactionId) {
              await Transaction.update({ totalCost: actual, totalKwh: energy }, { where: { transactionId: String(b.transactionId) }, transaction: t });
            }
          } catch (txErr) {
            this._logger.warn(`[Finalize Booking] Could not sync Transaction totalCost: ${txErr}`);
          }
        });
      }

      try {
        const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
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
        const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
        await EvAppDataApi.ensureBookingInvoice(booking.toJSON() as any, true);
      } catch (err) {
        this._logger.error('Failed to send completion invoice email:', err);
      }

      this._logger.info(`[Finalize Booking] Successfully completed/updated booking ${booking.id} with energy ${energy} kWh, actualAmount ₹${actual}, refund ₹${refund}`);
    } catch (error) {
      this._logger.error('[Finalize Booking] Error during finalizing booking:', error);
    }
  }

  private async _evaluatePredictiveAutoStop(
    activeBooking: any,
    currentEnergyKwh: number,
    targetEnergyKwh: number,
    currentPowerKw: number,
    ocppConnectionName: string,
    tenantId: number,
    protocol: OCPPVersion,
    transactionId: string | number
  ): Promise<void> {
    const bookingId = activeBooking.id;

    if (['stopping', 'completed', 'cancelled'].includes(activeBooking.status)) {
      return;
    }

    if (predictiveAutoStopTimers.has(bookingId)) {
      clearTimeout(predictiveAutoStopTimers.get(bookingId));
      predictiveAutoStopTimers.delete(bookingId);
    }

    if (currentEnergyKwh >= targetEnergyKwh || targetEnergyKwh <= 0) {
      return;
    }

    const remEnergyKwh = targetEnergyKwh - currentEnergyKwh;
    if (currentPowerKw <= 0.05) {
      return;
    }

    const remSecs = (remEnergyKwh / currentPowerKw) * 3600;
    this._logger.info(
      `[PREDICTIVE METER] Booking ${bookingId}: targetEnergy=${targetEnergyKwh.toFixed(4)} kWh | currentEnergy=${currentEnergyKwh.toFixed(4)} kWh | remEnergy=${remEnergyKwh.toFixed(4)} kWh @ ${currentPowerKw.toFixed(2)} kW -> remSecs=${remSecs.toFixed(2)}s`
    );

    if (remSecs > 0 && remSecs <= 120) {
      const now = Date.now();
      const lastTrigger = triggerMessageCooldowns.get(bookingId) || 0;
      if (remSecs <= 120 && now - lastTrigger > 120000 && activeBooking.status !== 'stopping') {
        triggerMessageCooldowns.set(bookingId, now);
        this._logger.info(`[PREDICTIVE METER] Sending TriggerMessage(MeterValues) to ${ocppConnectionName} for verification at remSecs=${remSecs.toFixed(2)}s`);
        const connectorId = activeBooking.connectorId ? Number(activeBooking.connectorId) : 1;
        if (protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6')) {
          void this.sendCall(
            ocppConnectionName,
            tenantId,
            OCPPVersion.OCPP1_6,
            OCPP_CallAction.TriggerMessage,
            { requestedMessage: 'MeterValues', connectorId } as any
          ).catch(err => this._logger.debug(`[PREDICTIVE METER] TriggerMessage 1.6 ignored:`, err?.message || err));
        } else {
          void this.sendCall(
            ocppConnectionName,
            tenantId,
            OCPPVersion.OCPP2_0_1,
            OCPP_CallAction.TriggerMessage,
            { requestedMessage: 'MeterValue', evse: { id: connectorId } } as any
          ).catch(err => this._logger.debug(`[PREDICTIVE METER] TriggerMessage 2.0.1 ignored:`, err?.message || err));
        }
      }

      const bufferSecs = 0.2;
      const delayMs = Math.max(50, Math.floor((remSecs - bufferSecs) * 1000));
      this._logger.info(`[PREDICTIVE METER] Scheduling precise auto-stop timer for booking ${bookingId} in ${delayMs}ms (remSecs: ${remSecs.toFixed(2)}s - ${bufferSecs}s buffer)`);

      const timerHandle = setTimeout(async () => {
        predictiveAutoStopTimers.delete(bookingId);
        try {
          const reCheckBooking = await Booking.findByPk(bookingId);
          if (reCheckBooking && ['active', 'starting'].includes((reCheckBooking as any).status)) {
            const [updatedCount] = await Booking.update(
              { status: 'stopping' },
              { where: { id: bookingId, status: ['active', 'starting'] } }
            );
            if (updatedCount > 0) {
              this._logger.info(`[PREDICTIVE METER TRIGGERED] Precise timer fired for booking ${bookingId}. Auto-stopping transaction ${transactionId}!`);

              const connectorId = activeBooking.connectorId ? Number(activeBooking.connectorId) : 1;
              // Predictive 0A cutoff: SetChargingProfile commented out per user request
              /*
              try {
                if (protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6')) {
                  await this.sendCall(
                    ocppConnectionName,
                    tenantId,
                    OCPPVersion.OCPP1_6,
                    OCPP_CallAction.SetChargingProfile,
                    {
                      connectorId,
                      csChargingProfiles: {
                        chargingProfileId: Math.floor(Math.random() * 2147483647),
                        stackLevel: 1,
                        chargingProfilePurpose: 'TxProfile',
                        chargingProfileKind: 'Relative',
                        transactionId: parseInt(transactionId.toString(), 10),
                        chargingSchedule: {
                          chargingRateUnit: 'A',
                          chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }]
                        }
                      }
                    }
                  );
                }
              } catch (profErr) {
                this._logger.warn(`[PREDICTIVE METER 0A] SetChargingProfile limit 0 failed:`, profErr);
              }
              */

              if (protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6')) {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP1_6,
                  OCPP_CallAction.RemoteStopTransaction,
                  { transactionId: parseInt(transactionId.toString(), 10) } as any
                );
              } else {
                await this.sendCall(
                  ocppConnectionName,
                  tenantId,
                  OCPPVersion.OCPP2_0_1,
                  OCPP_CallAction.RequestStopTransaction,
                  { transactionId: transactionId.toString() } as any
                );
              }
            }
          }
        } catch (err) {
          this._logger.error(`[PREDICTIVE METER ERROR] Failed to execute timer auto-stop for booking ${bookingId}:`, err);
        }
      }, delayMs);

      predictiveAutoStopTimers.set(bookingId, timerHandle);
    }
  }
}
