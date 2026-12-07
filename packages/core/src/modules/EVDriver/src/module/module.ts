// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import type {
  AuthorizationStatusEnumType,
  BootstrapConfig,
  CallAction,
  HandlerProperties,
  IAuthorizer,
  ICache,
  IMessage,
  IMessageContext,
  IMessageHandler,
  IMessageSender,
  IVatProvider,
  OCPP2_common_types,
  OCPP2_request_types,
  OCPP2_response_types,
  ReservationUpdateStatusEnumType,
  ReserveNowStatusEnumType,
  SystemConfig,
} from '@citrineos/base';
import {
  AbstractModule,
  AsHandler,
  AttributeEnum,
  AuthorizationStatusEnum,
  AuthorizeCertificateStatusEnum,
  CancelReservationStatusEnum,
  ChargingLimitSourceEnum,
  ChargingProfilePurposeEnum,
  ChargingStationSequenceTypeEnum,
  ErrorCode,
  EventGroup,
  IdTokenEnum,
  MessageOrigin,
  OCPP1_6,
  OCPP2_0_1,
  OCPP2_1,
  OCPP_2_VER_LIST,
  OCPP_CallAction,
  OcppError,
  OCPPValidator,
  OCPPVersion,
  RequestStartStopStatusEnum,
  ReservationUpdateStatusEnum,
  ReserveNowStatusEnum,
  SendLocalListStatusEnum,
} from '@citrineos/base';
import type {
  IAuthorizationRepository,
  IChargingProfileRepository,
  IDeviceModelRepository,
  ILocalAuthListRepository,
  ILocationRepository,
  IOCPPMessageRepository,
  IReservationRepository,
  ITariffRepository,
  ITransactionEventRepository,
} from '../../../../dal/interfaces/repositories.js';
import {
  Authorization,
  OCPP1_6_Mapper,
  OCPP2_0_1_Mapper,
  OCPP2_1_Mapper,
  SequelizeChargingStationSequenceRepository,
  VariableAttribute,
} from '../../../../dal/layers/sequelize/index.js';
import { sequelize } from '../../../../dal/index.js';
import {
  CertificateAuthorityService,
  IdGenerator,
  RealTimeAuthorizer,
  validateIdToken,
  validateOcpp21IdToken,
  ViesVatProvider,
} from '../../../../util/index.js';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { LocalAuthListService } from './LocalAuthListService.js';
import { Booking } from '../../../../dal/layers/sequelize/model/Booking.js';
import { Charger } from '../../../../dal/layers/sequelize/model/Charger.js';
import { User } from '../../../../dal/layers/sequelize/model/User.js';
import { WalletTransaction } from '../../../../dal/layers/sequelize/model/WalletTransaction.js';
import { Refund } from '../../../../dal/layers/sequelize/model/Refund.js';
import { EvNotification } from '../../../../dal/layers/sequelize/model/EvNotification.js';
import { sendPushNotification } from '../../../../util/firebase/sendPushNotification.js';
import { liveSessionEmitter } from '../../../../util/liveSessionEmitter.js';
import { Op, literal } from 'sequelize';
import * as crypto from 'crypto';

/**
 * Component that handles provisioning related messages.
 */
export class EVDriverModule extends AbstractModule {
  /**
   * Fields
   */

  _requests: CallAction[] = [];

  _responses: CallAction[] = [];
  protected _tariffRepository: ITariffRepository;
  protected _locationRepository: ILocationRepository;
  private _certificateAuthorityService: CertificateAuthorityService;
  private _authorizers: IAuthorizer[];
  private _vatProvider?: IVatProvider;
  private _idGenerator: IdGenerator;

  /**
   * This is the constructor function that initializes the {@link EVDriverModule}.
   *
   * @param {BootstrapConfig & SystemConfig} config - The `config` contains configuration settings for the module.
   *
   * @param {ICache} [cache] - The cache instance which is shared among the modules & Central System to pass information such as blacklisted actions or boot status.
   *
   * @param {IMessageSender} [sender] - The `sender` parameter is an optional parameter that represents an instance of the {@link IMessageSender} interface.
   * It is used to send messages from the central system to external systems or devices. If no `sender` is provided, a default {@link RabbitMqSender} instance is created and used.
   *
   * @param {IMessageHandler} [handler] - The `handler` parameter is an optional parameter that represents an instance of the {@link IMessageHandler} interface.
   * It is used to handle incoming messages and dispatch them to the appropriate methods or functions. If no `handler` is provided, a default {@link RabbitMqReceiver} instance is created and used.
   *
   * @param {Logger<ILogObj>} [logger] - The `logger` parameter is an optional parameter that represents an instance of {@link Logger<ILogObj>}.
   * It is used to propagate system wide logger settings and will serve as the parent logger for any sub-component logging. If no `logger` is provided, a default {@link Logger<ILogObj>} instance is created and used.
   *
   * @param {OCPPValidator} [ocppValidator] - An optional parameter of type {@link OCPPValidator} used to validate
   * incoming and outgoing OCPP messages against their JSON schemas. If no `ocppValidator` is provided, a default
   * instance is created and used.
   *
   * @param {IAuthorizationRepository} [authorizeRepository] - An optional parameter of type {@link IAuthorizationRepository} which represents a repository for accessing and manipulating Authorization data.
   * If no `authorizeRepository` is provided, a default {@link sequelize:AuthorizationRepository} instance is created and used.
   *
   * @param {ILocalAuthListRepository} [localAuthListRepository] - An optional parameter of type {@link ILocalAuthListRepository} which represents a repository for accessing and manipulating Local Authorization List data.
   * If no `localAuthListRepository` is provided, a default {@link sequelize:localAuthListRepository} instance is created and used.
   *
   * @param {IDeviceModelRepository} [deviceModelRepository] - An optional parameter of type {@link IDeviceModelRepository} which represents a repository for accessing and manipulating variable data.
   * If no `deviceModelRepository` is provided, a default {@link sequelize:deviceModelRepository} instance is
   * created and used.
   *
   * @param {ITariffRepository} [tariffRepository] - An optional parameter of type {@link ITariffRepository} which
   * represents a repository for accessing and manipulating variable data.
   * If no `deviceModelRepository` is provided, a default {@link sequelize:tariffRepository} instance is
   * created and used.
   *
   * @param {ITransactionEventRepository} [transactionEventRepository] - An optional parameter of type {@link ITransactionEventRepository}
   * which represents a repository for accessing and manipulating transaction data.
   * If no `transactionEventRepository` is provided, a default {@link sequelize:transactionEventRepository} instance is
   * created and used.
   *
   * @param {IChargingProfileRepository} [chargingProfileRepository] - An optional parameter of type {@link IChargingProfileRepository}
   * which represents a repository for accessing and manipulating charging profile data.
   * If no `chargingProfileRepository` is provided, a default {@link sequelize:chargingProfileRepository} instance is created and used.
   *
   * @param {IReservationRepository} [reservationRepository] - An optional parameter of type {@link IReservationRepository}
   * which represents a repository for accessing and manipulating reservation data.
   * If no `reservationRepository` is provided, a default {@link sequelize:reservationRepository} instance is created and used.
   *
   * @param {IOCPPMessageRepository} [ocppMessageRepository]  - An optional parameter of type {@link IOCPPMessageRepository}
   * which represents a repository for accessing and manipulating ocppMessage data.
   * If no `ocppMessageRepository` is provided, a default {@link sequelize:ocppMessageRepository} instance is created and used.
   *
   * @param {ILocationRepository} [locationRepository] - An optional parameter of type {@link ILocationRepository} which represents a repository for accessing and manipulating location and charging station data.
   * If no `locationRepository` is provided, a default {@link sequelize:locationRepository} instance is
   * created and used.
   *
   * @param {CertificateAuthorityService} [certificateAuthorityService] - An optional parameter of
   * type {@link CertificateAuthorityService} which handles certificate authority operations.
   *
   * @param {IAuthorizer} [realTimeAuthorizer] - An optional parameter of type {@link IAuthorizer} which represents
   * a real-time authorizer that can be used to authorize real-time requests.
   *
   * @param {IAuthorizer[]} [authorizers] - An optional parameter of type {@link IAuthorizer[]} which represents
   * a list of authorizers that can be used to authorize requests.
   *
   * @param {IdGenerator} [idGenerator] - An optional parameter of type {@link IdGenerator} which generates
   * unique identifiers.
   *
   * @param {IVatProvider} [vatProvider] - An optional parameter of type {@link IVatProvider} which find vat info
   */
  constructor(
    config: BootstrapConfig & SystemConfig,
    cache: ICache,
    sender: IMessageSender,
    handler: IMessageHandler,
    logger?: Logger<ILogObj>,
    ocppValidator?: OCPPValidator,
    authorizeRepository?: IAuthorizationRepository,
    localAuthListRepository?: ILocalAuthListRepository,
    deviceModelRepository?: IDeviceModelRepository,
    tariffRepository?: ITariffRepository,
    transactionEventRepository?: ITransactionEventRepository,
    chargingProfileRepository?: IChargingProfileRepository,
    reservationRepository?: IReservationRepository,
    ocppMessageRepository?: IOCPPMessageRepository,
    locationRepository?: ILocationRepository,
    certificateAuthorityService?: CertificateAuthorityService,
    realTimeAuthorizer?: IAuthorizer,
    authorizers?: IAuthorizer[],
    idGenerator?: IdGenerator,
    vatProvider?: IVatProvider,
  ) {
    super(config, cache, handler, sender, EventGroup.EVDriver, logger, ocppValidator);

    this._requests = config.modules.evdriver.requests;
    this._responses = config.modules.evdriver.responses;

    this._authorizeRepository =
      authorizeRepository || new sequelize.SequelizeAuthorizationRepository(config, logger);
    this._localAuthListRepository =
      localAuthListRepository || new sequelize.SequelizeLocalAuthListRepository(config, logger);
    this._deviceModelRepository =
      deviceModelRepository || new sequelize.SequelizeDeviceModelRepository(config, logger);
    this._tariffRepository =
      tariffRepository || new sequelize.SequelizeTariffRepository(config, logger);
    this._transactionEventRepository =
      transactionEventRepository ||
      new sequelize.SequelizeTransactionEventRepository(config, logger);
    this._chargingProfileRepository =
      chargingProfileRepository || new sequelize.SequelizeChargingProfileRepository(config, logger);
    this._reservationRepository =
      reservationRepository || new sequelize.SequelizeReservationRepository(config, logger);
    this._ocppMessageRepository =
      ocppMessageRepository || new sequelize.SequelizeOCPPMessageRepository(config, logger);
    this._locationRepository =
      locationRepository || new sequelize.SequelizeLocationRepository(config, logger);

    this._certificateAuthorityService =
      certificateAuthorityService || new CertificateAuthorityService(config, cache, logger);

    this._localAuthListService = new LocalAuthListService(
      this._localAuthListRepository,
      this._deviceModelRepository,
    );

    const _realTimeAuthorizer =
      realTimeAuthorizer ||
      new RealTimeAuthorizer(this._locationRepository, this.config, this._logger);
    this._authorizers = [_realTimeAuthorizer, ...(authorizers || [])];

    this._idGenerator =
      idGenerator ||
      new IdGenerator(new SequelizeChargingStationSequenceRepository(config, this._logger));

    this._vatProvider = vatProvider || new ViesVatProvider();
  }

  protected _authorizeRepository: IAuthorizationRepository;

  get authorizeRepository(): IAuthorizationRepository {
    return this._authorizeRepository;
  }

  protected _localAuthListRepository: ILocalAuthListRepository;

  get localAuthListRepository(): ILocalAuthListRepository {
    return this._localAuthListRepository;
  }

  protected _deviceModelRepository: IDeviceModelRepository;

  get deviceModelRepository(): IDeviceModelRepository {
    return this._deviceModelRepository;
  }

  protected _transactionEventRepository: ITransactionEventRepository;

  get transactionEventRepository(): ITransactionEventRepository {
    return this._transactionEventRepository;
  }

  protected _chargingProfileRepository: IChargingProfileRepository;

  get chargingProfileRepository(): IChargingProfileRepository {
    return this._chargingProfileRepository;
  }

  protected _reservationRepository: IReservationRepository;

  get reservationRepository(): IReservationRepository {
    return this._reservationRepository;
  }

  protected _ocppMessageRepository: IOCPPMessageRepository;

  get ocppMessageRepository(): IOCPPMessageRepository {
    return this._ocppMessageRepository;
  }

  private _localAuthListService: LocalAuthListService;

  get localAuthListService(): LocalAuthListService {
    return this._localAuthListService;
  }

  /**
   * Handle OCPP 2.x requests
   */

  @AsHandler([OCPPVersion.OCPP2_0_1], OCPP_CallAction.Authorize)
  protected async _handleAuthorize(
    message: IMessage<OCPP2_request_types.AuthorizeRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('Authorize received:', message, props);
    const request = message.payload as OCPP2_0_1.AuthorizeRequest;
    const context = message.context;
    let response = {
      idTokenInfo: {
        status: AuthorizationStatusEnum.Unknown,
        // TODO determine how/if to set personalMessage
      },
    } as OCPP2_response_types.AuthorizeResponse;

    // Validate ID token format after AJV schema validation, checking if the token conforms to expected type e.g. if
    // type is ISO14443, the token should be a hex string of even length
    const tokenValidation = validateIdToken(request.idToken.type, request.idToken.idToken);
    if (!tokenValidation.isValid) {
      this._logger.warn(`Invalid ID token format`, {
        type: request.idToken.type,
        token: request.idToken.idToken,
        error: tokenValidation.errorMessage,
      });
      const messageId = message.context.correlationId;
      const error = new OcppError(
        messageId,
        ErrorCode.PropertyConstraintViolation,
        tokenValidation.errorMessage || 'Invalid token value for specified type',
      );
      response = {
        ...response,
        idTokenInfo: {
          status: AuthorizationStatusEnum.Invalid,
        },
      } as OCPP2_response_types.AuthorizeResponse;

      this._logger.error('Token validation failed:', tokenValidation.errorMessage);
      await this.sendCallErrorWithMessage(message, error);
      return;
    }

    if (message.payload.idToken.type === IdTokenEnum.NoAuthorization) {
      response = {
        ...response,
        idTokenInfo: {
          status: AuthorizationStatusEnum.Accepted,
        },
      } as OCPP2_response_types.AuthorizeResponse;
      await this.sendCallResultWithMessage(message, response);
      return;
    }

    // Validate Contract Certificates based on OCPP 2.0.1 Part 2 C07
    if (request.iso15118CertificateHashData || request.certificate) {
      // TODO - implement validation using cached OCSP data described in C07.FR.05
      if (request.iso15118CertificateHashData && request.iso15118CertificateHashData.length > 0) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateHashData(
            request.iso15118CertificateHashData,
          );
      }
      // If Charging Station is not able to validate a contract certificate,
      // it SHALL pass the contract certificate chain to the CSMS in certificate attribute (in PEM
      // format) of AuthorizeRequest for validation by CSMS, see C07.FR.06
      if (request.certificate) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateChainPem(request.certificate);
      }
      if (response.certificateStatus !== AuthorizeCertificateStatusEnum.Accepted) {
        response = {
          ...response,
          idTokenInfo: {
            status: AuthorizationStatusEnum.Invalid,
          },
        } as OCPP2_response_types.AuthorizeResponse;
        const messageConfirmation = await this.sendCallResultWithMessage(message, response);
        this._logger.debug('Authorize response sent:', messageConfirmation);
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

    console.log("context :", context);
    console.log("authorization :", authorization);
    console.log("type :", OCPP2_0_1_Mapper.AuthorizationMapper.fromIdTokenEnumType(request.idToken.type));
    // console.log("Hey", request);
    // console.log("Heycontext", OCPP2_0_1_Mapper.AuthorizationMapper.fromIdTokenEnumType(request.idToken.type));


    if (authorization) {
      // Use flat fields directly instead of authorization.idTokenInfo
      const idTokenInfo = OCPP2_0_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);

      console.log("idTokenInfo.groupIdToken :", idTokenInfo, authorization);
      console.log("AuthorizationStatusEnum :", AuthorizationStatusEnum);
      if (idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
        if (
          idTokenInfo.cacheExpiryDateTime &&
          new Date() > new Date(idTokenInfo.cacheExpiryDateTime)
        ) {
          response = {
            idTokenInfo: {
              status: AuthorizationStatusEnum.Invalid,
              groupIdToken: idTokenInfo.groupIdToken,
              // TODO determine how/if to set personalMessage
            },
          } as OCPP2_response_types.AuthorizeResponse;
        } else {
          // If charging station does not have values and evses associated with the component/variable pairs below,
          // this logic will break. CSMS's aiming to use the allowedConnectorTypes or disallowedEvseIdPrefixes
          // Authorization restrictions MUST provide these variable attributes as defined in Physical Component
          // list of Part 2 - Appendices of OCPP 2.0.1
          let evseIds: Set<number> | undefined = undefined;
          if (
            authorization.allowedConnectorTypes &&
            authorization.allowedConnectorTypes.length > 0
          ) {
            evseIds = new Set();
            const connectorTypes: VariableAttribute[] =
              await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
                tenantId: context.tenantId,
                ocppConnectionName: message.context.ocppConnectionName,
                component_name: 'Connector',
                variable_name: 'ConnectorType',
                type: AttributeEnum.Actual,
              });
            for (const connectorType of connectorTypes) {
              if (authorization.allowedConnectorTypes.indexOf(connectorType.value as string) >= 0) {
                evseIds.add(connectorType.evse?.id as number);
              }
            }
          }
          if (evseIds && evseIds.size === 0) {
            response = {
              idTokenInfo: {
                status: AuthorizationStatusEnum.NotAllowedTypeEVSE,
                groupIdToken: idTokenInfo.groupIdToken,
                // TODO determine how/if to set personalMessage
              },
            } as OCPP2_response_types.AuthorizeResponse;
          } else {
            if (
              authorization.disallowedEvseIdPrefixes &&
              authorization.disallowedEvseIdPrefixes.length > 0
            ) {
              evseIds = evseIds ? evseIds : new Set();
              const evseIdAttributes: VariableAttribute[] =
                await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
                  tenantId: context.tenantId,
                  ocppConnectionName: message.context.ocppConnectionName,
                  component_name: 'EVSE',
                  variable_name: 'EvseId',
                  type: AttributeEnum.Actual,
                });
              for (const evseIdAttribute of evseIdAttributes) {
                const evseIdAllowed: boolean = authorization.disallowedEvseIdPrefixes.some(
                  (disallowedEvseId) =>
                    (evseIdAttribute.value as string).startsWith(disallowedEvseId),
                );
                if (evseIdAllowed && !authorization.allowedConnectorTypes) {
                  evseIds.add(evseIdAttribute.evse?.id as number);
                } else if (!evseIdAllowed && authorization.allowedConnectorTypes) {
                  evseIds.delete(evseIdAttribute.evse?.id as number);
                }
              }
            }
            if (evseIds && evseIds.size === 0) {
              response = {
                idTokenInfo: {
                  status: AuthorizationStatusEnum.NotAtThisLocation,
                  groupIdToken: idTokenInfo.groupIdToken,
                  // TODO determine how/if to set personalMessage
                },
              } as OCPP2_response_types.AuthorizeResponse;
            } else {
              // TODO: Determine how to check for NotAtThisTime
              response.idTokenInfo = idTokenInfo;
              const evseId: number[] = [...(evseIds ? evseIds.values() : [])];
              if (evseId.length > 0) {
                response.idTokenInfo.evseId = [evseId.pop() as number, ...evseId];
              }
            }
          }
        }

        for (const authorizer of this._authorizers) {
          if (response.idTokenInfo.status !== AuthorizationStatusEnum.Accepted) {
            break;
          }
          const result: AuthorizationStatusEnumType = await authorizer.authorize(
            authorization,
            context,
          );
          response.idTokenInfo.status =
            OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(result);
        }
      } else {
        // Blocked, Expired, Invalid, NoCredit, Unknown
        response.idTokenInfo = idTokenInfo;
      }
    } else {
      // Status is Unknown if no authorization found
      const messageConfirmation = await this.sendCallResultWithMessage(message, response);
      this._logger.debug('Authorize response sent:', messageConfirmation);
      return;
    }

    if (response.idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      const tariffAvailable: VariableAttribute[] =
        await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
          tenantId: context.tenantId,
          ocppConnectionName: message.context.ocppConnectionName,
          component_name: 'TariffCostCtrlr',
          variable_name: 'Available',
          variable_instance: 'Tariff',
          type: AttributeEnum.Actual,
        });

      const displayMessageAvailable: VariableAttribute[] =
        await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
          tenantId: context.tenantId,
          ocppConnectionName: message.context.ocppConnectionName,
          component_name: 'DisplayMessageCtrlr',
          variable_name: 'Available',
          type: AttributeEnum.Actual,
        });

      // only send the tariff information if the Charging Station supports the tariff or DisplayMessage functionality
      if (
        (tariffAvailable.length > 0 && Boolean(tariffAvailable[0].value)) ||
        (displayMessageAvailable.length > 0 && Boolean(displayMessageAvailable[0].value))
      ) {
        // TODO: The OCPP 2.0.1 Authorize request pricing message requires EV Driver specific pricing, which is not yet supported.
      }
    }

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('Authorize response sent:', messageConfirmation);
  }

  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.Authorize)
  protected async _handleOcpp21Authorize(
    message: IMessage<OCPP2_request_types.AuthorizeRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 2.1 Authorize received:', message, props);

    const request: OCPP2_request_types.AuthorizeRequest = message.payload;
    const context = message.context;
    let response = {
      idTokenInfo: {
        status: AuthorizationStatusEnum.Unknown,
      },
    } as OCPP2_response_types.AuthorizeResponse;

    // Validate ID token format after AJV schema validation, checking if the token conforms to expected type
    // e.g. if type is ISO14443, the token should be a hex string of even length
    const tokenValidation = validateOcpp21IdToken(request.idToken.type, request.idToken.idToken);
    if (!tokenValidation.isValid) {
      this._logger.warn(`Invalid ID token format`, {
        type: request.idToken.type,
        token: request.idToken.idToken,
        error: tokenValidation.errorMessage,
      });
      const messageId = message.context.correlationId;
      const error = new OcppError(
        messageId,
        ErrorCode.PropertyConstraintViolation,
        tokenValidation.errorMessage || 'Invalid token value for specified type',
      );

      this._logger.error('Token validation failed:', tokenValidation.errorMessage);
      await this.sendCallErrorWithMessage(message, error);
      return;
    }

    if (message.payload.idToken.type === IdTokenEnum.NoAuthorization) {
      response = {
        ...response,
        idTokenInfo: {
          status: AuthorizationStatusEnum.Accepted,
        },
      } as OCPP2_response_types.AuthorizeResponse;
      await this.sendCallResultWithMessage(message, response);
      return;
    }

    // Validate Contract Certificates based on OCPP 2.1 Part 2 C07
    if (request.iso15118CertificateHashData || request.certificate) {
      // TODO - implement validation using cached OCSP data described in C07.FR.05
      if (request.iso15118CertificateHashData && request.iso15118CertificateHashData.length > 0) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateHashData(
            request.iso15118CertificateHashData,
          );
      }
      // If Charging Station is not able to validate a contract certificate,
      // it SHALL pass the contract certificate chain to the CSMS in certificate attribute (in PEM
      // format) of AuthorizeRequest for validation by CSMS, see C07.FR.06
      if (request.certificate) {
        response.certificateStatus =
          await this._certificateAuthorityService.validateCertificateChainPem(request.certificate);
      }
      if (response.certificateStatus !== AuthorizeCertificateStatusEnum.Accepted) {
        response = {
          ...response,
          idTokenInfo: {
            status: AuthorizationStatusEnum.Invalid,
          },
        } as OCPP2_response_types.AuthorizeResponse;
        const messageConfirmation = await this.sendCallResultWithMessage(message, response);
        this._logger.debug('Authorize 2.1 response sent:', messageConfirmation);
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

    if (authorization) {
      // Use flat fields directly instead of authorization.idTokenInfo
      const idTokenInfo = OCPP2_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);
      if (idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
        if (
          idTokenInfo.cacheExpiryDateTime &&
          new Date() > new Date(idTokenInfo.cacheExpiryDateTime)
        ) {
          response = {
            idTokenInfo: {
              status: AuthorizationStatusEnum.Invalid,
              groupIdToken: idTokenInfo.groupIdToken,
            },
          } as OCPP2_response_types.AuthorizeResponse;
        } else {
          let evseIds: Set<number> | undefined = undefined;
          if (
            authorization.allowedConnectorTypes &&
            authorization.allowedConnectorTypes.length > 0
          ) {
            evseIds = new Set();
            const connectorTypes: VariableAttribute[] =
              await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
                tenantId: context.tenantId,
                ocppConnectionName: message.context.ocppConnectionName,
                component_name: 'Connector',
                variable_name: 'ConnectorType',
                type: AttributeEnum.Actual,
              });
            for (const connectorType of connectorTypes) {
              if (authorization.allowedConnectorTypes.indexOf(connectorType.value as string) >= 0) {
                evseIds.add(connectorType.evse?.id as number);
              }
            }
          }
          if (evseIds && evseIds.size === 0) {
            response = {
              idTokenInfo: {
                status: AuthorizationStatusEnum.NotAllowedTypeEVSE,
                groupIdToken: idTokenInfo.groupIdToken,
                // TODO determine how/if to set personalMessage
              },
            } as OCPP2_response_types.AuthorizeResponse;
          } else {
            if (
              authorization.disallowedEvseIdPrefixes &&
              authorization.disallowedEvseIdPrefixes.length > 0
            ) {
              evseIds = evseIds ? evseIds : new Set();
              const evseIdAttributes: VariableAttribute[] =
                await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
                  tenantId: context.tenantId,
                  ocppConnectionName: message.context.ocppConnectionName,
                  component_name: 'EVSE',
                  variable_name: 'EvseId',
                  type: AttributeEnum.Actual,
                });
              for (const evseIdAttribute of evseIdAttributes) {
                const evseIdAllowed: boolean = authorization.disallowedEvseIdPrefixes.some(
                  (disallowedEvseId) =>
                    (evseIdAttribute.value as string).startsWith(disallowedEvseId),
                );
                if (evseIdAllowed && !authorization.allowedConnectorTypes) {
                  evseIds.add(evseIdAttribute.evse?.id as number);
                } else if (!evseIdAllowed && authorization.allowedConnectorTypes) {
                  evseIds.delete(evseIdAttribute.evse?.id as number);
                }
              }
            }
            if (evseIds && evseIds.size === 0) {
              response = {
                idTokenInfo: {
                  status: AuthorizationStatusEnum.NotAtThisLocation,
                  groupIdToken: idTokenInfo.groupIdToken,
                  // TODO determine how/if to set personalMessage
                },
              } as OCPP2_response_types.AuthorizeResponse;
            } else {
              // TODO: Determine how to check for NotAtThisTime
              response.idTokenInfo = idTokenInfo;
              const evseId: number[] = [...(evseIds ? evseIds.values() : [])];
              if (evseId.length > 0) {
                response.idTokenInfo.evseId = [evseId.pop() as number, ...evseId];
              }
            }
          }
        }

        for (const authorizer of this._authorizers) {
          if (response.idTokenInfo.status !== AuthorizationStatusEnum.Accepted) {
            break;
          }
          const result: AuthorizationStatusEnumType = await authorizer.authorize(
            authorization,
            context,
          );
          response.idTokenInfo.status =
            OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(result);
        }

        // C17 - Prepaid card authorization (OCPP 2.1 only)
        if (
          authorization.isPrepaid &&
          response.idTokenInfo.status === AuthorizationStatusEnum.Accepted
        ) {
          if (authorization.prepaidBalance != null && authorization.prepaidBalance > 0) {
            // C17.FR.01: Prepaid token with positive balance
            response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
            this._logger.debug(
              `C17: Prepaid authorization accepted for idToken ${authorization.idToken} with balance ${authorization.prepaidBalance}`,
            );
          } else {
            // C17.FR.02: Prepaid token with zero or negative balance
            response.idTokenInfo.status =
              OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(
                AuthorizationStatusEnum.NoCredit,
              );
            response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
            this._logger.debug(
              `C17: Prepaid authorization rejected (NoCredit) for idToken ${authorization.idToken} with balance ${authorization.prepaidBalance}`,
            );
          }
        }
      } else {
        // Blocked, Expired, Invalid, NoCredit, Unknown
        response.idTokenInfo = idTokenInfo;
      }
    } else {
      // Status is Unknown if no authorization found
      const messageConfirmation = await this.sendCallResultWithMessage(message, response);
      this._logger.debug('Authorize 2.1 response sent:', messageConfirmation);
      return;
    }

    if (response.idTokenInfo.status === AuthorizationStatusEnum.Accepted) {
      const tariffEnabled: VariableAttribute[] =
        await this._deviceModelRepository.readAllByQuerystring(context.tenantId, {
          tenantId: context.tenantId,
          ocppConnectionName: message.context.ocppConnectionName,
          component_name: 'TariffCostCtrlr',
          variable_name: 'Enabled',
          variable_instance: 'Tariff',
          type: AttributeEnum.Actual,
        });

      if (tariffEnabled.length > 0 && Boolean(tariffEnabled[0].value)) {
        if (authorization.tariffId != null) {
          const tariff = await this._tariffRepository.readByKey(
            context.tenantId,
            authorization.tariffId,
          );
          if (tariff) {
            // I08.FR.09: CSMS SHALL NOT provide validFrom in AuthorizeResponse
            const { validFrom: _, ...tariffForResponse } =
              OCPP2_1_Mapper.TariffMapper.toTariffType(tariff);
            (response as OCPP2_1.AuthorizeResponse).tariff =
              tariffForResponse as OCPP2_1.TariffType;
          }
        }
      }
    }

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('Authorize 2.1 response sent:', messageConfirmation);
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.ReservationStatusUpdate)
  protected async _handleReservationStatusUpdate(
    message: IMessage<OCPP2_request_types.ReservationStatusUpdateRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('ReservationStatusUpdateRequest received:', message, props);

    try {
      const status = message.payload.reservationUpdateStatus as ReservationUpdateStatusEnumType;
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
      if (reservation) {
        if (
          status === ReservationUpdateStatusEnum.Expired ||
          status === ReservationUpdateStatusEnum.Removed
        ) {
          await this._reservationRepository.updateByKey(
            message.context.tenantId,
            {
              isActive: false,
            },
            reservation.databaseId.toString(),
          );
        }
      } else {
        throw new Error(`Reservation ${message.payload.reservationId} not found`);
      }
    } catch (error) {
      this._logger.error('Error reading reservation:', error);
    }

    // Create response
    const response: OCPP2_response_types.ReservationStatusUpdateResponse = {};

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('ReservationStatusUpdate response sent: ', messageConfirmation);
  }

  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.VatNumberValidation)
  protected async _handleVatNumberValidation(
    message: IMessage<OCPP2_1.VatNumberValidationRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('VatNumberValidation request received:', message, props);

    const request = message.payload;

    const company = this._vatProvider ? await this._vatProvider.getVat(request.vatNumber) : null;

    const response: OCPP2_1.VatNumberValidationResponse = {
      vatNumber: request.vatNumber,
      evseId: request.evseId,
      status: company
        ? OCPP2_1.GenericStatusEnumType.Accepted
        : OCPP2_1.GenericStatusEnumType.Rejected,
      company,
    };

    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('VatNumberValidation response sent: ', messageConfirmation);
  }

  /**
   * Handle OCPP 2.x responses
   */

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.RequestStartTransaction)
  protected async _handleRequestStartTransaction(
    message: IMessage<OCPP2_response_types.RequestStartTransactionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('RequestStartTransactionResponse received:', message, props);
    if (message.payload.status === RequestStartStopStatusEnum.Accepted) {
      // Start transaction with charging profile succeeds,
      // we need to update db entity with the latest data from charger
      const ocppConnectionName: string = message.context.ocppConnectionName;
      // 1. Clear all existing profiles: find existing active profiles and set them to isActive false
      await this._chargingProfileRepository.updateAllByQuery(
        message.context.tenantId,
        {
          isActive: false,
        },
        {
          where: {
            ocppConnectionName: ocppConnectionName,
            isActive: true,
            chargingLimitSource: ChargingLimitSourceEnum.CSO,
            chargingProfilePurpose: ChargingProfilePurposeEnum.TxProfile,
          },
          returning: false,
        },
      );
      // 2. Request charging profiles to get the latest data (if configured)
      if (this._config.modules.evdriver.enableGetChargingProfilesOnStartTransaction !== false) {
        await this.sendCall(
          ocppConnectionName,
          message.context.tenantId,
          message.protocol,
          OCPP_CallAction.GetChargingProfiles,
          {
            requestId: await this._idGenerator.generateRequestId(
              message.context.tenantId,
              message.context.ocppConnectionName,
              ChargingStationSequenceTypeEnum.getChargingProfiles,
            ),
            chargingProfile: {
              chargingProfilePurpose: ChargingProfilePurposeEnum.TxProfile,
              chargingLimitSource: [ChargingLimitSourceEnum.CSO],
            } as OCPP2_common_types.ChargingProfileCriterionType,
          } as OCPP2_request_types.GetChargingProfilesRequest,
        );
      } else {
        this._logger.info(
          `Skipping GetChargingProfiles after RequestStartTransaction for station ${ocppConnectionName} (disabled by enableGetChargingProfilesOnStartTransaction configuration)`,
        );
      }
    } else {
      this._logger.error(`RequestStartTransaction failed: ${JSON.stringify(message.payload)}`);
      await this._handleStartRejectionResponse(message.context.ocppConnectionName, 'Charger rejected RequestStartTransaction');
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.RequestStopTransaction)
  protected async _handleRequestStopTransaction(
    message: IMessage<OCPP2_response_types.RequestStopTransactionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('RequestStopTransactionResponse received:', message, props);
    if (message.payload.status !== RequestStartStopStatusEnum.Accepted) {
      this._logger.error(`RequestStopTransaction failed: ${JSON.stringify(message.payload)}`);
      await this._handleStopRejectionResponse(message.context.ocppConnectionName, 'Charger rejected RequestStopTransaction');
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.CancelReservation)
  protected async _handleCancelReservation(
    message: IMessage<OCPP2_response_types.CancelReservationResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('CancelReservationResponse received:', message, props);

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
        {
          isActive: message.payload.status === CancelReservationStatusEnum.Rejected,
        },
        request.message[3].reservationId,
      );
    } else {
      this._logger.error(
        `Update reservation failed. ReservationId not found by CorrelationId ${message.context.correlationId}.`,
      );
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.ReserveNow)
  protected async _handleReserveNow(
    message: IMessage<OCPP2_response_types.ReserveNowResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('ReserveNowResponse received:', message, props);

    const request = await this._ocppMessageRepository.readOnlyOneByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        correlationId: message.context.correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (request) {
      const status = message.payload.status as ReserveNowStatusEnumType;
      await this._reservationRepository.updateByKey(
        message.context.tenantId,
        {
          reserveStatus: status,
          isActive: status === ReserveNowStatusEnum.Accepted,
        },
        request.message[3].id,
      );
    } else {
      this._logger.error(
        `Update reservation failed. ReservationId not found by CorrelationId ${message.context.correlationId}.`,
      );
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.UnlockConnector)
  protected async _handleUnlockConnector(
    message: IMessage<OCPP2_response_types.UnlockConnectorResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('UnlockConnectorResponse received:', message, props);
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.ClearCache)
  protected async _handleClearCache(
    message: IMessage<OCPP2_response_types.ClearCacheResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('ClearCacheResponse received:', message, props);
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.SendLocalList)
  protected async _handleSendLocalList(
    message: IMessage<OCPP2_response_types.SendLocalListResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('SendLocalListResponse received:', message, props);

    const ocppConnectionName = message.context.ocppConnectionName;

    const sendLocalListRequest =
      await this._localAuthListRepository.getSendLocalListRequestByStationIdAndCorrelationId(
        message.context.tenantId,
        ocppConnectionName,
        message.context.correlationId,
      );

    if (!sendLocalListRequest) {
      this._logger.error(
        `Unable to process SendLocalListResponse. SendLocalListRequest not found for StationId ${ocppConnectionName} by CorrelationId ${message.context.correlationId}.`,
      );
      return;
    }

    const sendLocalListResponse = message.payload;

    switch (sendLocalListResponse.status) {
      case SendLocalListStatusEnum.Accepted:
        await this._localAuthListRepository.createOrUpdateLocalListVersionFromStationIdAndSendLocalList(
          message.context.tenantId,
          ocppConnectionName,
          sendLocalListRequest,
        );
        break;
      case SendLocalListStatusEnum.Failed:
        // TODO: Surface alert for upstream handling
        this._logger.error(
          `SendLocalListRequest failed for StationId ${ocppConnectionName}: ${message.context.correlationId}, ${JSON.stringify(sendLocalListRequest)}.`,
        );
        break;
      case SendLocalListStatusEnum.VersionMismatch: {
        this._logger.error(
          `SendLocalListRequest version mismatch for StationId ${ocppConnectionName}: ${message.context.correlationId}, ${JSON.stringify(sendLocalListRequest)}.`,
        );
        this._logger.error(
          `Sending GetLocalListVersionRequest for StationId ${ocppConnectionName} due to SendLocalListRequest version mismatch.`,
        );
        const messageConfirmation = await this.sendCall(
          ocppConnectionName,
          message.context.tenantId,
          OCPPVersion.OCPP2_1,
          OCPP_CallAction.GetLocalListVersion,
          {} as OCPP2_request_types.GetLocalListVersionRequest,
        );
        if (!messageConfirmation.success) {
          this._logger.error(
            `Unable to send GetLocalListVersionRequest for StationId ${ocppConnectionName} due to SendLocalListRequest version mismatch.`,
            messageConfirmation,
          );
        }
        break;
      }
      default:
        this._logger.error(`Unknown SendLocalListStatusEnumType: ${message.payload.status}.`);
        break;
    }
  }

  @AsHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetLocalListVersion)
  protected async _handleGetLocalListVersion(
    message: IMessage<OCPP2_response_types.GetLocalListVersionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('GetLocalListVersionResponse received:', message, props);

    await this._localAuthListRepository.validateOrReplaceLocalListVersionForStation(
      message.context.tenantId,
      message.payload.versionNumber,
      message.context.ocppConnectionName,
    );
  }

  /**
   * C25: Handle NotifyWebPaymentStartedResponse from CS.
   *
   * CSMS sends NotifyWebPaymentStartedRequest to CS to lock the EVSE during the
   * web payment process (C25.FR.21). This handler processes the CS acknowledgment.
   */
  @AsHandler([OCPPVersion.OCPP2_1], OCPP_CallAction.NotifyWebPaymentStarted)
  protected async _handleNotifyWebPaymentStarted(
    message: IMessage<OCPP2_1.NotifyWebPaymentStartedResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('NotifyWebPaymentStartedResponse received:', message, props);
    this._logger.info(
      `NotifyWebPaymentStarted acknowledged by station ${message.context.ocppConnectionName} ` +
      `(correlationId=${message.context.correlationId})`,
    );
  }

  /**
   * Handle OCPP 1.6 responses
   */

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.RemoteStopTransaction)
  protected async _handleOcpp16RemoteStopTransaction(
    message: IMessage<OCPP1_6.RemoteStopTransactionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('RemoteStopTransactionResponse received:', message, props);
    if (message.payload.status !== OCPP1_6.RemoteStopTransactionResponseStatus.Accepted) {
      this._logger.error(
        `OCPP 1.6 RemoteStopTransaction rejected: ${JSON.stringify(message.payload)}`,
      );
      await this._handleStopRejectionResponse(message.context.ocppConnectionName, 'Charger rejected RemoteStopTransaction');
    }
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.Authorize)
  protected async _handleOCPP16Authorize(
    message: IMessage<OCPP1_6.AuthorizeRequest>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 16 Authorize received: ', message, props);
    const request: OCPP1_6.AuthorizeRequest = message.payload;
    const context: IMessageContext = message.context;

    // Default response: Invalid
    const response: OCPP1_6.AuthorizeResponse = {
      idTagInfo: {
        status: OCPP1_6.AuthorizeResponseStatus.Invalid,
      },
    };
    try {
      const authorizations = await this._authorizeRepository.readAllByQuerystring(
        context.tenantId,
        {
          idToken: request.idTag,
        },
      );
      if (!authorizations || authorizations.length === 0) {
        this._logger.warn(`Authorize.req for unknown idTag — rejecting`, { idTag: request.idTag });
        response.idTagInfo.status = OCPP1_6.AuthorizeResponseStatus.Invalid;
        await this.sendCallResultWithMessage(message, response);
        this._logger.debug('Authorize response sent:', response);
        return;
      }
      let authorization = authorizations.find((a) => a.status === AuthorizationStatusEnum.Accepted) || authorizations[0];

      if (!authorization.status || authorization.status === AuthorizationStatusEnum.Accepted) {
        response.idTagInfo.status = OCPP1_6.AuthorizeResponseStatus.Accepted;
        const cacheExpiryDateTime = authorization.cacheExpiryDateTime;
        const groupAuthorizationId = authorization.groupAuthorizationId;
        response.idTagInfo.expiryDate = cacheExpiryDateTime;
        if (groupAuthorizationId) {
          // Look up the referenced Authorization for parentIdTag
          const parentAuth = await this._authorizeRepository.readOnlyOneByQuery(
            message.context.tenantId,
            { where: { id: groupAuthorizationId } },
          );
          if (parentAuth) {
            response.idTagInfo.parentIdTag = parentAuth.idToken;
          }
        }
        if (cacheExpiryDateTime && new Date() > new Date(cacheExpiryDateTime)) {
          response.idTagInfo.status = OCPP1_6.AuthorizeResponseStatus.Expired;
        } else {
          // Apply authorizers
          let status: AuthorizationStatusEnumType = authorization.status || AuthorizationStatusEnum.Accepted;
          for (const authorizer of this._authorizers) {
            if (status !== AuthorizationStatusEnum.Accepted) {
              break;
            }
            status = await authorizer.authorize(authorization, context);
          }
          response.idTagInfo.status = OCPP1_6_Mapper.AuthorizationMapper.toIdTagInfoStatus(status);
        }
      } else {
        response.idTagInfo.status = OCPP1_6.AuthorizeResponseStatus.Accepted;
      }
    } catch (error) {
      // Log any unexpected errors
      this._logger.error(`Failed to retrieve authorization for idToken '${request.idTag}':`, error);
      // response remains "Invalid" by default
    }

    await this.sendCallResultWithMessage(message, response).then((messageConfirmation) => {
      this._logger.debug('Authorize response sent:', messageConfirmation);
    });
    return;
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.RemoteStartTransaction)
  protected async _handleRemoteStartTransaction(
    message: IMessage<OCPP1_6.RemoteStartTransactionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('RemoteStartTransactionResponse received:', message, props);

    const tenantId = message.context.tenantId;
    const ocppConnectionName: string = message.context.ocppConnectionName;

    if (message.payload.status === OCPP1_6.RemoteStartTransactionResponseStatus.Accepted) {
      const originalMessage = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
        where: {
          tenantId: tenantId,
          ocppConnectionName: ocppConnectionName,
          correlationId: message.context.correlationId,
          origin: MessageOrigin.ChargingStationManagementSystem,
        },
      });

      if (originalMessage) {
        const originalRequest = originalMessage.message[3] as OCPP1_6.RemoteStartTransactionRequest;

        if (originalRequest.chargingProfile) {
          const mapped = OCPP1_6_Mapper.ChargingProfileMapper.fromRemoteStartChargingProfile(
            originalRequest.chargingProfile,
          );

          await this._chargingProfileRepository.createOrUpdateChargingProfile(
            tenantId,
            mapped,
            ocppConnectionName,
            originalRequest.connectorId ?? null,
            ChargingLimitSourceEnum.CSO,
            true,
          );
        }
      } else {
        this._logger.error(
          `OCPP 1.6 RemoteStartTransaction accepted but original request not found by CorrelationId ${message.context.correlationId}.`,
        );
      }
    } else {
      this._logger.error(
        `OCPP 1.6 RemoteStartTransaction rejected: ${JSON.stringify(message.payload)}`,
      );
      await this._handleStartRejectionResponse(ocppConnectionName, 'Charger rejected RemoteStartTransaction');
    }
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.CancelReservation)
  protected async _handleOcpp16CancelReservation(
    message: IMessage<OCPP1_6.CancelReservationResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 1.6 CancelReservationResponse received:', message, props);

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
        {
          isActive: message.payload.status === OCPP1_6.CancelReservationResponseStatus.Rejected,
        },
        request.message[3].reservationId,
      );
    } else {
      this._logger.error(
        `Update reservation failed. ReservationId not found by CorrelationId ${message.context.correlationId}.`,
      );
    }
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ReserveNow)
  protected async _handleOcpp16ReserveNow(
    message: IMessage<OCPP1_6.ReserveNowResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 1.6 ReserveNowResponse received:', message, props);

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
        {
          reserveStatus: status as ReserveNowStatusEnumType,
          isActive: status === OCPP1_6.ReserveNowResponseStatus.Accepted,
        },
        request.message[3].reservationId,
      );
    } else {
      this._logger.error(
        `Update reservation failed. ReservationId not found by CorrelationId ${message.context.correlationId}.`,
      );
    }
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.UnlockConnector)
  protected async _handleOcpp16UnlockConnector(
    message: IMessage<OCPP1_6.UnlockConnectorResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 1.6 UnlockConnectorResponse received:', message, props);
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.SendLocalList)
  protected async _handleOcpp16SendLocalList(
    message: IMessage<OCPP1_6.SendLocalListResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 1.6 SendLocalListResponse received:', message, props);
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.GetLocalListVersion)
  protected async _handleOcpp16GetLocalListVersion(
    message: IMessage<OCPP1_6.GetLocalListVersionResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('OCPP 1.6 GetLocalListVersionResponse received:', message, props);
  }

  @AsHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ClearCache)
  protected async _handleOcpp16ClearCache(
    message: IMessage<OCPP1_6.ClearCacheResponse>,
    props?: HandlerProperties,
  ): Promise<void> {
    this._logger.debug('ClearCacheResponse received:', message, props);
  }

  /** Helper to process booking cancellation and wallet refund when charger hardware/simulator rejects start request */
  private async _handleStartRejectionResponse(ocppConnectionName: string, reason: string): Promise<void> {
    try {
      // 1. Find Charger record by ocppConnectionName, id, or ocppId to resolve all related IDs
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

      // 2. Find matching booking by chargerId or stationId in starting/active/confirmed/pending state
      const booking = await Booking.findOne({
        where: {
          [Op.or]: [
            { chargerId: { [Op.in]: searchIds } },
            { stationId: { [Op.in]: searchIds } },
          ],
          status: { [Op.in]: ['starting', 'active', 'confirmed', 'pending'] },
        },
        order: [['updatedAt', 'DESC']],
      });

      if (!booking) {
        this._logger.warn(`No pending/starting/active booking found for station ${ocppConnectionName} (searchIds: ${searchIds.join(', ')}) to reject.`);
        return;
      }

      const b = booking.toJSON ? booking.toJSON() : booking;
      const refundAmount = Math.round(Number(b.amountReserved || b.amount || 0) * 100) / 100;
      const sequelizeInstance = (Booking as any).sequelize;

      this._logger.info(`Processing start rejection for booking ${b.id} on station ${ocppConnectionName}. Refund amount: ${refundAmount}`);

      await sequelizeInstance.transaction(async (t: any) => {
        await booking.update(
          {
            status: 'cancelled',
            isLive: false,
            paymentStatus: refundAmount > 0 ? 'refunded' : b.paymentStatus,
          },
          { transaction: t }
        );

        if (refundAmount > 0 && b.userId && b.paymentStatus === 'completed') {
          await User.update(
            { walletBalance: literal(`"walletBalance" + ${refundAmount}`) },
            { where: { id: b.userId }, transaction: t }
          );

          await WalletTransaction.create({
            id: crypto.randomUUID(),
            userId: b.userId,
            type: 'credit',
            amount: refundAmount,
            description: 'Charging start failed refund',
            reference: String(b.id),
          }, { transaction: t });

          await Refund.create({
            id: crypto.randomUUID(),
            bookingId: b.id,
            userId: b.userId,
            amount: refundAmount,
            reason: `Charging start failed — ${reason}`,
            status: 'approved',
          }, { transaction: t });
        }
      });

      if (b.userId) {
        const pushMsg = `Charging Request Failed: ${reason}. Your booking has been cancelled and amount refunded to wallet.`;
        await EvNotification.create({
          id: crypto.randomUUID(),
          userId: b.userId,
          type: 'charging_start_failed',
          title: 'Charging Request Failed',
          message: pushMsg,
          isRead: false,
        }).catch((err) => this._logger.error('Failed to create EvNotification on start rejection:', err));

        await sendPushNotification(String(b.userId), {
          title: 'Charging Request Failed',
          body: pushMsg,
          data: {
            type: 'charging_start_failed',
            bookingId: String(b.id),
          },
        }).catch((err) => this._logger.error('Failed to send push notification on start rejection:', err));
      }

      liveSessionEmitter.emitSessionEnd({
        sessionId: String(b.id),
        endTime: new Date().toISOString(),
        finalEnergy: 0,
        status: 'cancelled',
      });

      this._logger.info(`Booking ${b.id} successfully cancelled and refunded due to hardware/simulator start rejection.`);
    } catch (error) {
      this._logger.error('Error handling start rejection response:', error);
    }
  }

  /** Helper to notify user when charger hardware/simulator rejects stop request */
  private async _handleStopRejectionResponse(ocppConnectionName: string, reason: string): Promise<void> {
    try {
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
        order: [['updatedAt', 'DESC']],
      });

      if (!booking) {
        this._logger.warn(`No active live booking found for station ${ocppConnectionName} (searchIds: ${searchIds.join(', ')}) to process stop rejection.`);
        return;
      }

      const b = booking.toJSON ? booking.toJSON() : booking;

      // Revert booking status back to active & isLive: true
      await booking.update({ status: 'active', isLive: true });

      if (b.userId) {
        const pushMsg = `Unable to Stop Charging: Charger declined the stop command (${reason}). Please retry or manually disconnect the cable.`;
        await EvNotification.create({
          id: crypto.randomUUID(),
          userId: b.userId,
          type: 'charging_stop_failed',
          title: 'Stop Charging Failed',
          message: pushMsg,
          isRead: false,
        }).catch((err) => this._logger.error('Failed to create EvNotification on stop rejection:', err));

        await sendPushNotification(String(b.userId), {
          title: 'Stop Charging Failed',
          body: pushMsg,
          data: {
            type: 'charging_stop_failed',
            bookingId: String(b.id),
          },
        }).catch((err) => this._logger.error('Failed to send push notification on stop rejection:', err));
      }

      this._logger.info(`Stop transaction rejection notified for booking ${b.id} on station ${ocppConnectionName}. Session remains active.`);
    } catch (error) {
      this._logger.error('Error handling stop rejection response:', error);
    }
  }
}
