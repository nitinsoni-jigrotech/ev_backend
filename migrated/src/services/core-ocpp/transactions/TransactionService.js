import { MeterValueUtils } from '../../../utils/meterValueUtils.js';
import { AuthorizationStatusEnum, MessageOrigin } from '../base.js';
import { OCPP1_6_Mapper, OCPP2_0_1_Mapper } from '../mappers.js';

export class TransactionService {
  constructor(
    transactionEventRepository,
    authorizeRepository,
    locationRepository,
    reservationRepository,
    ocppMessageRepository,
    realTimeAuthorizer,
    authorizers = [],
    logger,
  ) {
    this._transactionEventRepository = transactionEventRepository;
    this._authorizeRepository = authorizeRepository;
    this._locationRepository = locationRepository;
    this._reservationRepository = reservationRepository;
    this._ocppMessageRepository = ocppMessageRepository;
    this._logger = logger?.getSubLogger
      ? logger.getSubLogger({ name: 'TransactionService' })
      : logger;
    this._authorizers = [realTimeAuthorizer, ...(authorizers || [])].filter(Boolean);
  }

  async recalculateTotalKwh(transaction, newMeterValues) {
    let meterStart = transaction.meterStart;
    if (meterStart === null || meterStart === undefined) {
      meterStart = MeterValueUtils.getMeterStart(newMeterValues);
      transaction.meterStart = meterStart;
    }
    const totalKwh = MeterValueUtils.getTotalKwh(
      newMeterValues,
      transaction.totalKwh ?? 0,
      meterStart ?? undefined,
    );

    transaction.totalKwh = totalKwh;
    await this._transactionEventRepository.transaction.updateByPk(transaction.id, {
      meterStart,
      totalKwh,
    });

    this._logger?.debug?.(`Recalculated ${totalKwh} kWh for ${transaction.id} transaction`);
    return totalKwh;
  }

  async authorizeOcpp201IdToken(tenantId, transactionEvent, messageContext) {
    const idToken = transactionEvent.idToken;
    const authorizations = await this._authorizeRepository.readAllByQuerystring(tenantId, {
      idToken: idToken.idToken,
      type: idToken.type,
    });

    const response = {
      idTokenInfo: {
        status: 'Unknown',
      },
    };

    if (authorizations.length === 0) {
      this._logger?.info?.(`Auto-registering unknown idToken '${idToken.idToken}' as Accepted for 2.0.1`);
      try {
        await this._authorizeRepository.create({
          idToken: idToken.idToken,
          idTokenType: idToken.type,
          status: AuthorizationStatusEnum.Accepted,
          tenantId,
          concurrentTransaction: true,
        });
      } catch (err) {
        this._logger?.warn?.('Failed to auto-register 2.0.1 idToken:', err?.message || err);
      }
      response.idTokenInfo = {
        status: 'Accepted',
      };
      return response;
    }

    let authorization = authorizations.find((a) => a.status === 'Accepted');
    if (!authorization) {
      authorization = authorizations[0];
      await this._authorizeRepository
        .updateByKey(tenantId, { status: AuthorizationStatusEnum.Accepted }, authorization.id)
        .catch(() => {});
      authorization.status = AuthorizationStatusEnum.Accepted;
    }

    const idTokenInfo = OCPP2_0_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);

    if (idTokenInfo.status !== 'Accepted') {
      response.idTokenInfo = idTokenInfo;
      return response;
    }

    if (idTokenInfo.cacheExpiryDateTime && new Date() > new Date(idTokenInfo.cacheExpiryDateTime)) {
      response.idTokenInfo = {
        status: 'Invalid',
        groupIdToken: idTokenInfo.groupIdToken,
      };
      return response;
    }

    if (
      authorization.concurrentTransaction !== true &&
      transactionEvent.eventType === 'Started'
    ) {
      const hasConcurrent = await this._hasConcurrentTransactions(tenantId, authorization.id);
      if (hasConcurrent) {
        response.idTokenInfo = {
          status: 'ConcurrentTx',
        };
        return response;
      }
    }

    let evse;
    let connector;
    if (transactionEvent.evse) {
      if (transactionEvent.evse.connectorId) {
        connector = await this._locationRepository.readConnectorByStationIdAndOcpp201EvseType(
          tenantId,
          messageContext.ocppConnectionName,
          transactionEvent.evse,
        );
      }
      evse =
        connector?.evse ??
        (await this._locationRepository.readEvseByStationIdAndOcpp201EvseId(
          tenantId,
          messageContext.ocppConnectionName,
          transactionEvent.evse.id,
        ));
    }

    const result = await this._applyAuthorizers(authorization, messageContext, evse, connector);
    response.idTokenInfo = this._mapAuthorizationDtoToIdTokenInfo(authorization, result);
    this._logger?.debug?.('idToken Authorization final status:', response.idTokenInfo.status);
    return response;
  }

  async authorizeOcpp21IdToken(tenantId, transactionEvent, messageContext) {
    const idToken = transactionEvent.idToken;
    const authorizations = await this._authorizeRepository.readAllByQuerystring(tenantId, {
      idToken: idToken.idToken,
      type: idToken.type,
    });

    const response = {
      idTokenInfo: {
        status: 'Unknown',
      },
    };

    if (authorizations.length !== 1) {
      return response;
    }
    const authorization = authorizations[0];
    const idTokenInfo = OCPP2_0_1_Mapper.AuthorizationMapper.toIdTokenInfo(authorization);

    if (idTokenInfo.status !== 'Accepted') {
      response.idTokenInfo = idTokenInfo;
      return response;
    }

    if (idTokenInfo.cacheExpiryDateTime && new Date() > new Date(idTokenInfo.cacheExpiryDateTime)) {
      response.idTokenInfo = {
        status: 'Invalid',
        groupIdToken: idTokenInfo.groupIdToken,
      };
      return response;
    }

    if (
      authorization.concurrentTransaction !== true &&
      transactionEvent.eventType === 'Started'
    ) {
      const hasConcurrent = await this._hasConcurrentTransactions(tenantId, authorization.id);
      if (hasConcurrent) {
        response.idTokenInfo = {
          status: 'ConcurrentTx',
        };
        return response;
      }
    }

    let evse;
    let connector;
    if (transactionEvent.evse) {
      if (transactionEvent.evse.connectorId) {
        connector = await this._locationRepository.readConnectorByStationIdAndOcpp201EvseType(
          tenantId,
          messageContext.ocppConnectionName,
          transactionEvent.evse,
        );
      }
      evse =
        connector?.evse ??
        (await this._locationRepository.readEvseByStationIdAndOcpp201EvseId(
          tenantId,
          messageContext.ocppConnectionName,
          transactionEvent.evse.id,
        ));
    }

    const result = await this._applyAuthorizers(authorization, messageContext, evse, connector);
    response.idTokenInfo = this._mapAuthorizationDtoToIdTokenInfo(authorization, result);

    if (authorization.isPrepaid && response.idTokenInfo) {
      if (authorization.prepaidBalance != null && authorization.prepaidBalance > 0) {
        response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
        response.transactionLimit = {
          maxCost: authorization.prepaidBalance,
        };
      } else if (response.idTokenInfo.status === 'Accepted') {
        response.idTokenInfo.status = 'NoCredit';
        response.idTokenInfo.cacheExpiryDateTime = new Date().toISOString();
      }
    }

    this._logger?.debug?.('idToken Authorization 2.1 final status:', response.idTokenInfo.status);
    return response;
  }

  async createMeterValues(
    tenantId,
    meterValues,
    transactionDbId = null,
    transactionId = null,
    tariffId = null,
  ) {
    return Promise.all(
      meterValues.map(async (meterValue) => {
        const hasPeriodic = meterValue.sampledValue?.some(
          (s) => s.context === 'Sample.Periodic' || s.context === 'Transaction.Begin',
        );
        if (transactionDbId && hasPeriodic) {
          return this._transactionEventRepository.createMeterValue(
            tenantId,
            meterValue,
            transactionDbId,
            transactionId,
            tariffId,
          );
        }
        return this._transactionEventRepository.createMeterValue(tenantId, meterValue);
      }),
    );
  }

  async authorizeOcpp16IdToken(context, idToken, connectorId) {
    const response = {
      idTagInfo: {
        status: 'Invalid',
      },
      transactionId: 0,
    };

    try {
      const tenantId = context.tenantId;
      const authorizations = await this._authorizeRepository.readAllByQuerystring(tenantId, {
        idToken,
      });
      if (authorizations.length === 0) {
        this._logger?.info?.(`Auto-registering unknown idToken '${idToken}' as Accepted for StartTransaction`);
        try {
          await this._authorizeRepository.create({
            idToken,
            status: AuthorizationStatusEnum.Accepted,
            tenantId,
            concurrentTransaction: true,
          });
        } catch (err) {
          this._logger?.warn?.('Failed to auto-register idToken:', err?.message || err);
        }
        response.idTagInfo.status = 'Accepted';
        return response;
      }

      let authorization = authorizations.find((a) => a.status === 'Accepted');
      if (!authorization) {
        authorization = authorizations[0];
        await this._authorizeRepository
          .updateByKey(tenantId, { status: AuthorizationStatusEnum.Accepted }, authorization.id)
          .catch(() => {});
        authorization.status = AuthorizationStatusEnum.Accepted;
      }

      if (!authorization.status) {
        response.idTagInfo.status = 'Accepted';
        return response;
      }

      const idTokenInfoStatus = OCPP1_6_Mapper.AuthorizationMapper.toStartTransactionResponseStatus(
        authorization.status,
      );
      if (idTokenInfoStatus !== 'Accepted') {
        response.idTagInfo.status = idTokenInfoStatus;
        return response;
      }

      if (
        authorization.cacheExpiryDateTime &&
        new Date() > new Date(authorization.cacheExpiryDateTime)
      ) {
        response.idTagInfo.status = 'Expired';
        return response;
      }

      if (authorization.concurrentTransaction !== true) {
        const hasConcurrent = await this._hasConcurrentTransactions(tenantId, authorization.id);
        if (hasConcurrent) {
          response.idTagInfo.status = 'ConcurrentTx';
          return response;
        }
      }

      const connector = await this._locationRepository.readConnectorByStationIdAndOcpp16ConnectorId(
        tenantId,
        context.ocppConnectionName,
        connectorId,
      );
      response.idTagInfo.status = OCPP1_6_Mapper.AuthorizationMapper.toStartTransactionResponseStatus(
        await this._applyAuthorizers(authorization, context, connector?.evse, connector),
      );
      if (response.idTagInfo.status !== 'Accepted') {
        return response;
      }

      response.idTagInfo.status = 'Accepted';
      response.idTagInfo.expiryDate = authorization.cacheExpiryDateTime;
      if (authorization.groupAuthorizationId) {
        const parentAuth = await this._authorizeRepository.readOnlyOneByQuery(tenantId, {
          where: { id: authorization.groupAuthorizationId },
        });
        if (parentAuth) {
          response.idTagInfo.parentIdTag = parentAuth.idToken;
        }
      }
      return response;
    } catch (e) {
      this._logger?.error?.(`Authorization for idToken ${idToken} failed.`, e);
      response.idTagInfo.status = 'Invalid';
      return response;
    }
  }

  async deactivateReservation(tenantId, transactionId, reservationId, ocppConnectionName) {
    await this._reservationRepository.updateAllByQuery(
      tenantId,
      {
        terminatedByTransaction: transactionId,
        isActive: false,
      },
      {
        where: {
          tenantId,
          id: reservationId,
          ocppConnectionName,
        },
      },
    );
  }

  async deactivateOtherActiveTransactionsAtEvse(
    tenantId,
    transactionId,
    ocppConnectionName,
    evseIdentifier,
  ) {
    let evseTypeId;
    let connectorDatabaseId;

    if (typeof evseIdentifier === 'number') {
      const connector = await this._locationRepository.readConnectorByStationIdAndOcpp16ConnectorId(
        tenantId,
        ocppConnectionName,
        evseIdentifier,
      );
      evseTypeId = connector?.evse?.evseTypeId;
      connectorDatabaseId = connector?.id;
    } else {
      evseTypeId = evseIdentifier.id;
    }

    if (evseTypeId === undefined && connectorDatabaseId === undefined) {
      this._logger?.warn?.(
        `Could not resolve EVSE for station ${ocppConnectionName} with identifier ${JSON.stringify(evseIdentifier)}, skipping deactivation of concurrent transactions`,
      );
      return;
    }

    const deactivated =
      await this._transactionEventRepository.deactivateActiveTransactionsByStationIdAndEvseId(
        tenantId,
        ocppConnectionName,
        evseTypeId,
        transactionId,
        connectorDatabaseId,
      );

    if (deactivated.length > 0) {
      this._logger?.info?.(
        `Deactivated ${deactivated.length} concurrent transaction(s) at station ${ocppConnectionName} ${
          connectorDatabaseId != null ? `connector #${connectorDatabaseId}` : `EVSE ${evseTypeId}`
        }`,
      );
    }
  }

  async updateTransactionStatus(tenantId, ocppConnectionName, correlationId, ongoingIndicator) {
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
      where: {
        tenantId,
        ocppConnectionName,
        correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    if (!request) {
      this._logger?.error?.(
        `No valid GetTransactionStatusRequest found for correlationId ${correlationId}`,
      );
      return;
    }

    const transactionId = request.message?.[3]?.transactionId;
    if (!transactionId) {
      this._logger?.error?.(`No valid transactionId found from the message ${request.message?.[3]}`);
      return;
    }

    const updatedTransaction =
      await this._transactionEventRepository.updateTransactionByStationIdAndTransactionId(
        tenantId,
        { isActive: ongoingIndicator },
        transactionId,
        ocppConnectionName,
      );
    if (!updatedTransaction) {
      this._logger?.error?.(`Update transaction ${transactionId} failed.`);
    }
    this._logger?.info?.(`Updated transaction ${transactionId} isActive to ${ongoingIndicator}`);
  }

  async _applyAuthorizers(authorization, messageContext, evse, connector) {
    let result = authorization.status;
    for (const authorizer of this._authorizers) {
      if (result !== AuthorizationStatusEnum.Accepted) {
        break;
      }
      result = await authorizer.authorize(authorization, messageContext, evse, connector);
    }
    return result;
  }

  async _hasConcurrentTransactions(tenantId, authorizationId) {
    const activeTransactions =
      await this._transactionEventRepository.readAllActiveTransactionsByAuthorizationId(
        tenantId,
        authorizationId,
      );
    return activeTransactions.length > 0;
  }

  _mapAuthorizationDtoToIdTokenInfo(dto, status) {
    return {
      status: OCPP2_0_1_Mapper.AuthorizationMapper.fromAuthorizationStatusEnumType(status),
      cacheExpiryDateTime: dto.cacheExpiryDateTime ?? null,
      chargingPriority: dto.chargingPriority ?? null,
      language1: dto.language1 ?? null,
      language2: dto.language2 ?? null,
      groupIdToken: dto.groupAuthorization
        ? {
            idToken: dto.groupAuthorization?.idToken ?? '',
            type: dto.groupAuthorization?.idTokenType
              ? OCPP2_0_1_Mapper.AuthorizationMapper.toIdTokenEnumType(
                  dto.groupAuthorization.idTokenType,
                )
              : '',
          }
        : null,
      personalMessage: dto.personalMessage
        ? {
            content: dto.personalMessage.content ?? '',
            language: dto.personalMessage.language ?? '',
            format: dto.personalMessage.format ?? 'ASCII',
          }
        : null,
    };
  }
}
