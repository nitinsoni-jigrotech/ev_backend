import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_TENANT_ID,
  HUBJECT_DEFAULT_BASEURL,
  HUBJECT_DEFAULT_CLIENTID,
  HUBJECT_DEFAULT_CLIENTSECRET,
  HUBJECT_DEFAULT_TOKENURL,
  OCPP_CallAction,
  OCPP_VERSION_LIST,
  RegistrationStatusEnum,
} from './constants.js';
import { defineConfig } from './defineConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_LEVEL_MAP = {
  silly: 0,
  trace: 1,
  debug: 2,
  info: 3,
  warn: 4,
  warning: 4,
  error: 5,
  fatal: 6,
};

function parseConfiguredLogLevel(raw, fallback = 2) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed in LOG_LEVEL_MAP) return LOG_LEVEL_MAP[trimmed];
  const num = Number(trimmed);
  if (Number.isFinite(num)) return Math.min(6, Math.max(0, Math.trunc(num)));
  return fallback;
}

export function createDefaultConfig(env = process.env) {
  const isProd = env.NODE_ENV === 'production' || env.APP_ENV === 'production';
  const amqpUrl = env.AMQP_URL || 'amqp://guest:guest@localhost:5672/ev_cms';
  const amqpExchange = env.AMQP_EXCHANGE || 'ev_cms';

  return defineConfig(
    {
      env: isProd ? 'production' : 'development',
      centralSystem: {
        host: env.HOST || '::',
        port: env.PORT ? parseInt(env.PORT, 10) : 8080,
      },
      modules: {
        certificates: {
          endpointPrefix: '/certificates',
          responses: [
            OCPP_CallAction.CertificateSigned,
            OCPP_CallAction.DeleteCertificate,
            OCPP_CallAction.GetInstalledCertificateIds,
            OCPP_CallAction.InstallCertificate,
          ],
          requests: [
            OCPP_CallAction.Get15118EVCertificate,
            OCPP_CallAction.GetCertificateStatus,
            OCPP_CallAction.SignCertificate,
          ],
        },
        configuration: {
          responses: [
            OCPP_CallAction.ChangeAvailability,
            OCPP_CallAction.ClearDisplayMessage,
            OCPP_CallAction.DataTransfer,
            OCPP_CallAction.GetDisplayMessages,
            OCPP_CallAction.PublishFirmware,
            OCPP_CallAction.Reset,
            OCPP_CallAction.SetDisplayMessage,
            OCPP_CallAction.SetNetworkProfile,
            OCPP_CallAction.TriggerMessage,
            OCPP_CallAction.UnpublishFirmware,
            OCPP_CallAction.UpdateFirmware,
            OCPP_CallAction.SignedUpdateFirmware,
            OCPP_CallAction.ChangeConfiguration,
            OCPP_CallAction.GetConfiguration,
          ],
          requests: [
            OCPP_CallAction.BootNotification,
            OCPP_CallAction.DataTransfer,
            OCPP_CallAction.FirmwareStatusNotification,
            OCPP_CallAction.Heartbeat,
            OCPP_CallAction.NotifyDisplayMessages,
            OCPP_CallAction.PublishFirmwareStatusNotification,
          ],
          heartbeatInterval: 60,
          bootRetryInterval: 15,
          ocpp2_0_1: {
            unknownChargerStatus: RegistrationStatusEnum.Accepted,
            getBaseReportOnPending: true,
            bootWithRejectedVariables: true,
            autoAccept: true,
          },
          ocpp1_6: {
            unknownChargerStatus: RegistrationStatusEnum.Accepted,
          },
          endpointPrefix: '/configuration',
        },
        evdriver: {
          endpointPrefix: '/evdriver',
          enableGetChargingProfilesOnStartTransaction: false,
          responses: [
            OCPP_CallAction.CancelReservation,
            OCPP_CallAction.ClearCache,
            OCPP_CallAction.GetLocalListVersion,
            OCPP_CallAction.RequestStartTransaction,
            OCPP_CallAction.RequestStopTransaction,
            OCPP_CallAction.ReserveNow,
            OCPP_CallAction.SendLocalList,
            OCPP_CallAction.UnlockConnector,
            OCPP_CallAction.RemoteStopTransaction,
            OCPP_CallAction.RemoteStartTransaction,
            OCPP_CallAction.NotifyWebPaymentStarted,
          ],
          requests: [
            OCPP_CallAction.Authorize,
            OCPP_CallAction.ReservationStatusUpdate,
            OCPP_CallAction.VatNumberValidation,
          ],
        },
        monitoring: {
          endpointPrefix: '/monitoring',
          responses: [
            OCPP_CallAction.ClearVariableMonitoring,
            OCPP_CallAction.GetVariables,
            OCPP_CallAction.SetMonitoringBase,
            OCPP_CallAction.SetMonitoringLevel,
            OCPP_CallAction.GetMonitoringReport,
            OCPP_CallAction.SetVariableMonitoring,
            OCPP_CallAction.SetVariables,
          ],
          requests: [OCPP_CallAction.NotifyEvent],
        },
        reporting: {
          endpointPrefix: '/reporting',
          responses: [
            OCPP_CallAction.CustomerInformation,
            OCPP_CallAction.GetLog,
            OCPP_CallAction.GetReport,
            OCPP_CallAction.GetBaseReport,
            OCPP_CallAction.GetMonitoringReport,
            OCPP_CallAction.GetDiagnostics,
          ],
          requests: [
            OCPP_CallAction.LogStatusNotification,
            OCPP_CallAction.NotifyCustomerInformation,
            OCPP_CallAction.NotifyReport,
            OCPP_CallAction.SecurityEventNotification,
            OCPP_CallAction.NotifyMonitoringReport,
            OCPP_CallAction.DiagnosticsStatusNotification,
          ],
        },
        smartcharging: {
          endpointPrefix: '/smartcharging',
          responses: [
            OCPP_CallAction.ClearChargingProfile,
            OCPP_CallAction.GetChargingProfiles,
            OCPP_CallAction.GetCompositeSchedule,
            OCPP_CallAction.SetChargingProfile,
          ],
          requests: [
            OCPP_CallAction.ClearedChargingLimit,
            OCPP_CallAction.NotifyChargingLimit,
            OCPP_CallAction.NotifyEVChargingNeeds,
            OCPP_CallAction.NotifyEVChargingSchedule,
            OCPP_CallAction.ReportChargingProfiles,
          ],
        },
        tenant: {
          endpointPrefix: '/tenant',
          responses: [],
          requests: [],
        },
        transactions: {
          endpointPrefix: '/transactions',
          costUpdatedInterval: 60,
          responses: [
            OCPP_CallAction.CostUpdated,
            OCPP_CallAction.GetTransactionStatus,
            OCPP_CallAction.SetDefaultTariff,
          ],
          requests: [
            OCPP_CallAction.MeterValues,
            OCPP_CallAction.StatusNotification,
            OCPP_CallAction.TransactionEvent,
            OCPP_CallAction.MeterValues,
            OCPP_CallAction.StartTransaction,
            OCPP_CallAction.StopTransaction,
            OCPP_CallAction.NotifySettlement,
          ],
        },
      },
      util: {
        cache: env.REDIS_URL
          ? { redis: { url: env.REDIS_URL } }
          : env.REDIS_HOST
            ? {
                redis: {
                  host: env.REDIS_HOST,
                  port: Number(env.REDIS_PORT || 6379),
                  ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
                },
              }
            : { memory: true },
        messageBroker: {
          amqp: {
            url: amqpUrl,
            exchange: amqpExchange,
            instanceIdentifier: env.INSTANCE_IDENTIFIER,
          },
        },
        authProvider: {
          oidc: {
            jwksUri: env.OIDC_JWKS_URI || 'http://localhost',
            issuer: env.OIDC_ISSUER || 'http://localhost',
            audience: env.OIDC_AUDIENCE || 'http://localhost',
            rateLimit: true,
            cacheTime: 3600000,
          },
          localByPass: env.AUTH_LOCAL_BYPASS === 'true',
        },
        swagger:
          env.SWAGGER_ENABLED === 'false'
            ? undefined
            : {
                path: env.SWAGGER_PATH || '/docs',
                logoPath: path.resolve(__dirname, '../assets/logo.png'),
                exposeData: true,
                exposeMessage: true,
              },
        networkConnection: {
          websocketServers: buildWebsocketServers(env),
        },
        certificateAuthority: {
          v2gCA: {
            name: 'hubject',
            hubject: {
              baseUrl: env.HUBJECT_BASE_URL || HUBJECT_DEFAULT_BASEURL,
              tokenUrl: env.HUBJECT_TOKEN_URL || HUBJECT_DEFAULT_TOKENURL,
              clientId: env.HUBJECT_CLIENT_ID || HUBJECT_DEFAULT_CLIENTID,
              clientSecret: env.HUBJECT_CLIENT_SECRET || HUBJECT_DEFAULT_CLIENTSECRET,
            },
          },
          chargingStationCA: {
            name: 'acme',
            acme: {
              env: env.ACME_ENV === 'production' ? 'production' : 'staging',
              accountKeyFilePath:
                env.ACME_ACCOUNT_KEY_PATH ||
                path.resolve(__dirname, '../assets/certificates/acme_account_key.pem'),
              email: env.ACME_EMAIL || 'test@citrineos.com',
            },
          },
        },
      },
      logLevel: parseConfiguredLogLevel(env.LOG_LEVEL, 2),
      maxCallLengthSeconds: 30,
      maxCachingSeconds: 30,
      maxReconnectDelay: 30,
      shutdownGracePeriodSeconds: 30,
      ocpiServer: {
        host: '0.0.0.0',
        port: env.OCPI_PORT ? Number(env.OCPI_PORT) : 8085,
      },
      userPreferences: {},
      realTimeAuthDefaultTimeoutSeconds: 15,
      notReadyThresholdSeconds: 60,
    },
    env,
  );
}

function buildWebsocketServers(env) {
  const servers = [
    {
      id: '0',
      securityProfile: 0,
      allowUnknownChargingStations: true,
      ignoreAuthenticationHeaders: false,
      pingInterval: 60,
      host: '0.0.0.0',
      port: env.WS_PORT_0 ? Number(env.WS_PORT_0) : 8081,
      protocols: OCPP_VERSION_LIST,
      tenantId: DEFAULT_TENANT_ID,
      dynamicTenantResolution: false,
    },
    {
      id: '1',
      securityProfile: 1,
      allowUnknownChargingStations: false,
      ignoreAuthenticationHeaders: false,
      pingInterval: 60,
      host: '0.0.0.0',
      port: env.WS_PORT_1 ? Number(env.WS_PORT_1) : 8082,
      protocols: OCPP_VERSION_LIST,
      tenantId: DEFAULT_TENANT_ID,
      dynamicTenantResolution: false,
    },
  ];

  // Optional TLS/mTLS WebSocket servers (ports 8443 / 8444) when certs are configured
  if (env.WS_TLS_ENABLED === 'true' && env.WS_TLS_KEY_PATH && env.WS_TLS_CERT_CHAIN_PATH) {
    servers.push({
      id: '2',
      securityProfile: 2,
      allowUnknownChargingStations: false,
      ignoreAuthenticationHeaders: false,
      pingInterval: 60,
      host: '0.0.0.0',
      port: env.WS_PORT_2 ? Number(env.WS_PORT_2) : 8443,
      protocols: OCPP_VERSION_LIST,
      tlsKeyFilePath: env.WS_TLS_KEY_PATH,
      tlsCertificateChainFilePath: env.WS_TLS_CERT_CHAIN_PATH,
      tenantId: DEFAULT_TENANT_ID,
      dynamicTenantResolution: false,
    });
  }

  if (
    env.WS_MTLS_ENABLED === 'true' &&
    env.WS_TLS_KEY_PATH &&
    env.WS_TLS_CERT_CHAIN_PATH &&
    env.WS_MTLS_CA_KEY_PATH
  ) {
    servers.push({
      id: '3',
      securityProfile: 3,
      allowUnknownChargingStations: false,
      ignoreAuthenticationHeaders: false,
      pingInterval: 60,
      host: '0.0.0.0',
      port: env.WS_PORT_3 ? Number(env.WS_PORT_3) : 8444,
      protocols: OCPP_VERSION_LIST,
      tlsKeyFilePath: env.WS_TLS_KEY_PATH,
      tlsCertificateChainFilePath: env.WS_TLS_CERT_CHAIN_PATH,
      mtlsCertificateAuthorityKeyFilePath: env.WS_MTLS_CA_KEY_PATH,
      rootCACertificateFilePath: env.WS_ROOT_CA_PATH,
      tenantId: DEFAULT_TENANT_ID,
      dynamicTenantResolution: false,
    });
  }

  return servers;
}
