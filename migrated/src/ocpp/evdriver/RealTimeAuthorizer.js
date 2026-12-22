import { AuthorizationStatusEnum, OidcTokenProvider } from '../base.js';

export class RealTimeAuthorizer {
  constructor(locationRepository, config, logger = console, authorizationRepository = null) {
    this._locationRepository = locationRepository;
    this._config = config;
    this._authorizationRepository = authorizationRepository;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'RealTimeAuthorizer' }) : logger;
    if (config?.oidcClient) {
      this._oidcTokenProvider = new OidcTokenProvider(config.oidcClient, this._logger);
    }
  }

  async authorize(authorization, context, evse, connector) {
    if (!authorization.realTimeAuthUrl) {
      return authorization.status;
    }
    if (!authorization.realTimeAuth || authorization.realTimeAuth === 'Allowed') {
      return authorization.status;
    }
    if (authorization.status !== AuthorizationStatusEnum.Accepted) {
      return authorization.status;
    }

    let evseId;
    let connectorId;
    let result = AuthorizationStatusEnum.Invalid;

    try {
      const chargingStation = await this._locationRepository.readChargingStationByStationId(
        context.tenantId,
        context.ocppConnectionName,
      );

      if (evse && connector) {
        evseId = evse.id;
        connectorId = connector.id;
      } else if (evse && !connector && evse.connectors?.length === 1) {
        evseId = evse.id;
        connectorId = evse.connectors[0].id;
      } else if (
        chargingStation?.evses?.length === 1 &&
        chargingStation.evses[0].connectors?.length === 1
      ) {
        evseId = chargingStation.evses[0].id;
        connectorId = chargingStation.evses[0].connectors[0].id;
      }

      if (evseId === undefined || connectorId === undefined) {
        this._logger.error?.(
          `Cannot determine evseId and connectorId for Realtime Auth of authorization ${authorization.id}`,
        );
        return authorization.status;
      }

      if (authorization.realTimeAuthLastAttempt) {
        const last = authorization.realTimeAuthLastAttempt;
        if (
          context.ocppConnectionName === last.ocppConnectionName &&
          connectorId === last.connectorId
        ) {
          const timeout =
            authorization.realTimeAuthTimeout ?? this._config.realTimeAuthDefaultTimeoutSeconds ?? 15;
          const diffInSeconds = (Date.now() - new Date(last.timestamp).getTime()) / 1000;
          if (diffInSeconds < timeout) {
            return last.result;
          }
        }
      }

      const payload = {
        tenantPartnerId: authorization.tenantPartnerId,
        idToken: authorization.idToken,
        idTokenType: authorization.idTokenType,
        locationId: chargingStation?.locationId?.toString(),
        ocppConnectionName: context.ocppConnectionName,
        evseId,
        connectorId,
      };

      const headers = { 'Content-Type': 'application/json' };
      if (this._oidcTokenProvider) {
        try {
          headers.Authorization = `Bearer ${await this._oidcTokenProvider.getToken()}`;
        } catch (error) {
          this._logger.error?.('Failed to get OIDC token:', error);
          return AuthorizationStatusEnum.Invalid;
        }
      }

      const response = await fetch(authorization.realTimeAuthUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const realTimeAuth = await response.json();
      if (realTimeAuth?.data) {
        switch (realTimeAuth.data.allowed) {
          case 'ALLOWED':
            result = AuthorizationStatusEnum.Accepted;
            break;
          case 'BLOCKED':
            result = AuthorizationStatusEnum.Blocked;
            break;
          case 'EXPIRED':
            result = AuthorizationStatusEnum.Expired;
            break;
          case 'NO_CREDIT':
            result = AuthorizationStatusEnum.NoCredit;
            break;
          case 'NOT_ALLOWED':
            result = AuthorizationStatusEnum.NotAtThisLocation;
            break;
          default:
            result = AuthorizationStatusEnum.Unknown;
        }
      } else {
        result = AuthorizationStatusEnum.Unknown;
      }
    } catch (error) {
      this._logger.error?.(`Real-Time Auth failed: ${error}`);
      if (authorization.realTimeAuth === 'AllowedOffline') {
        result = AuthorizationStatusEnum.Accepted;
      }
    }

    const lastAttempt = {
      timestamp: new Date().toISOString(),
      result,
      ocppConnectionName: context.ocppConnectionName,
      evseId,
      connectorId,
    };
    authorization.realTimeAuthLastAttempt = lastAttempt;
    if (this._authorizationRepository && authorization.id) {
      this._authorizationRepository
        .updateByKey(context.tenantId, { realTimeAuthLastAttempt: lastAttempt }, authorization.id)
        .catch(() => {});
    }
    return result;
  }
}
