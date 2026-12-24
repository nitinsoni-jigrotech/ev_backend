import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initConfig, DEFAULT_TENANT_ID, OCPPVersion } from './common/config/index.js';
import { closeDbPool, getDbPool, hasDbPool, initDbPool } from './common/db/index.js';
import { HealthCheckService } from './common/docs/HealthCheckService.js';
import { createAppModels, RepositoryStore } from './common/models/index.js';
import {
  buildRouteContainer,
} from './common/http/routeUtils.js';
import {
  CertificateAuthorityService,
  CertificatesModule,
  ConfigurationModule,
  EVDriverModule,
  IdGenerator,
  InternalSmartCharging,
  MessageRouterImpl,
  MonitoringModule,
  RealTimeAuthorizer,
  ReportingModule,
  SmartChargingModule,
  TenantModule,
  TransactionsModule,
  WebhookDispatcher,
} from './ocpp/index.js';
import {
  BrokerAwareMessageSender,
  RabbitMQChannelManager,
  RabbitMQConnectionManager,
  RabbitMqReceiver,
  RabbitMqSender,
} from './common/integrations/queue.js';
import { MemoryCache, RedisCache } from './common/integrations/cache.js';
import { createLogger, getRootLogger } from './common/utils/logger.js';
import { OCPPValidator } from './ocpp/validation/ocppValidator.js';
import { logPayUConfigDiagnostics, validatePaymentEnvironmentOnStartup } from './payments/payu/payuCrypto.js';
import { isSafeTestMode } from './common/utils/safeMode.js';
import { initFirebase } from './common/integrations/firebase.js';
import { LocalStorage } from './common/integrations/storage.js';
import {
  Authenticator,
  BasicAuthenticationFilter,
  ConnectedStationFilter,
  NetworkProfileFilter,
  UnknownStationFilter,
  WebsocketNetworkConnection,
  registerWebsockets,
} from './common/realtime/index.js';
import {
  createExpressApp,
  ensureStartupSchemaAndCrons,
  reconcileOrphanedSessionsOnStartup,
} from './app.js';

export class EvCmsServer {
  constructor(options = {}) {
    this.options = options;
    this.logger = options.logger || null;
    this.bootstrapConfig = options.bootstrapConfig || null;
    this.systemConfig = options.systemConfig || null;
    this.securityFlags = options.securityFlags || null;
    this.cache = null;
    this.models = null;
    this.repositories = null;
    this.connectionManager = null;
    this.channelManager = null;
    this.router = null;
    this.networkConnection = null;
    this.ocppModules = {};
    this.healthCheckService = null;
    this.app = null;
    this.httpServer = null;
    this.websockets = null;
    this.cronHandle = null;
    this.container = null;
    this._isShuttingDown = false;
    this._signalHandlers = [];
    this._processErrorHandlers = [];
  }

  _logSys(level, msg, meta) {
    if (typeof this.logger?.logTo === 'function') {
      this.logger.logTo('system', level, msg, meta);
    } else {
      this.logger?.[level]?.(msg);
    }
  }

  async initialize() {
    if (!this.bootstrapConfig || !this.systemConfig) {
      const cfg = await initConfig();
      this.bootstrapConfig = cfg.bootstrapConfig;
      this.systemConfig = cfg.systemConfig;
      this.securityFlags = cfg.securityFlags;
    }

    this.logger = this.logger || createLogger(this.systemConfig);
    validatePaymentEnvironmentOnStartup({ log: this.logger, env: process.env });
    initFirebase(this.logger);
    if (!hasDbPool()) {
      await initDbPool(this.bootstrapConfig.database, this.logger);
    } else {
      getDbPool();
    }

    // Cache: Redis if configured, fallback to MemoryCache
    const redisCfg = this.systemConfig?.util?.cache?.redis;
    if (this.options.cache) {
      this.cache = this.options.cache;
    } else if (redisCfg?.url || (redisCfg?.host && redisCfg?.port)) {
      const clientOpts = redisCfg.url
        ? { url: redisCfg.url }
        : {
          socket: { host: redisCfg.host, port: Number(redisCfg.port) },
          ...(redisCfg.password ? { password: redisCfg.password } : {}),
        };
      this.cache = new RedisCache(clientOpts, this.logger);
    } else {
      this.cache = new MemoryCache();
    }

    this.models = this.options.models || createAppModels(this.logger);
    this.repositories = this.options.repositories || new RepositoryStore(this.logger);
    const gatewayRows = await this.models?.PaymentGatewayConfig?.findAll?.().catch(() => []);
    const { allowProd } = validatePaymentEnvironmentOnStartup({ log: this.logger, env: process.env, dbConfigs: gatewayRows });
    logPayUConfigDiagnostics(this.logger, process.env, gatewayRows);
    this.logger.info?.(
      `[PAYMENTS] SAFE_TEST_MODE=${isSafeTestMode()} blocked by safe mode: ${isSafeTestMode() ? 'real SMS, email, FCM push, payout calls' : 'none'}; allowed by safe mode: PayU test initiate, verify_payment, hash, webhooks, JigroPay test calls; production payment endpoints: ${allowProd ? 'allowed' : 'blocked'}`,
    );

    const fileStorage = new LocalStorage(
      this.bootstrapConfig?.fileAccess?.local?.defaultFilePath || path.resolve(process.cwd(), 'data'),
      '',
    );
    const ocppValidator = new OCPPValidator(this.logger);
    const idGenerator = new IdGenerator(this.repositories.chargingStationSequenceRepository);
    const smartChargingService = new InternalSmartCharging(this.repositories.chargingProfileRepository, this.logger);
    const certificateAuthorityService = new CertificateAuthorityService(
      this.systemConfig,
      this.cache,
      this.logger,
      undefined,
      undefined,
      fileStorage,
    );
    const realTimeAuthorizer = new RealTimeAuthorizer(
      this.repositories.locationRepository,
      this.systemConfig,
      this.logger,
      this.repositories.authorizationRepository,
    );

    // Optional RabbitMQ connection
    const amqpUrl = this.systemConfig?.util?.messageBroker?.amqp?.url;
    const amqpExchange = this.systemConfig?.util?.messageBroker?.amqp?.exchange || 'citrineos';
    if (amqpUrl && this.options.connectBroker !== false) {
      const brokerUrl = new URL(amqpUrl);
      const vhost = decodeURIComponent(brokerUrl.pathname.slice(1)) || '/';
      this.logger.info?.(`[OCPP AMQP] broker=${brokerUrl.host} vhost=${vhost} exchange=${amqpExchange} commandQueue=rabbit_queue_<connection-identifier>`);
      this.connectionManager = new RabbitMQConnectionManager(
        this.systemConfig.maxReconnectDelay || 30,
        amqpUrl,
        this.logger,
      );
      this.channelManager = new RabbitMQChannelManager(this.connectionManager, this.logger);
      await this.connectionManager.connect().catch((err) => {
        this.logger.warn?.('RabbitMQ initial connect warning (running in degraded/local mode):', err?.message || err);
      });
    }

    const createSender = () => {
      if (this.connectionManager && this.channelManager) {
        const inner = new RabbitMqSender(amqpExchange, this.connectionManager, this.channelManager, this.logger);
        return new BrokerAwareMessageSender(
          inner,
          this.connectionManager,
          this.systemConfig.maxCallLengthSeconds || 30,
          this.logger,
          this.channelManager,
        );
      }
      return {
        sendRequest: async () => ({ success: false, payload: 'Broker not connected' }),
        sendResponse: async () => ({ success: false, payload: 'Broker not connected' }),
        shutdown: async () => { },
      };
    };

    const createHandler = () => {
      if (this.channelManager) {
        return new RabbitMqReceiver(this.systemConfig, this.channelManager, this.logger);
      }
      return {
        init: async () => { },
        subscribe: async () => true,
        unsubscribe: async () => true,
        shutdown: async () => { },
      };
    };

    const fullSystemConfig = {
      ...(this.bootstrapConfig || {}),
      ...(this.systemConfig || {}),
    };
    this._config = fullSystemConfig;

    const webhookDispatcher = new WebhookDispatcher(
      this.repositories.ocppMessageRepository,
      this.repositories.subscriptionRepository,
      this.logger,
    );

    const routerSender = createSender();
    this.router = new MessageRouterImpl(
      fullSystemConfig,
      this.cache,
      routerSender,
      createHandler(),
      webhookDispatcher,
      async () => { },
      this.logger,
      ocppValidator,
      this.repositories.locationRepository,
      this.models,
    );

    const authenticator = new Authenticator(
      new UnknownStationFilter(this.repositories.locationRepository, this.logger),
      new ConnectedStationFilter(this.cache, this.logger),
      new NetworkProfileFilter(this.repositories.deviceModelRepository, this.logger),
      new BasicAuthenticationFilter(this.repositories.deviceModelRepository, this.logger),
      this.logger,
    );

    this.networkConnection = new WebsocketNetworkConnection(
      this.systemConfig,
      this.cache,
      authenticator,
      this.router,
      fileStorage,
      this.logger,
      this.repositories.locationRepository.doesChargingStationExistByStationId.bind(
        this.repositories.locationRepository,
      ),
      async (tenantId) => {
        const t = await this.repositories.tenantRepository.readByKey(tenantId, tenantId).catch(() => null);
        return t?.maxChargingStations ?? null;
      },
      this.connectionManager,
      { deferStart: true },
    );
    if (routerSender && 'onCallTimeout' in routerSender) {
      routerSender.onCallTimeout = (ocppConnectionName, tenantId) =>
        this.networkConnection?.disconnect(tenantId, ocppConnectionName).then(() => undefined);
    }
    if (!this.options.deferWebsocketStart) {
      const wsServers = this.systemConfig?.util?.networkConnection?.websocketServers || [];
      for (const wsConfig of wsServers) {
        await this.repositories.serverNetworkProfileRepository
          ?.upsertServerNetworkProfile?.(wsConfig, this.systemConfig?.maxCallLengthSeconds || 30)
          .catch(() => {});
      }
      await this.networkConnection.start();
    }

    this.ocppModules = {
      certificates: new CertificatesModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        fileStorage,
        this.networkConnection,
        this.logger,
        ocppValidator,
        this.repositories,
        certificateAuthorityService,
      ),
      configuration: new ConfigurationModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
        idGenerator,
        this.models,
      ),
      evdriver: new EVDriverModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
        certificateAuthorityService,
        realTimeAuthorizer,
        [],
        idGenerator,
        undefined,
        this.models,
      ),
      monitoring: new MonitoringModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
      ),
      reporting: new ReportingModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
      ),
      smartcharging: new SmartChargingModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
        smartChargingService,
        idGenerator,
      ),
      transactions: new TransactionsModule(
        fullSystemConfig,
        this.cache,
        fileStorage,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
        realTimeAuthorizer,
        [],
        this.models,
      ),
      tenant: new TenantModule(
        fullSystemConfig,
        this.cache,
        createSender(),
        createHandler(),
        this.logger,
        ocppValidator,
        this.repositories,
      ),
      ocpprouter: this.router,
    };

    if (this.options.initModuleHandlers !== false) {
      for (const mod of Object.values(this.ocppModules)) {
        if (typeof mod?.initHandlers === 'function') {
          await mod.initHandlers().catch((err) =>
            this.logger.warn?.('Module initHandlers warning:', err?.message || err),
          );
        }
      }
    }

    this.healthCheckService = new HealthCheckService(
      this.networkConnection,
      this.connectionManager,
      this.cache,
      this.systemConfig.maxCallLengthSeconds || 60,
      this.logger,
    );

    this.container = buildRouteContainer({
      logger: this.logger,
      models: this.models,
      repositories: this.repositories,
      cache: this.cache,
      healthCheckService: this.healthCheckService,
      ocppModules: this.ocppModules,
      networkConnection: this.networkConnection,
      ocppSender: this.ocppModules.evdriver,
      ocppRouter: this.router,
      systemConfig: fullSystemConfig,
    });

    const { app } = createExpressApp({
      logger: this.logger,
      securityFlags: this.securityFlags,
      container: this.container,
      disableAuth: this.options.disableAuth,
    });

    this.app = app;
    this.httpServer = http.createServer(app);
    this.websockets = registerWebsockets({
      httpServer: this.httpServer,
      app: this.app,
      models: this.models,
      logger: this.logger,
    });
    this.container.io = this.websockets.io;
    if (this.container.stationOwnerService) {
      this.container.stationOwnerService.io = this.websockets.io;
    }

    return this;
  }

  async start() {
    await this.initialize();
    const host = '0.0.0.0';
    const port = Number(this.systemConfig?.centralSystem?.port ?? 8080);

    if (this.options.registerSignals !== false) {
      const onUncaught = (err) => {
        if (typeof this.logger?.logTo === 'function') {
          this.logger.logTo('error', 'error', `[UNCAUGHT EXCEPTION] ${err?.message || err}`, { error: err });
        } else {
          this.logger?.error?.('[UNCAUGHT EXCEPTION]', err?.message || err);
        }
      };
      const onUnhandled = (reason) => {
        const err = reason instanceof Error ? reason : new Error(String(reason));
        if (typeof this.logger?.logTo === 'function') {
          this.logger.logTo('error', 'error', `[UNHANDLED REJECTION] ${err.message}`, { error: err });
        } else {
          this.logger?.error?.('[UNHANDLED REJECTION]', err.message);
        }
      };
      process.on('uncaughtException', onUncaught);
      process.on('unhandledRejection', onUnhandled);
      this._processErrorHandlers.push(['uncaughtException', onUncaught], ['unhandledRejection', onUnhandled]);

      for (const sig of ['SIGINT', 'SIGTERM', 'SIGQUIT']) {
        const handler = () => {
          this.shutdown()
            .then(() => {
              if (this.options.exitOnSignal !== false) process.exit(0);
            })
            .catch((err) => {
              this.logger.error?.('Graceful shutdown failed:', err);
              process.exit(1);
            });
        };
        process.on(sig, handler);
        this._signalHandlers.push([sig, handler]);
      }
    }

    await new Promise((resolve, reject) => {
      this.httpServer.once('error', reject);
      this.httpServer.listen(port, host, () => resolve());
    });

    this._logSys('info', `Server listening on http://${host}:${port} (tenant=${DEFAULT_TENANT_ID}, ocpp=${OCPPVersion.OCPP2_0_1})`);
    const wsPortsList = (this.systemConfig?.util?.networkConnection?.websocketServers || []).map(
      (s) => `${s.id}:${s.port}`,
    );
    let safeVhost = '/';
    try {
      const amqpRaw = this.systemConfig?.util?.messageBroker?.amqp?.url || process.env.AMQP_URL || '';
      if (amqpRaw) {
        const u = new URL(amqpRaw);
        safeVhost = decodeURIComponent(u.pathname.replace(/^\//, '')) || '/';
      }
    } catch {
      safeVhost = '/';
    }
    const payuMode = process.env.PAYU_MODE || (process.env.NODE_ENV === 'production' ? 'live' : 'test');
    const secFlags = this.securityFlags || {};
    const secSummary = {
      requireAuthCrm: Boolean(secFlags.requireAuthCrm),
      requireAuthWallet: Boolean(secFlags.requireAuthWallet),
      requireAuthUpload: Boolean(secFlags.requireAuthUpload),
      requireAuthInvoices: Boolean(secFlags.requireAuthInvoices),
      requireAuthPaymentGatewaysAdmin: Boolean(secFlags.requireAuthPaymentGatewaysAdmin),
    };
    this._logSys(
      'info',
      `[STARTUP CONFIG] httpPort=${port} wsPorts=[${wsPortsList.join(',')}] db=${this.bootstrapConfig?.database?.database || 'unknown'} vhost=${safeVhost} SAFE_TEST_MODE=${isSafeTestMode()} PAYU_MODE=${payuMode} securityFlags=${JSON.stringify(secSummary)} logLevel=${process.env.LOG_LEVEL || 'info'} logFormat=${process.env.LOG_FORMAT || 'text'}`,
    );

    if (this.options.runStartupTasks !== false && !this._isShuttingDown) {
      this.cronHandle = await ensureStartupSchemaAndCrons({
        container: this.container,
        logger: this.logger,
        startCrons: this.options.startCrons !== false,
      });
      if (this._isShuttingDown) {
        this.cronHandle?.stopTimers?.();
      } else {
        await reconcileOrphanedSessionsOnStartup({
          models: this.models,
          logger: this.logger,
          container: this.container,
        });
      }
    }

    return this;
  }

  async shutdown() {
    if (this._isShuttingDown) return;
    this._isShuttingDown = true;

    this._logSys('info', 'Graceful shutdown initiated');
    this.healthCheckService?.shutdown();
    this.cronHandle?.stopTimers?.();

    const graceMs = Number(this.systemConfig?.shutdownGracePeriodSeconds || 30) * 1000;
    const forceTimer = setTimeout(() => {
      this.logger?.error?.('Shutdown timed out, forcing exit');
      process.exit(1);
    }, graceMs);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    for (const [sig, handler] of this._signalHandlers) {
      process.off(sig, handler);
    }
    this._signalHandlers = [];
    for (const [evt, handler] of this._processErrorHandlers) {
      process.off(evt, handler);
    }
    this._processErrorHandlers = [];

    if (this.websockets?.shutdown) {
      await this.websockets.shutdown().catch(() => { });
    }

    if (this.httpServer?.listening) {
      this.httpServer.closeIdleConnections?.();
      await new Promise((resolve) => this.httpServer.close(() => resolve()));
    }

    await this.networkConnection?.shutdown?.().catch(() => { });
    await this.router?.shutdown?.().catch(() => { });

    for (const mod of Object.values(this.ocppModules || {})) {
      if (mod !== this.router && typeof mod?.shutdown === 'function') {
        await mod.shutdown().catch(() => { });
      }
    }

    await this.channelManager?.closeAll?.().catch(() => { });
    await this.connectionManager?.close?.().catch(() => { });

    if (typeof this.cache?.disconnect === 'function') {
      await this.cache.disconnect().catch(() => { });
    }

    await closeDbPool().catch(() => { });
    clearTimeout(forceTimer);
    this._logSys('info', 'Shutdown complete');
    await this.logger?.shutdown?.().catch(() => {});
  }
}

export { EvCmsServer as CitrineExpressServer };

export async function main() {
  const srv = new EvCmsServer();
  await srv.start();
  return srv;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch(async (err) => {
    const logger = getRootLogger();
    logger.logTo?.('error', 'error', `Failed to start server: ${err?.message || err}`, { error: err });
    await logger.flush?.().catch(() => {});
    process.exit(1);
  });
}
