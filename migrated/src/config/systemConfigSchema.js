import { z } from 'zod/v3';
import {
  HUBJECT_DEFAULT_BASEURL,
  HUBJECT_DEFAULT_CLIENTID,
  HUBJECT_DEFAULT_CLIENTSECRET,
  HUBJECT_DEFAULT_TOKENURL,
  OCPP_CallAction,
  OCPP_VERSION_LIST,
  RegistrationStatusEnum,
} from './constants.js';

const CallActionSchema = z.nativeEnum(OCPP_CallAction);
const signedMeterValuesSigningMethods = ['RSASSA-PKCS1-v1_5', 'ECDSA', 'SECP192R1'];

export const oidcClientConfigSchema = z
  .object({
    tokenUrl: z.string(),
    clientId: z.string(),
    clientSecret: z.string(),
    audience: z.string(),
  })
  .optional();

export const websocketServerSchema = z
  .object({
    id: z.string(),
    host: z.string(),
    port: z.number().int().min(1),
    pingInterval: z.number().int().min(1),
    protocols: z.array(z.enum(OCPP_VERSION_LIST)),
    securityProfile: z.number().int().min(0).max(3),
    allowUnknownChargingStations: z.boolean(),
    ignoreAuthenticationHeaders: z.boolean().default(false).optional(),
    tlsKeyFilePath: z.string().optional(),
    tlsCertificateChainFilePath: z.string().optional(),
    mtlsCertificateAuthorityKeyFilePath: z.string().optional(),
    rootCACertificateFilePath: z.string().optional(),
    tenantId: z.number().optional(),
    tenantPathMapping: z.record(z.string(), z.number()).optional(),
    dynamicTenantResolution: z.boolean().optional().default(false),
    forceProtocol: z.enum(OCPP_VERSION_LIST).optional(),
  })
  .refine((obj) => {
    switch (obj.securityProfile) {
      case 0:
      case 1:
        return true;
      case 2:
        return Boolean(obj.tlsKeyFilePath && obj.tlsCertificateChainFilePath);
      case 3:
        return Boolean(
          obj.tlsCertificateChainFilePath &&
            obj.tlsKeyFilePath &&
            obj.mtlsCertificateAuthorityKeyFilePath,
        );
      default:
        return false;
    }
  }, 'Invalid TLS configuration for websocket server securityProfile')
  .refine(
    (obj) => (obj.tenantId !== undefined) !== Boolean(obj.dynamicTenantResolution),
    'Invalid websocket server configuration: tenantId and dynamicTenantResolution are mutually exclusive and one must be set',
  );

const ocpp2BootSchema = z
  .object({
    unknownChargerStatus: z.enum([
      RegistrationStatusEnum.Accepted,
      RegistrationStatusEnum.Pending,
      RegistrationStatusEnum.Rejected,
    ]),
    getBaseReportOnPending: z.boolean(),
    bootWithRejectedVariables: z.boolean(),
    autoAccept: z.boolean(),
  })
  .optional();

export const systemConfigSchema = z
  .object({
    env: z.enum(['development', 'production']),
    centralSystem: z.object({
      host: z.string(),
      port: z.number().int().min(1),
    }),
    modules: z.object({
      certificates: z
        .object({
          endpointPrefix: z.string(),
          host: z.string().optional(),
          port: z.number().int().min(1).optional(),
          requests: z.array(CallActionSchema),
          responses: z.array(CallActionSchema),
        })
        .optional(),
      evdriver: z.object({
        endpointPrefix: z.string(),
        host: z.string().optional(),
        port: z.number().int().min(1).optional(),
        requests: z.array(CallActionSchema),
        responses: z.array(CallActionSchema),
        enableGetChargingProfilesOnStartTransaction: z.boolean().optional(),
      }),
      configuration: z
        .object({
          heartbeatInterval: z.number().int().min(1),
          bootRetryInterval: z.number().int().min(1),
          ocpp2_0_1: ocpp2BootSchema,
          ocpp2_1: ocpp2BootSchema,
          ocpp1_6: z
            .object({
              unknownChargerStatus: z.enum([
                RegistrationStatusEnum.Accepted,
                RegistrationStatusEnum.Pending,
                RegistrationStatusEnum.Rejected,
              ]),
            })
            .optional(),
          endpointPrefix: z.string(),
          host: z.string().optional(),
          port: z.number().int().min(1).optional(),
          requests: z.array(CallActionSchema),
          responses: z.array(CallActionSchema),
        })
        .refine((obj) => Boolean(obj.ocpp1_6 || obj.ocpp2_0_1 || obj.ocpp2_1), {
          message: 'A protocol configuration must be set',
        }),
      monitoring: z.object({
        endpointPrefix: z.string(),
        host: z.string().optional(),
        port: z.number().int().min(1).optional(),
        requests: z.array(CallActionSchema),
        responses: z.array(CallActionSchema),
      }),
      reporting: z.object({
        endpointPrefix: z.string(),
        host: z.string().optional(),
        port: z.number().int().min(1).optional(),
        requests: z.array(CallActionSchema),
        responses: z.array(CallActionSchema),
      }),
      smartcharging: z
        .object({
          endpointPrefix: z.string(),
          host: z.string().optional(),
          port: z.number().int().min(1).optional(),
          requests: z.array(CallActionSchema),
          responses: z.array(CallActionSchema),
        })
        .optional(),
      tenant: z.object({
        endpointPrefix: z.string(),
        host: z.string().optional(),
        port: z.number().int().min(1).optional(),
        requests: z.array(CallActionSchema),
        responses: z.array(CallActionSchema),
        ocppRouterBaseUrl: z.string().optional(),
      }),
      transactions: z
        .object({
          endpointPrefix: z.string(),
          host: z.string().optional(),
          port: z.number().int().min(1).optional(),
          costUpdatedInterval: z.number().int().min(1).optional(),
          sendCostUpdatedOnMeterValue: z.boolean().optional(),
          requests: z.array(CallActionSchema),
          responses: z.array(CallActionSchema),
          signedMeterValuesConfiguration: z
            .object({
              publicKeyFileId: z.string(),
              signingMethod: z.enum(signedMeterValuesSigningMethods),
              rejectUnsupportedSignedMeterValues: z.boolean().optional(),
            })
            .optional(),
          receiptBaseUrl: z.string().optional(),
        })
        .refine(
          (obj) =>
            !(obj.costUpdatedInterval && obj.sendCostUpdatedOnMeterValue) &&
            Boolean(obj.costUpdatedInterval || obj.sendCostUpdatedOnMeterValue),
          {
            message:
              'Can only update cost based on the interval or in response to a transaction event /meter value update.',
          },
        ),
    }),
    util: z.object({
      cache: z
        .object({
          memory: z.boolean().optional(),
          redis: z
            .union([
              z.object({
                host: z.string(),
                port: z.number().int().min(1),
                password: z.string().optional(),
              }),
              z.object({
                url: z.string().refine((v) => v.startsWith('redis://') || v.startsWith('rediss://'), {
                  message: 'Redis URL must start with redis:// or rediss://',
                }),
              }),
            ])
            .optional(),
        })
        .refine((obj) => Boolean(obj.memory || obj.redis), {
          message: 'A cache implementation must be set',
        }),
      messageBroker: z
        .object({
          amqp: z
            .object({
              url: z.string(),
              exchange: z.string(),
              instanceIdentifier: z.string().optional(),
            })
            .optional(),
        })
        .refine((obj) => Boolean(obj.amqp), {
          message: 'A message broker implementation must be set',
        }),
      authProvider: z
        .object({
          oidc: z
            .object({
              jwksUri: z.string(),
              issuer: z.string(),
              audience: z.string(),
              cacheTime: z.number().int().min(1).optional(),
              rateLimit: z.boolean(),
            })
            .optional(),
          localByPass: z.boolean().default(false).optional(),
        })
        .refine((obj) => Boolean(obj.oidc || obj.localByPass), {
          message: 'An auth provider implementation must be set',
        }),
      swagger: z
        .object({
          path: z.string(),
          logoPath: z.string(),
          exposeData: z.boolean(),
          exposeMessage: z.boolean(),
        })
        .optional(),
      networkConnection: z.object({
        websocketServers: z.array(websocketServerSchema).refine((array) => {
          const idsSeen = new Set();
          for (const obj of array) {
            if (idsSeen.has(obj.id)) return false;
            idsSeen.add(obj.id);
          }
          return true;
        }, 'Duplicate websocket server id'),
      }),
      certificateAuthority: z.object({
        v2gCA: z
          .object({
            name: z.enum(['hubject']),
            hubject: z
              .object({
                baseUrl: z.string().default(HUBJECT_DEFAULT_BASEURL),
                tokenUrl: z.string().default(HUBJECT_DEFAULT_TOKENURL),
                clientId: z.string().default(HUBJECT_DEFAULT_CLIENTID),
                clientSecret: z.string().default(HUBJECT_DEFAULT_CLIENTSECRET),
              })
              .optional(),
          })
          .refine(
            (obj) =>
              obj.name === 'hubject' &&
              Boolean(
                obj.hubject &&
                  obj.hubject.baseUrl &&
                  obj.hubject.tokenUrl &&
                  obj.hubject.clientId &&
                  obj.hubject.clientSecret,
              ),
            { message: 'Hubject requires baseUrl, tokenUrl, clientId, and clientSecret' },
          ),
        chargingStationCA: z
          .object({
            name: z.enum(['acme']),
            acme: z
              .object({
                env: z.enum(['staging', 'production']),
                accountKeyFilePath: z.string(),
                email: z.string(),
              })
              .optional(),
          })
          .refine((obj) => obj.name === 'acme' && Boolean(obj.acme), {
            message: 'ACME requires acme config',
          }),
      }),
    }),
    logLevel: z.number().min(0).max(6),
    maxCallLengthSeconds: z.number().int().min(1),
    maxCachingSeconds: z.number().int().min(1),
    maxReconnectDelay: z.number().int().min(1).default(30),
    shutdownGracePeriodSeconds: z.number().int().min(1).default(30),
    ocpiServer: z.object({
      host: z.string(),
      port: z.number().int().min(1),
    }),
    userPreferences: z.object({
      telemetryConsent: z.boolean().optional(),
    }),
    rbacRulesFileName: z.string().optional(),
    rbacRulesDir: z.string().optional(),
    oidcClient: oidcClientConfigSchema,
    realTimeAuthDefaultTimeoutSeconds: z.number().int().min(1).default(15),
    notReadyThresholdSeconds: z.number().int().min(1).default(60),
  })
  .refine((obj) => obj.maxCachingSeconds >= obj.maxCallLengthSeconds, {
    message: 'maxCachingSeconds cannot be less than maxCallLengthSeconds',
  });

export const RbacRulesSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.array(z.string()))),
);
