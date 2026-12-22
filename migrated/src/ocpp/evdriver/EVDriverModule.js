import crypto from 'node:crypto';
import { EventGroup, OCPPVersion, OCPP_2_VER_LIST, OCPP_CallAction } from '../../common/config/constants.js';
import { Op, query, withTransaction } from '../../common/db/index.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';
import { sendPushNotification } from '../../common/integrations/firebase.js';
import { liveSessionEmitter, ViesVatProvider } from '../../common/utils/validation.js';
import {
  AbstractModule,
  AuthorizationStatusEnum,
  ChargingStationSequenceTypeEnum,
  ErrorCode,
  IdGenerator,
  IdTokenEnum,
  MessageOrigin,
  OcppError,
} from '../base.js';
import { CertificateAuthorityService } from '../certificates/CertificateAuthorityService.js';
import { OCPP1_6_Mapper, OCPP2_0_1_Mapper, OCPP2_1_Mapper } from '../mappers.js';
import { validateIdToken, validateOcpp21IdToken } from '../validators.js';
import { LocalAuthListService } from './LocalAuthListService.js';
import { RealTimeAuthorizer } from './RealTimeAuthorizer.js';
import { recordAuthRejection } from '../utils/chargerFaultDetector.js';

export class EVDriverModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repos = null,
    certificateAuthorityService = null,
    realTimeAuthorizer = null,
    authorizers = null,
    idGenerator = null,
    vatProvider = null,
    appModels = null,
  ) {
    super(config, cache, handler, sender, EventGroup.EVDriver, logger, ocppValidator);
    const store = repos || new RepositoryStore(this._logger);
    this._requests = config.modules?.evdriver?.requests ?? [];
    this._responses = config.modules?.evdriver?.responses ?? [];

    this._authorizeRepository = store.authorizationRepository;
    this._localAuthListRepository = store.localAuthListRepository;
    this._deviceModelRepository = store.deviceModelRepository;
    this._tariffRepository = store.tariffRepository;
    this._transactionEventRepository = store.transactionEventRepository;
    this._chargingProfileRepository = store.chargingProfileRepository;
    this._reservationRepository = store.reservationRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;
    this._locationRepository = store.locationRepository;
    this._appModels = appModels;

    this._certificateAuthorityService =
      certificateAuthorityService || new CertificateAuthorityService(config, cache, this._logger);
    this._localAuthListService = new LocalAuthListService(
      this._localAuthListRepository,
      this._deviceModelRepository,
    );

    const rtAuth =
      realTimeAuthorizer ||
      new RealTimeAuthorizer(
        this._locationRepository,
        this.config,
        this._logger,
        this._authorizeRepository,
      );
    this._authorizers = [rtAuth, ...(authorizers || [])];
    this._idGenerator = idGenerator || new IdGenerator(store.chargingStationSequenceRepository);
    this._vatProvider = vatProvider || new ViesVatProvider();

    // OCPP 2.x handlers
    this._registerHandler([OCPPVersion.OCPP2_0_1], OCPP_CallAction.Authorize, this._handleAuthorize);
    this._registerHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.Authorize, this._handleOcpp21Authorize);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.ReservationStatusUpdate, this._handleReservationStatusUpdate);
    this._registerHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.VatNumberValidation, this._handleVatNumberValidation);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.RequestStartTransaction, this._handleRequestStartTransaction);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.RequestStopTransaction, this._handleRequestStopTransaction);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.CancelReservation, this._handleCancelReservation);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.ReserveNow, this._handleReserveNow);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.UnlockConnector, this._handleUnlockConnector);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.ClearCache, this._handleClearCache);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.SendLocalList, this._handleSendLocalList);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetLocalListVersion, this._handleGetLocalListVersion);
    this._registerHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.NotifyWebPaymentStarted, this._handleNotifyWebPaymentStarted);

    // OCPP 1.6 handlers
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.RemoteStopTransaction, this._handleOcpp16RemoteStopTransaction);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.Authorize, this._handleOCPP16Authorize);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.RemoteStartTransaction, this._handleRemoteStartTransaction);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.CancelReservation, this._handleOcpp16CancelReservation);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ReserveNow, this._handleOcpp16ReserveNow);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.UnlockConnector, this._handleOcpp16UnlockConnector);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.SendLocalList, this._handleOcpp16SendLocalList);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.GetLocalListVersion, this._handleOcpp16GetLocalListVersion);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ClearCache, this._handleOcpp16ClearCache);
  }

  get authorizeRepository() { return this._authorizeRepository; }
  get localAuthListRepository() { return this._localAuthListRepository; }
  get deviceModelRepository() { return this._deviceModelRepository; }
  get transactionEventRepository() { return this._transactionEventRepository; }
  get chargingProfileRepository() { return this._chargingProfileRepository; }
  get reservationRepository() { return this._reservationRepository; }
  get ocppMessageRepository() { return this._ocppMessageRepository; }
  get localAuthListService() { return this._localAuthListService; }

  _getAppModels() {
    if (!this._appModels) {
      this._appModels = createAppModels(this._logger);
    }
    return this._appModels;
  }

  async _handleAuthorize(message) {
    const request = message.payload;
    const context = message.context;
    let response = { idTokenInfo: { status: AuthorizationStatusEnum.Unknown } };

    const tokenValidation = validateIdToken(request.idToken.type, request.idToken.idToken);
    if (!tokenValidation.isValid) {
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(
          message.context.correlationId,
          ErrorCode.PropertyConstraintViolation,
          tokenValidation.errorMessage || 'Invalid token value for specified type',
        ),
      );
      return;
    }

    if (request.idToken.type === IdTokenEnum.NoAuthorization) {
      await this.sendCallResultWithMessage(message, {
        idTokenInfo: { status: AuthorizationStatusEnum.Accepted },
      });
      return;
    }

    if (request.iso15118CertificateHashData || request.certificate) {
      if (request.iso15118CertificateHashData?.length > 0) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateHashData(
            request.iso15118CertificateHashData,
          );
      }
      if (request.certificate) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateChainPem(request.certificate);
      }
      if (response.certificateStatus !== 'Accepted') {
        response.idTokenInfo = { status: AuthorizationStatusEnum.Invalid };
        recordAuthRejection(this._logger, context.ocppConnectionName, {
          idToken: request.idToken?.idToken,
          status: AuthorizationStatusEnum.Invalid,
          protocol: message.protocol,
        });
        await this.sendCallResultWithMessage(message, response);
        return;
      }
    }

    const authorization = await this._authorizeRepository.readOnlyOneByQuerystring(
      context.tenantId,
      {
        idToken: request.idToken.idToken,
        type: OCPP2_0_1_Mapper.AuthorizationMapper.fromIdTokenEnumType(request.idToken.type),
      },
    );

    if (!authorization) {
      recordAuthRejection(this._logger, context.ocppConnectionName, {
        idToken: request.idToken?.idToken,
        status: response.idTokenInfo?.status || AuthorizationStatusEnum.Unknown,
        protocol: message.protocol,
      });
      await this.sendCallResultWithMessage(message, response);
      return;
    }

    const idTokenInfo = OCPP2_0_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);
    if (idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      if (idTokenInfo.cacheExpiryDateTime && new Date() > new Date(idTokenInfo.cacheExpiryDateTime)) {
        response = {
          idTokenInfo: {
            status: AuthorizationStatusEnum.Invalid,
            groupIdToken: idTokenInfo.groupIdToken,
          },
        };
      } else {
        let evseIds;
        if (authorization.allowedConnectorTypes?.length > 0) {
          evseIds = new Set();
          const connectorTypes = await this._deviceModelRepository.readAllByQuerystring(
            context.tenantId,
            {
              tenantId: context.tenantId,
              ocppConnectionName: context.ocppConnectionName,
              component_name: 'Connector',
              variable_name: 'ConnectorType',
              type: 'Actual',
            },
          );
          for (const ct of connectorTypes) {
            if (authorization.allowedConnectorTypes.includes(ct.value)) {
              evseIds.add(ct.evseId ?? ct.evse?.id);
            }
          }
        }
        if (evseIds && evseIds.size === 0) {
          response = {
            idTokenInfo: {
              status: AuthorizationStatusEnum.NotAllowedTypeEVSE,
              groupIdToken: idTokenInfo.groupIdToken,
            },
          };
        } else {
          if (authorization.disallowedEvseIdPrefixes?.length > 0) {
            evseIds = evseIds || new Set();
            const evseIdAttrs = await this._deviceModelRepository.readAllByQuerystring(
              context.tenantId,
              {
                tenantId: context.tenantId,
                ocppConnectionName: context.ocppConnectionName,
                component_name: 'EVSE',
                variable_name: 'EvseId',
                type: 'Actual',
              },
            );
            for (const attr of evseIdAttrs) {
              const allowed = authorization.disallowedEvseIdPrefixes.some((p) =>
                String(attr.value || '').startsWith(p),
              );
              const eid = attr.evseId ?? attr.evse?.id;
              if (allowed && !authorization.allowedConnectorTypes) evseIds.add(eid);
              else if (!allowed && authorization.allowedConnectorTypes) evseIds.delete(eid);
            }
          }
          if (evseIds && evseIds.size === 0) {
            response = {
              idTokenInfo: {
                status: AuthorizationStatusEnum.NotAtThisLocation,
                groupIdToken: idTokenInfo.groupIdToken,
              },
            };
          } else {
            response.idTokenInfo = idTokenInfo;
            const evseIdArr = [...(evseIds ? evseIds.values() : [])];
            if (evseIdArr.length > 0) {
              response.idTokenInfo.evseId = [evseIdArr.pop(), ...evseIdArr];
            }
          }
        }
      }

      for (const authorizer of this._authorizers) {
        if (response.idTokenInfo.status !== AuthorizationStatusEnum.Accepted) break;
        const result = await authorizer.authorize(authorization, context);
        response.idTokenInfo.status =
          OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(result);
      }
    } else {
      response.idTokenInfo = idTokenInfo;
    }

    if (response.idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
        tenantId: context.tenantId,
        ocppConnectionName: context.ocppConnectionName,
        component_name: 'TariffCostCtrlr',
        variable_name: 'Available',
        variable_instance: 'Tariff',
        type: 'Actual',
      });
      await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
        tenantId: context.tenantId,
        ocppConnectionName: context.ocppConnectionName,
        component_name: 'DisplayMessageCtrlr',
        variable_name: 'Available',
        type: 'Actual',
      });
    } else {
      recordAuthRejection(this._logger, context.ocppConnectionName, {
        idToken: request.idToken?.idToken,
        status: response.idTokenInfo.status,
        protocol: message.protocol,
      });
    }

    await this.sendCallResultWithMessage(message, response);
  }

  async _handleOcpp21Authorize(message) {
    const request = message.payload;
    const context = message.context;
    let response = { idTokenInfo: { status: AuthorizationStatusEnum.Unknown } };

    const tokenValidation = validateOcpp21IdToken(request.idToken.type, request.idToken.idToken);
    if (!tokenValidation.isValid) {
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(
          message.context.correlationId,
          ErrorCode.PropertyConstraintViolation,
          tokenValidation.errorMessage || 'Invalid token value for specified type',
        ),
      );
      return;
    }

    if (request.idToken.type === IdTokenEnum.NoAuthorization) {
      await this.sendCallResultWithMessage(message, {
        idTokenInfo: { status: AuthorizationStatusEnum.Accepted },
      });
      return;
    }

    if (request.iso15118CertificateHashData || request.certificate) {
      if (request.iso15118CertificateHashData?.length > 0) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateHashData(
            request.iso15118CertificateHashData,
          );
      }
      if (request.certificate) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateChainPem(request.certificate);
      }
      if (response.certificateStatus !== 'Accepted') {
        response.idTokenInfo = { status: AuthorizationStatusEnum.Invalid };
        recordAuthRejection(this._logger, context.ocppConnectionName, {
          idToken: request.idToken?.idToken,
          status: AuthorizationStatusEnum.Invalid,
          protocol: message.protocol,
        });
        await this.sendCallResultWithMessage(message, response);
        return;
      }
    }

    const authorization = await this._authorizeRepository.readOnlyOneByQuerystring(
      context.tenantId,
      {
        idToken: request.idToken.idToken,
        type: OCPP2_1_Mapper.AuthorizationMapper.fromIdTokenEnumType(request.idToken.type),
      },
    );

    if (!authorization) {
      recordAuthRejection(this._logger, context.ocppConnectionName, {
        idToken: request.idToken?.idToken,
        status: response.idTokenInfo?.status || AuthorizationStatusEnum.Unknown,
        protocol: message.protocol,
      });
      await this.sendCallResultWithMessage(message, response);
      return;
    }

    const idTokenInfo = OCPP2_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);
    if (idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      if (idTokenInfo.cacheExpiryDateTime && new Date() > new Date(idTokenInfo.cacheExpiryDateTime)) {
        response = {
          idTokenInfo: {
            status: AuthorizationStatusEnum.Invalid,
            groupIdToken: idTokenInfo.groupIdToken,
          },
        };
      } else {
        let evseIds;
        if (authorization.allowedConnectorTypes && authorization.allowedConnectorTypes.length > 0) {
          evseIds = new Set();
          const connectorTypes = await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
            tenantId: context.tenantId,
            ocppConnectionName: context.ocppConnectionName,
            component_name: 'Connector',
            variable_name: 'ConnectorType',
            type: 'Actual',
          });
          for (const ct of connectorTypes) {
            if (authorization.allowedConnectorTypes.indexOf(String(ct.value)) >= 0 && ct.component?.evse?.id != null) {
              evseIds.add(ct.component.evse.id);
            }
          }
        }
        if (evseIds && evseIds.size === 0) {
          response = {
            idTokenInfo: {
              status: AuthorizationStatusEnum.NotAllowedTypeEVSE,
              groupIdToken: idTokenInfo.groupIdToken,
            },
          };
        } else {
          if (authorization.disallowedEvseIdPrefixes && authorization.disallowedEvseIdPrefixes.length > 0) {
            evseIds = evseIds || new Set();
            const evseIdAttrs = await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
              tenantId: context.tenantId,
              ocppConnectionName: context.ocppConnectionName,
              component_name: 'EVSE',
              variable_name: 'EvseId',
              type: 'Actual',
            });
            for (const attr of evseIdAttrs) {
              const disallowed = authorization.disallowedEvseIdPrefixes.some((prefix) =>
                String(attr.value || '').startsWith(prefix),
              );
              const eid = attr.component?.evse?.id;
              if (eid != null) {
                if (disallowed && !authorization.allowedConnectorTypes) {
                  evseIds.add(eid);
                } else if (!disallowed && authorization.allowedConnectorTypes) {
                  evseIds.delete(eid);
                }
              }
            }
          }
          if (evseIds && evseIds.size === 0) {
            response = {
              idTokenInfo: {
                status: AuthorizationStatusEnum.NotAtThisLocation,
                groupIdToken: idTokenInfo.groupIdToken,
              },
            };
          } else {
            response.idTokenInfo = idTokenInfo;
            const evseIdArr = [...(evseIds ? evseIds.values() : [])];
            if (evseIdArr.length > 0) {
              response.idTokenInfo.evseId = [evseIdArr.pop(), ...evseIdArr];
            }
          }
        }
      }

      for (const authorizer of this._authorizers) {
        if (response.idTokenInfo.status !== AuthorizationStatusEnum.Accepted) break;
        const result = await authorizer.authorize(authorization, context);
        response.idTokenInfo.status =
          OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(result);
      }

      if (authorization.isPrepaid && response.idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
        if (authorization.prepaidBalance != null && authorization.prepaidBalance > 0) {
          response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
        } else {
          response.idTokenInfo.status = AuthorizationStatusEnum.NoCredit;
          response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
        }
      }
    } else {
      response.idTokenInfo = idTokenInfo;
    }

    if (response.idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      const tariffEnabled = await this._deviceModelRepository.readAllByQuerystring(
        context.tenantId,
        {
          tenantId: context.tenantId,
          ocppConnectionName: context.ocppConnectionName,
          component_name: 'TariffCostCtrlr',
          variable_name: 'Enabled',
          variable_instance: 'Tariff',
          type: 'Actual',
        },
      );
      if (tariffEnabled.length > 0 && Boolean(tariffEnabled[0].value) && authorization.tariffId != null) {
        const tariff = await this._tariffRepository.readByKey(context.tenantId, authorization.tariffId);
        if (tariff) {
          const { validFrom: _, ...tariffForResponse } = OCPP2_1_Mapper.TariffMapper.toTariffType(tariff);
          response.tariff = tariffForResponse;
        }
      }
    } else {
      recordAuthRejection(this._logger, context.ocppConnectionName, {
        idToken: request.idToken?.idToken,
        status: response.idTokenInfo.status,
        protocol: message.protocol,
      });
    }

    await this.sendCallResultWithMessage(message, response);
  }

  async _handleReservationStatusUpdate(message) {
    try {
      const status = message.payload.reservationUpdateStatus;
      const reservation = await this._reservationRepository.readOnlyOneByQuery(
        message.context.tenantId,
        {
          where: {
            tenantId: message.context.tenantId,
            ocppConnectionName: message.context.ocppConnectionName,
            id: message.payload.reservationId,
          },
        },
      );
      if (!reservation) {
        throw new Error(`Reservation with id ${message.payload.reservationId} not found`);
      }
      if (status === 'Expired' || status === 'Removed') {
        await this._reservationRepository.updateByKey(
          message.context.tenantId,
          { isActive: false },
          reservation.databaseId.toString(),
        );
      }
    } catch (error) {
      this._logger.error?.('Error reading reservation:', error);
    }
    await this.sendCallResultWithMessage(message, {});
  }

  async _handleVatNumberValidation(message) {
    const request = message.payload;
    let company = null;
    if (this._vatProvider) {
      if (typeof this._vatProvider.getVat === 'function') {
        company = await this._vatProvider.getVat(request.vatNumber);
      } else if (typeof this._vatProvider.validateVatNumber === 'function') {
        const raw = String(request.vatNumber || '');
        const cc = raw.slice(0, 2).toUpperCase();
        const num = raw.slice(2);
        const res = await this._vatProvider.validateVatNumber(cc, num);
        company = res?.valid ? res : null;
      }
    }
    await this.sendCallResultWithMessage(message, {
      vatNumber: request.vatNumber,
      evseId: request.evseId,
      status: company ? 'Accepted' : 'Rejected',
      ...(company ? { company } : {}),
    });
  }

  async _handleRequestStartTransaction(message) {
    if (message.payload.status === 'Accepted') {
      const ocppConnectionName = message.context.ocppConnectionName;
      await this._chargingProfileRepository.updateAllByQuery(
        message.context.tenantId,
        { isActive: false },
        {
          where: {
            ocppConnectionName,
            isActive: true,
            chargingLimitSource: 'CSO',
            chargingProfilePurpose: 'TxProfile',
          },
        },
      );
      if (this._config.modules?.evdriver?.enableGetChargingProfilesOnStartTransaction !== false) {
        await this.sendCall(
          ocppConnectionName,
          message.context.tenantId,
          message.protocol,
          OCPP_CallAction.GetChargingProfiles,
          {
            requestId: await this._idGenerator.generateRequestId(
              message.context.tenantId,
              ocppConnectionName,
              ChargingStationSequenceTypeEnum.getChargingProfiles,
            ),
            chargingProfile: {
              chargingProfilePurpose: 'TxProfile',
              chargingLimitSource: ['CSO'],
            },
          },
        );
      }
    } else {
      await this._handleStartRejectionResponse(
        message.context.ocppConnectionName,
        'Charger rejected RequestStartTransaction',
      );
    }
  }

  async _handleRequestStopTransaction(message) {
    if (message.payload.status !== 'Accepted') {
      await this._handleStopRejectionResponse(
        message.context.ocppConnectionName,
        'Charger rejected RequestStopTransaction',
      );
    }
  }

  async _handleCancelReservation(message) {
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (request) {
      await this._reservationRepository.updateByKey(
        message.context.tenantId,
        { isActive: message.payload.status === 'Rejected' },
        request.message[3].reservationId,
      );
    }
  }

  async _handleReserveNow(message) {
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (request) {
      const status = message.payload.status;
      await this._reservationRepository.updateByKey(
        message.context.tenantId,
        { reserveStatus: status, isActive: status === 'Accepted' },
        request.message[3].id,
      );
    }
  }

  _handleUnlockConnector(message, props) {
    this._logger.debug?.('UnlockConnectorResponse received:', message, props);
  }

  _handleClearCache(message, props) {
    this._logger.debug?.('ClearCacheResponse received:', message, props);
  }

  async _handleSendLocalList(message) {
    const ocppConnectionName = message.context.ocppConnectionName;
    const sendLocalListRequest =
      await this._localAuthListRepository.getSendLocalListRequestByStationIdAndCorrelationId(
        message.context.tenantId,
        ocppConnectionName,
        message.context.correlationId,
      );
    if (!sendLocalListRequest) return;

    switch (message.payload.status) {
      case 'Accepted':
        await this._localAuthListRepository.createOrUpdateLocalListVersionFromStationIdAndSendLocalList(
          message.context.tenantId,
          ocppConnectionName,
          sendLocalListRequest,
        );
        break;
      case 'Failed':
        this._logger.error?.(
          `SendLocalListRequest failed for StationId ${ocppConnectionName}: ${message.context.correlationId}`,
        );
        break;
      case 'VersionMismatch':
        await this.sendCall(
          ocppConnectionName,
          message.context.tenantId,
          OCPPVersion.OCPP2_1,
          OCPP_CallAction.GetLocalListVersion,
          {},
        );
        break;
      default:
        break;
    }
  }

  async _handleGetLocalListVersion(message) {
    await this._localAuthListRepository.validateOrReplaceLocalListVersionForStation(
      message.context.tenantId,
      message.payload.versionNumber,
      message.context.ocppConnectionName,
    );
  }

  _handleNotifyWebPaymentStarted(message, props) {
    this._logger.debug?.('NotifyWebPaymentStartedResponse received:', message, props);
  }

  async _handleOcpp16RemoteStopTransaction(message) {
    if (message.payload.status !== 'Accepted') {
      await this._handleStopRejectionResponse(
        message.context.ocppConnectionName,
        'Charger rejected RemoteStopTransaction',
      );
    }
  }

  async _handleOCPP16Authorize(message) {
    const request = message.payload;
    const context = message.context;
    const response = { idTagInfo: { status: 'Invalid' } };

    try {
      const authorizations = await this._authorizeRepository.readAllByQuerystring(
        context.tenantId,
        { idToken: request.idTag },
      );
      if (!authorizations || authorizations.length === 0) {
        response.idTagInfo.status = 'Invalid';
        recordAuthRejection(this._logger, context.ocppConnectionName, {
          idToken: request.idTag,
          status: 'Invalid',
          protocol: message.protocol,
        });
        await this.sendCallResultWithMessage(message, response);
        return;
      }

      const authorization =
        authorizations.find((a) => a.status === AuthorizationStatusEnum.Accepted) || authorizations[0];

      if (!authorization.status || authorization.status === AuthorizationStatusEnum.Accepted) {
        response.idTagInfo.status = 'Accepted';
        response.idTagInfo.expiryDate = authorization.cacheExpiryDateTime;
        if (authorization.groupAuthorizationId) {
          const parentAuth = await this._authorizeRepository.readOnlyOneByQuery(context.tenantId, {
            where: { id: authorization.groupAuthorizationId },
          });
          if (parentAuth) response.idTagInfo.parentIdTag = parentAuth.idToken;
        }
        if (
          authorization.cacheExpiryDateTime &&
          new Date() > new Date(authorization.cacheExpiryDateTime)
        ) {
          response.idTagInfo.status = 'Expired';
        } else {
          let status = authorization.status || AuthorizationStatusEnum.Accepted;
          for (const authorizer of this._authorizers) {
            if (status !== AuthorizationStatusEnum.Accepted) break;
            status = await authorizer.authorize(authorization, context);
          }
          response.idTagInfo.status = OCPP1_6_Mapper.AuthorizationMapper.toIdTagInfoStatus(status);
        }
      } else {
        response.idTagInfo.status = 'Accepted';
      }
    } catch (error) {
      this._logger.error?.(`Failed to retrieve authorization for idToken '${request.idTag}':`, error);
    }

    if (response.idTagInfo?.status && response.idTagInfo.status !== 'Accepted') {
      recordAuthRejection(this._logger, context.ocppConnectionName, {
        idToken: request.idTag,
        status: response.idTagInfo.status,
        protocol: message.protocol,
      });
    }

    await this.sendCallResultWithMessage(message, response);
  }

  async _handleRemoteStartTransaction(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;

    if (message.payload.status === 'Accepted') {
      const originalMessage = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
        where: {
          tenantId,
          ocppConnectionName,
          correlationId: message.context.correlationId,
          origin: MessageOrigin.ChargingStationManagementSystem,
        },
      });
      if (originalMessage) {
        const originalRequest = originalMessage.message[3];
        if (originalRequest?.chargingProfile) {
          const mapped = OCPP1_6_Mapper.ChargingProfileMapper.fromRemoteStartChargingProfile(
            originalRequest.chargingProfile,
          );
          await this._chargingProfileRepository.createOrUpdateChargingProfile(
            tenantId,
            mapped,
            ocppConnectionName,
            originalRequest.connectorId ?? null,
            'CSO',
            true,
          );
        }
      }
    } else {
      await this._handleStartRejectionResponse(
        ocppConnectionName,
        'Charger rejected RemoteStartTransaction',
      );
    }
  }

  async _handleOcpp16CancelReservation(message) {
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (request) {
      await this._reservationRepository.updateByKey(
        message.context.tenantId,
        { isActive: message.payload.status === 'Rejected' },
        request.message[3].reservationId,
      );
    }
  }

  async _handleOcpp16ReserveNow(message) {
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (request) {
      const status = message.payload.status;
      await this._reservationRepository.updateByKey(
        message.context.tenantId,
        { reserveStatus: status, isActive: status === 'Accepted' },
        request.message[3].reservationId,
      );
    }
  }

  _handleOcpp16UnlockConnector(message, props) {
    this._logger.debug?.('OCPP 1.6 UnlockConnectorResponse received:', message, props);
  }
  _handleOcpp16SendLocalList(message, props) {
    this._logger.debug?.('OCPP 1.6 SendLocalListResponse received:', message, props);
  }
  _handleOcpp16GetLocalListVersion(message, props) {
    this._logger.debug?.('OCPP 1.6 GetLocalListVersionResponse received:', message, props);
  }
  _handleOcpp16ClearCache(message, props) {
    this._logger.debug?.('ClearCacheResponse received:', message, props);
  }

  async _handleStartRejectionResponse(ocppConnectionName, reason) {
    try {
      const { Charger, Booking, WalletTransaction, Refund, EvNotification } = this._getAppModels();
      const charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { ocppId: ocppConnectionName },
            { id: ocppConnectionName },
            { stationId: ocppConnectionName },
          ],
        },
      });
      const searchIds = [ocppConnectionName];
      if (charger) {
        if (charger.id) searchIds.push(charger.id);
        if (charger.stationId) searchIds.push(charger.stationId);
      }

      const booking = await Booking.findOne({
        where: {
          [Op.or]: [
            { chargerId: { [Op.in]: searchIds } },
            { stationId: { [Op.in]: searchIds } },
          ],
          status: { [Op.in]: ['starting', 'active', 'confirmed', 'pending'] },
        },
        orderBy: [['updatedAt', 'DESC']],
      });
      if (!booking) return;

      const refundAmount = Math.round(Number(booking.amountReserved || booking.amount || 0) * 100) / 100;

      await withTransaction(async (tx) => {
        await Booking.updateByPk(
          booking.id,
          {
            status: 'cancelled',
            isLive: false,
            paymentStatus: refundAmount > 0 ? 'refunded' : booking.paymentStatus,
          },
          { transaction: tx },
        );

        if (refundAmount > 0 && booking.userId && booking.paymentStatus === 'completed') {
          await query(
            'UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2',
            [refundAmount, booking.userId],
            tx,
          );
          await WalletTransaction.create(
            {
              id: crypto.randomUUID(),
              userId: booking.userId,
              type: 'credit',
              amount: refundAmount,
              description: 'Charging start failed refund',
              reference: String(booking.id),
            },
            { transaction: tx },
          );
          await Refund.create(
            {
              id: crypto.randomUUID(),
              bookingId: booking.id,
              userId: booking.userId,
              amount: refundAmount,
              reason: `Charging start failed — ${reason}`,
              status: 'approved',
            },
            { transaction: tx },
          );
        }
      });

      if (booking.userId) {
        const pushMsg = `Charging Request Failed: ${reason}. Your booking has been cancelled and amount refunded to wallet.`;
        await EvNotification.create({
          id: crypto.randomUUID(),
          userId: booking.userId,
          type: 'charging_start_failed',
          title: 'Charging Request Failed',
          message: pushMsg,
          isRead: false,
        }).catch(() => {});

        await sendPushNotification(String(booking.userId), {
          title: 'Charging Request Failed',
          body: pushMsg,
          data: { type: 'charging_start_failed', bookingId: String(booking.id) },
        }).catch(() => {});
      }

      liveSessionEmitter.emitSessionEnd({
        sessionId: String(booking.id),
        endTime: new Date().toISOString(),
        finalEnergy: 0,
        status: 'cancelled',
      });
    } catch (error) {
      this._logger.error?.('Error handling start rejection response:', error);
    }
  }

  async _handleStopRejectionResponse(ocppConnectionName, reason) {
    try {
      const { Charger, Booking, EvNotification } = this._getAppModels();
      const charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { ocppId: ocppConnectionName },
            { id: ocppConnectionName },
            { stationId: ocppConnectionName },
          ],
        },
      });
      const searchIds = [ocppConnectionName];
      if (charger) {
        if (charger.id) searchIds.push(charger.id);
        if (charger.stationId) searchIds.push(charger.stationId);
      }

      const booking = await Booking.findOne({
        where: {
          [Op.or]: [
            { chargerId: { [Op.in]: searchIds } },
            { stationId: { [Op.in]: searchIds } },
          ],
          status: { [Op.in]: ['active', 'stopping', 'starting'] },
        },
        orderBy: [['updatedAt', 'DESC']],
      });
      if (!booking) return;

      await Booking.updateByPk(booking.id, { status: 'active', isLive: true });

      if (booking.userId) {
        const pushMsg = `Unable to Stop Charging: Charger declined the stop command (${reason}). Please retry or manually disconnect the cable.`;
        await EvNotification.create({
          id: crypto.randomUUID(),
          userId: booking.userId,
          type: 'charging_stop_failed',
          title: 'Stop Charging Failed',
          message: pushMsg,
          isRead: false,
        }).catch(() => {});

        await sendPushNotification(String(booking.userId), {
          title: 'Stop Charging Failed',
          body: pushMsg,
          data: { type: 'charging_stop_failed', bookingId: String(booking.id) },
        }).catch(() => {});
      }
    } catch (error) {
      this._logger.error?.('Error handling stop rejection response:', error);
    }
  }
}
