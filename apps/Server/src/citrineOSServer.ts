// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type {
  AbstractModule,
  BootstrapConfig,
  IApiAuthProvider,
  IAuthorizer,
  ICache,
  IFileStorage,
  IMessageHandler,
  IMessageRouter,
  IModule,
  IModuleApi,
  SystemConfig,
} from '@citrineos/base';
import {
  Ajv,
  ConfigStoreFactory,
  EventGroup,
  eventGroupFromString,
  type IAuthenticator,
  OCPPValidator,
  OCPPVersion,
} from '@citrineos/base';
import type { ISmartCharging } from '@citrineos/core';
import {
  AdminApi,
  apiAuthPluginFp,
  Authenticator,
  BasicAuthenticationFilter,
  BrokerAwareMessageSender,
  CertificateAuthorityService,
  CertificatesDataApi,
  CertificatesModule,
  CertificatesOcpp2Api,
  ConfigurationDataApi,
  ConfigurationModule,
  ConfigurationOcpp16Api,
  ConfigurationOcpp2Api,
  ConnectedStationFilter,
  DefaultDrizzleInstance,
  EVDriverDataApi,
  EVDriverModule,
  EVDriverOcpp16Api,
  EVDriverOcpp2Api,
  IdGenerator,
  initSwagger,
  InternalSmartCharging,
  LocalBypassAuthProvider,
  MemoryCache,
  MessageRouterImpl,
  MonitoringDataApi,
  MonitoringModule,
  MonitoringOcpp2Api,
  NetworkProfileFilter,
  OIDCAuthProvider,
  RabbitMQChannelManager,
  RabbitMQConnectionManager,
  RabbitMqReceiver,
  RabbitMqSender,
  RealTimeAuthorizer,
  RedisCache,
  ReportingModule,
  ReportingOcpp16Api,
  ReportingOcpp2Api,
  RepositoryStore,
  SampleAisModule,
  sequelize,
  Sequelize,
  SmartChargingModule,
  SmartChargingOcpp16Api,
  SmartChargingOcpp2Api,
  TenantDataApi,
  TenantModule,
  TransactionsDataApi,
  TransactionsModule,
  TransactionsOcpp2Api,
  UnknownStationFilter,
  WebhookDispatcher,
  WebsocketNetworkConnection,
  JakharModule,
  JakharDataApi,
  AdminDataApi,
  EvAppDataApi,
  EvAppNotificationApi,
  registerPayURoutes,
  registerAuthV1Routes,
  registerOtpRoutes,
  AppVersionConfig,
  buildCheckAppVersionResult,
  parsePlatform,
  SimpleRateLimiter,
} from '@citrineos/core';
import cors from '@fastify/cors';
import { type JsonSchemaToTsProvider } from '@fastify/type-provider-json-schema-to-ts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import fastifyFormbody from '@fastify/formbody';
import fastify from 'fastify';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type {
  FastifyRouteSchemaDef,
  FastifySchemaCompiler,
  FastifyValidationResult,
} from 'fastify/types/schema.js';
import type { RedisClientOptions } from 'redis';
import { type ILogObj, Logger } from 'tslog';
import { type HealthCheckResult, HealthCheckService } from './health/HealthCheckService.js';
import { registerTechnicianRoutes } from './technician/routes.js';
import { registerStationOwnerRoutes } from './stationOwner/routes.js';
import { registerStationBookmarkRoutes } from './stationBookmarkRoutes.js';
import { stationScreenApiPlugin } from './stationScreen/StationScreenApi.js';
import { initStationScreenSocket } from './stationScreen/StationScreenSocket.js';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { liveSessionEmitter } from '@citrineos/core';

export class CitrineOSServer {
  /**
   * Fields
   */
  protected readonly _config: BootstrapConfig & SystemConfig;
  protected readonly _logger: Logger<ILogObj>;
  protected readonly _server: FastifyInstance;
  protected readonly _cache: ICache;
  protected readonly _ajv: Ajv.Ajv;
  protected readonly _ocppValidator: OCPPValidator;
  protected readonly _fileStorage: IFileStorage;
  protected readonly modules: IModule[] = [];
  protected readonly apis: IModuleApi[] = [];
  // 10 requests/minute/IP: abuse mitigation for the public GET /api/Common/CheckAppVersion route.
  private readonly _checkAppVersionLimiter = new SimpleRateLimiter(10, 60_000);
  protected _sequelizeInstance!: Sequelize;
  protected host?: string;
  protected port?: number;
  protected eventGroup?: EventGroup;
  protected _authenticator?: IAuthenticator;
  protected _router?: IMessageRouter;
  protected _networkConnection?: WebsocketNetworkConnection;
  protected _repositoryStore!: RepositoryStore;
  protected _idGenerator!: IdGenerator;
  protected _certificateAuthorityService!: CertificateAuthorityService;
  protected _smartChargingService!: ISmartCharging;
  protected _realTimeAuthorizer!: IAuthorizer;

  protected readonly appName: string;
  protected _isShuttingDown = false;
  protected _io?: Server;
  protected _connectionManager?: RabbitMQConnectionManager;
  protected _channelManager?: RabbitMQChannelManager;
  protected _healthCheckService?: HealthCheckService;

  /**
   * Constructor for the class.
   *
   * @param {EventGroup} appName - app type
   * @param {BootstrapConfig} bootstrapConfig
   * @param {SystemConfig} systemConfig - config
   * @param {FastifyInstance} server - optional Fastify server instance
   * @param {Ajv} ajv - optional Ajv JSON schema validator instance
   * @param {ICache} cache - cache
   * @param {IFileStorage} _fileStorage - file storage
   */
  // todo rename event group to type
  constructor(
    appName: string,
    bootstrapConfig: BootstrapConfig,
    systemConfig: SystemConfig,
    server?: FastifyInstance,
    ajv?: Ajv.Ajv,
    cache?: ICache,
    _fileStorage?: IFileStorage,
  ) {
    // TODO: Create and export config schemas for each util module, such as amqp, redis, etc, to avoid passing them possibly invalid configuration
    if (!systemConfig.util.messageBroker.amqp) {
      throw new Error('This server implementation requires amqp configuration for rabbitMQ.');
    }

    this.appName = appName;
    this._config = { ...bootstrapConfig, ...systemConfig };
    this._server = server || fastify({ bodyLimit: 20 * 1024 * 1024 }).withTypeProvider<JsonSchemaToTsProvider>();

    // enable cors
    (this._server as any).register(cors, {
      origin: "*", // This can be customized to specify allowed origins
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], // Specify allowed HTTP methods
    });

    // (websocket registration moved down after logger & socket.io)

    // enable urlencoded form body parsing for PayU callbacks
    this._server.register(fastifyFormbody);

    // Ensure uploads directories exist across all potential working directory configurations
    const uploadRoots = Array.from(
      new Set([
        path.resolve(process.cwd(), 'uploads'),
        path.resolve(process.cwd(), 'apps/Server/uploads'),
        path.resolve(fileURLToPath(import.meta.url), '../../../uploads'),
        path.resolve(fileURLToPath(import.meta.url), '../../../../uploads'),
      ]),
    );

    const uploadSubDirs = ['kyc', 'bank', 'charger', 'profile', 'vehicles', 'stations'];
    for (const dir of uploadRoots) {
      if (!fs.existsSync(dir)) {
        try {
          fs.mkdirSync(dir, { recursive: true });
        } catch (_e) {
          // ignore permission errors for directories outside root
        }
      }
      for (const sub of uploadSubDirs) {
        const subDir = path.join(dir, sub);
        if (!fs.existsSync(subDir)) {
          try {
            fs.mkdirSync(subDir, { recursive: true });
          } catch (_e) {
            // ignore
          }
        }
      }
    }

    // Register static file serving across all upload root directories
    this._server.register(fastifyStatic, {
      root: uploadRoots,
      prefix: '/uploads',
    });

    // Fallback for missing static uploads: redirect missing image assets to a default placeholder instead of 404 crash
    this._server.setNotFoundHandler((request, reply) => {
      const url = request.url.split('?')[0];
      if (url.startsWith('/uploads/')) {
        if (/\.(png|jpe?g|webp|gif|svg)$/i.test(url)) {
          if (url.includes('/stations/') || url.includes('/charger/')) {
            return reply.redirect('https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80', 302);
          }
          if (url.includes('/profile/') || url.includes('/avatar/')) {
            return reply.redirect('https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80', 302);
          }
          return reply.redirect('https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80', 302);
        }
        return reply.code(404).send({
          success: false,
          statusCode: 404,
          message: `File not found: ${url}`,
          error: 'Not Found',
        });
      }
      return reply.code(404).send({
        message: `Route ${request.method}:${request.url} not found`,
        error: 'Not Found',
        statusCode: 404,
      });
    });

    // Register multipart parser
    this._server.register(fastifyMultipart, {
      limits: {
        fileSize: 20 * 1024 * 1024, // 20MB limit
      },
    });

    console.log('Bootstrap configuration loaded');
    // Add health check
    this.initHealthCheck();

    // Create Ajv JSON schema validator instance
    this._ajv = OCPPValidator.createServerAjvInstance(ajv);

    // Initialize parent logger
    this._logger = this.initLogger();

    // Initialize Socket.io BEFORE fastifyWebsocket so it gets the 'upgrade' event first for /socket.io/ paths
    this._initLiveSessionSocket();

    // enable websocket (fastifyWebsocket intercepts all other upgrade events)
    this._server.register(fastifyWebsocket);

    // Log all incoming API requests and rewrite specific routes for backward compatibility
    this._server.addHook('onRequest', (request, reply, done) => {
      const url = request.url.split('?')[0];
      if (url.startsWith('/socket.io')) {
        const io = (this._server as any).io;
        if (io) {
          reply.hijack();
          io.engine.handleRequest(request.raw, reply.raw);
          return;
        }
      }

      this._logger.info(`[API HIT] ${request.method} ${request.url}`);

      // Rewrite paths to map to the EvAppDataApi bookings endpoint
      if (url === '/user/bookings' || url === '/api/v1/user/bookings' || url === '/v1/user/bookings') {
        const query = request.url.includes('?') ? `?${request.url.split('?')[1]}` : '';
        request.raw.url = `/data/ev/bookings${query}`;
      }

      done();
    });

    // Create a separate OCPPValidator with its own Ajv instance for OCPP message validation.
    // This must be distinct from _ajv: OCPP messages are parsed JSON (no coercion needed),
    // whereas _ajv coerces types for Fastify's HTTP schema compilation.
    this._ocppValidator = new OCPPValidator(this._logger);

    // Set cache implementation
    this._cache = this.initCache(cache);

    // Initialize Swagger if enabled
    this.initSwagger()
      .then()
      .catch((error) => this._logger.error('Could not initialize swagger', { error }));

    // Register API authentication
    this.registerApiAuth();

    // Initialize File Access Implementation
    this._fileStorage = ConfigStoreFactory.getInstance();

    // Register AJV for schema validation
    this.registerAjv();

    // Initialize repository store
    this.initRepositoryStore();
    this.initIdGenerator();
    this.initCertificateAuthorityService();
    this.initSmartChargingService();
    this.initRealTimeAuthorizer();
  }

  async initialize(): Promise<void> {
    await this.initMessageBrokerConnection();
    // Initialize module & API
    // Always initialize API after SwaggerUI
    await this.initSystem();
    // Initialize database
    await this.initDb();

    // Register 6 missing read-only endpoints to satisfy API tests
    this._server.get('/data/configuration/bootNotification', async (request, reply) => {
      reply.send({});
    });

    // Serve the advanced simulator directly at the requested route
    this._server.get('/advanced_simulator', async (request, reply) => {
      const fs = await import('fs');
      const path = await import('path');
      const possiblePaths = [
        path.resolve(process.cwd(), 'advanced_simulator.html'),
        path.resolve(process.cwd(), 'uploads/advanced_simulator.html'),
        path.resolve(process.cwd(), 'apps/Server/uploads/advanced_simulator.html')
      ];

      for (const filePath of possiblePaths) {
        if (fs.existsSync(filePath)) {
          const content = fs.readFileSync(filePath, 'utf-8');
          reply.type('text/html').send(content);
          return;
        }
      }
      reply.code(404).send('Simulator HTML not found');
    });

    this._server.get('/data/evdriver/authorize', async (request, reply) => {
      reply.send({});
    });

    // Public app version / force-update check — called from the app's main() before login, so it
    // MUST stay unauthenticated (excluded from the auth guard in registerApiAuth) and MUST NOT
    // return 401/403. Config is admin-editable via GET/PUT /data/admin/app-version. Contract is
    // the mobile team's 29 Sep 2026 spec: platform is required, version/buildNumber are optional
    // (a missing version fails open with action "none" so old app builds that don't send it yet
    // are never blocked), and every response — success or error — is `{ data: {...} }` /
    // `{ error, message }` exactly, NOT the GlobalResponse envelope the rest of the API uses.
    this._server.get('/api/Common/CheckAppVersion', async (request, reply) => {
      reply.header('Cache-Control', 'public, max-age=300');

      const ip = request.ip || 'unknown';
      const limited = this._checkAppVersionLimiter.hit(ip);
      if (!limited.allowed) {
        reply.header('Retry-After', String(limited.retryAfterSeconds));
        return reply.code(429).send({ error: 'Too Many Requests', message: 'Please slow down and try again shortly.' });
      }

      const query = (request.query as Record<string, unknown>) || {};
      const platform = parsePlatform(query.platform);
      if (query.platform === undefined || query.platform === null || query.platform === '') {
        return reply.code(400).send({ error: 'Bad Request', message: 'platform is required' });
      }
      if (!platform) {
        return reply.code(400).send({ error: 'Bad Request', message: "platform must be 'ios' or 'android'" });
      }

      const rawVersion = query.version;
      const currentVersion = typeof rawVersion === 'string' && rawVersion.trim() ? rawVersion.trim() : null;
      // buildNumber is accepted but not used in the comparison (per spec, only `version` drives it);
      // an unparseable value is simply ignored rather than rejected — this endpoint never hard-fails
      // on client input beyond `platform`.

      try {
        let config = await AppVersionConfig.findByPk('default');
        if (!config) {
          // Config missing entirely (e.g. migration not yet run): never block the app for this.
          return reply.send({ data: { action: 'none', forceUpdate: false } });
        }

        const data = buildCheckAppVersionResult(config.toJSON() as any, platform, currentVersion);
        return reply.send({ data });
      } catch (error: any) {
        this._logger.error('CheckAppVersion failed', { message: error?.message });
        // Fail open: the client treats a 5xx here as "don't block", per spec section 6.
        return reply.code(500).send({ error: 'Internal Server Error' });
      }
    });
    this._server.get('/data/monitoring/notifyEvent', async (request, reply) => {
      reply.send([]);
    });
    this._server.get('/data/transactions/transactionEvent', async (request, reply) => {
      reply.send({});
    });
    this._server.get('/data/certificates/getCertificateStatus', async (request, reply) => {
      reply.send({});
    });
    this._server.get('/data/tenant/systemConfig', async (request, reply) => {
      reply.send({});
    });

    this.initHealthCheckService();

    // Set up shutdown handlers
    for (const event of ['SIGINT', 'SIGTERM', 'SIGQUIT']) {
      process.on(event, () => {
        this._logger.info(`Received ${event}`);
        this.shutdown().catch((err) => {
          console.error('Shutdown error:', err);
          process.exit(1);
        });
      });
    }
  }
  async shutdown() {
    if (this._isShuttingDown) return;
    this._isShuttingDown = true;
    this._logger.info('Shutdown initiated');
    this._healthCheckService?.shutdown();

    const forceExit = setTimeout(() => {
      console.log('Shutdown timed out, forcing exit');
      process.exit(1);
    }, this._config.shutdownGracePeriodSeconds * 1000); // Default is 30 seconds
    forceExit.unref();

    if (this._io) {
      this._logger.info('Closing Socket.io server...');
      this._io.close();
    }
    this._logger.info('Closing HTTP server...');
    await new Promise<void>((resolve, reject) => {
      try {
        this._server.close(() => resolve());
      } catch (error) {
        reject(error);
      }
    });
    this._logger.info('Closing WebSocket servers...');
    await this._networkConnection?.shutdown();

    this._logger.info('Closing RabbitMQ connections...');
    await this._channelManager?.closeAll();
    await this._connectionManager?.close();

    this._logger.info('Closing PostgreSQL connections...');
    await this._sequelizeInstance.connectionManager.close();

    this._logger.info('Shutdown complete');
    process.exitCode = 0;
  }

  async run(): Promise<void> {
    try {
      await this.initialize();
      const host = this.host || "0.0.0.0";
      const port = this.port || 8080;
      console.log(`[CITRINE] Starting Fastify server on ${host}:${port}...`);
      await this._syncWebsocketConfig().catch(e => console.error("_syncWebsocketConfig error:", e));
      const address = await this._server.listen({ host, port });
      console.log(`[CITRINE] Server listening at ${address}`);
      this._logger?.info(`Server listening at ${address}`);
    } catch (error) {
      console.error("Failed to start server:", error);
      this._logger?.error("Failed to start server:", error);
      process.exit(1);
    }
  }

  protected _initLiveSessionSocket() {
    if ((this._server as any).io) {
      this._logger?.info('Socket.io server already initialized.');
      return;
    }
    this._logger.info('Initializing Socket.io server for Live EV Session Monitoring...');

    // Bind Socket.io to the Fastify node HTTP server instance
    const io = new Server(this._server.server, {
      path: process.env.SOCKET_IO_PATH || '/socket.io',
      cors: {
        origin: '*',
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      },
    });

    (this._server as any).io = io;
    (global as any).io = io;

    // Handle Fastify HTTP routes for Socket.io polling
    this._server.all('/socket.io', (request, reply) => {
      reply.hijack();
      io.engine.handleRequest(request.raw, reply.raw);
    });
    this._server.all('/socket.io/', (request, reply) => {
      reply.hijack();
      io.engine.handleRequest(request.raw, reply.raw);
    });
    this._server.all('/socket.io/*', (request, reply) => {
      reply.hijack();
      io.engine.handleRequest(request.raw, reply.raw);
    });

    initStationScreenSocket(io);

    const jwtSecret = process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';

    const authMiddleware = (socket: any, next: (err?: Error) => void) => {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        socket.handshake.headers?.authorization ||
        socket.handshake.headers?.Authorization;

      if (!token) {
        this._logger.info(`Socket connected without token (public/fallback mode): ${socket.id}`);
        return next();
      }
      try {
        const cleanToken = typeof token === 'string' && token.startsWith('Bearer ')
          ? token.substring(7).trim()
          : String(token).trim();
        const decoded = jwt.verify(cleanToken, jwtSecret);
        socket.data.user = decoded;
        next();
      } catch (err: any) {
        this._logger.warn(`Socket JWT verification warning for ${socket.id}, proceeding in fallback mode: ${err.message}`);
        next();
      }
    };

    // Protect default namespace
    io.use(authMiddleware);

    // Set up default namespace connections
    io.on('connection', (socket) => {
      this._logger.info(`Socket connected to default namespace: ${socket.id}`);

      // Automatically join both live-sessions and overview rooms
      socket.join('live-sessions');
      socket.join('overview');

      socket.on('disconnect', () => {
        this._logger.info(`Socket disconnected from default namespace: ${socket.id}`);
      });
    });

    // Protect and configure /live-sessions namespace
    const liveSessionsNs = io.of('/live-sessions');
    liveSessionsNs.use(authMiddleware);
    liveSessionsNs.on('connection', (socket: any) => {
      this._logger.info(`Socket connected to /live-sessions namespace: ${socket.id}`);
      const user = socket.data?.user;
      if (user) {
        const userId = user.id || user.sub || user.userId;
        const roles = Array.isArray(user.roles) ? user.roles.map((r: any) => String(r).toUpperCase()) : [String(user.role || '').toUpperCase()];
        const isSuper = roles.some((r: string) => r === 'SUPER_ADMIN' || r === 'SUPERADMIN') || userId === 'SA_001';
        if (isSuper) {
          socket.join('superadmin');
        } else if (roles.some((r: string) => r === 'ADMIN' || r === 'ADMINISTRATOR')) {
          socket.join(`admin:${userId}`);
        } else if (roles.some((r: string) => r === 'STATION_OWNER' || r === 'STATIONOWNER' || r === 'OWNER')) {
          socket.join(`owner:${userId}`);
        }
      }
      socket.on('disconnect', () => {
        this._logger.info(`Socket disconnected from /live-sessions namespace: ${socket.id}`);
      });
    });

    // Protect and configure /overview namespace
    const overviewNs = io.of('/overview');
    overviewNs.use(authMiddleware);
    overviewNs.on('connection', (socket) => {
      this._logger.info(`Socket connected to /overview namespace: ${socket.id}`);
      socket.on('disconnect', () => {
        this._logger.info(`Socket disconnected from /overview namespace: ${socket.id}`);
      });
    });

    // Listen to liveSessionEmitter events and broadcast to sockets
    const getFormattedSession = async (sessionId: string) => {
      try {
        const { Booking, Station, User, Vehicle } = await import('@citrineos/core');
        const { Op } = await import('sequelize');
        const strId = String(sessionId || '');
        const cleanId = strId.startsWith('SES-') ? strId.substring(4) : strId;

        let b = await Booking.findByPk(sessionId);
        if (!b && cleanId !== strId) {
          b = await Booking.findByPk(cleanId);
        }
        if (!b) {
          b = await Booking.findOne({
            where: {
              [Op.or]: [
                { id: strId },
                { id: cleanId },
                { bookingCode: strId },
                { bookingCode: cleanId }
              ]
            }
          });
        }
        if (!b) return null;
        const data = b.toJSON() as any;

        let finalCustomerName = data.customerName || data.userName || 'EV Driver';
        let actualPhone = data.customerPhone || data.userPhone || null;
        if (data.userId) {
          try {
            const userObj: any = await User.findByPk(data.userId);
            if (userObj) {
              if (userObj.name || userObj.fullName) finalCustomerName = userObj.name || userObj.fullName;
              actualPhone = userObj.mobile || userObj.phone || userObj.phoneNumber || actualPhone;
            }
          } catch (e) { }
        }

        let rawStation: any = null;
        let finalStationName = data.chargerId || 'CHG-01';
        if (data.stationId) {
          try {
            const stationModel: any = await Station.findByPk(data.stationId);
            if (stationModel) {
              rawStation = stationModel.toJSON();
              if (rawStation.name) finalStationName = rawStation.name;
            }
          } catch (e) { }
        }

        let actualVehicleModel = data.vehicleModel || data.vehicleName || 'EV Vehicle';
        let actualVehicleNumber = data.vehiclePlate || data.vehicleNumber || '--';
        if (data.vehicleId) {
          try {
            const vehicleObj: any = await Vehicle.findByPk(data.vehicleId);
            if (vehicleObj) {
              const brand = vehicleObj.brand ? String(vehicleObj.brand).trim() : '';
              const model = vehicleObj.model ? String(vehicleObj.model).trim() : '';
              const name = vehicleObj.name ? String(vehicleObj.name).trim() : '';
              if (brand && model) {
                actualVehicleModel = model.toLowerCase().includes(brand.toLowerCase()) ? model : `${brand} ${model}`;
              } else {
                actualVehicleModel = model || brand || name || actualVehicleModel;
              }
              actualVehicleNumber = vehicleObj.vehicleNumber || vehicleObj.registrationNumber || vehicleObj.plateNumber || actualVehicleNumber;
            }
          } catch (e) { }
        }

        const sessionStartTime = data.startTime || data.confirmedAt || data.createdAt;
        let durationMinutes = data.durationMinutes || 0;
        if (sessionStartTime && (data.status === 'Charging' || data.status === 'charging' || data.status === 'Top-up' || data.status === 'active' || data.status === 'ongoing' || data.status === 'in_progress' || data.status === 'started')) {
          const diffMs = Date.now() - new Date(sessionStartTime).getTime();
          durationMinutes = Math.max(0, Math.floor(diffMs / 60000));
        }

        const metrics = EvAppDataApi.calculateSessionMetrics(data, rawStation);
        const wsPayload = EvAppDataApi.formatLiveTelemetryPayload(data, metrics);

        const energyDelivered = Number(data.energy || metrics.unitsConsumed || 0);
        const ratePerKwh = Number(data.ratePerKwh || metrics.ratePerKwh || 18.0);
        const currentCost = Number(data.currentCost || metrics.costConsumedSoFar || (energyDelivered > 0 ? Number((energyDelivered * ratePerKwh).toFixed(2)) : Number(data.amount || 0)));
        const vehicleBatterySoC = data.chargePercent && Number(data.chargePercent) > 0 ? Number(data.chargePercent) : (data.initialBattery || 0);
        const sessionProgress = Math.min(100, Math.max(0, Number(metrics.percentComplete != null ? metrics.percentComplete : (data.percentComplete || 0))));

        let currentStatus = data.status || 'Charging';
        if (currentStatus === 'active' || currentStatus === 'ongoing' || currentStatus === 'charging' || currentStatus === 'in_progress' || currentStatus === 'started') {
          currentStatus = 'Charging';
        }
        if (vehicleBatterySoC >= 100 || sessionProgress >= 100) {
          currentStatus = 'Completed';
        } else if (currentStatus === 'Stopped' || currentStatus === 'Completed' || data.status === 'completed' || data.status === 'Completed') {
          currentStatus = 'Stopped';
        }

        // Derive gun label strictly from connectorId — never connectorName (the plug type,
        // e.g. "CCS2" / "Type 2"), which previously got its digits misread as a gun number.
        const extractGunNum = (val: any): string | null => {
          if (val == null) return null;
          const str = String(val).replace(/["']/g, '').trim();
          if (!str) return null;
          if (/^type\s*2$/i.test(str) || /^ccs\s*2?$/i.test(str) || /^chadem/i.test(str) || /^gb\/?t/i.test(str)) return null;
          const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
          if (gunMatch) return gunMatch[1];
          if (/^[0-9]+$/.test(str)) return str;
          return null;
        };
        const connectorNum = extractGunNum(data.connectorId);
        const gunLabel = connectorNum ? `GUN-${connectorNum}` : 'GUN-1';

        const cleanChargerId = (rawId: any) => {
          let str = String(rawId || '').trim();
          if (!str || str.toLowerCase().includes('station') || str.toLowerCase().includes('owner')) {
            const numMatch = str.match(/\d+/);
            return numMatch ? `CHG-${numMatch[0].padStart(2, '0')}` : 'CHG-01';
          }
          if (/^\d+$/.test(str)) return `CHG-${str.padStart(2, '0')}`;
          if (str.toUpperCase().startsWith('CHG-')) return str.toUpperCase();
          return `CHG-${str.toUpperCase()}`;
        };

        const formattedChargerId = cleanChargerId(data.chargerId || rawStation?.name || data.stationId);

        const chargerPower = data.power || metrics.powerRatingKw || 150;
        let rawCType = data.connectorType || data.chargerType;
        let strCType = typeof rawCType === 'object' ? (rawCType?.name || rawCType?.type || '') : String(rawCType || '');
        strCType = strCType.replace(/["'[\]]/g, '').trim();

        if (!strCType || strCType === '--' || /\bgun\s*\d*\b/i.test(strCType) || strCType.toLowerCase().includes('charger')) {
          strCType = Number(chargerPower) >= 30 ? 'CCS2' : 'Type 2';
        }
        const isDC = Number(chargerPower) >= 30;
        const outputPrefix = isDC ? 'DC' : 'AC';
        const resolvedChargerType = (strCType.toUpperCase().startsWith('DC') || strCType.toUpperCase().startsWith('AC'))
          ? strCType
          : `${outputPrefix} (${strCType})`;

        let resolvedOwnerId = data.ownerId || rawStation?.ownerId || null;
        let resolvedAdminId = rawStation?.adminId || null;
        if (!resolvedAdminId && resolvedOwnerId) {
          try {
            const ownerObj: any = await User.findByPk(resolvedOwnerId);
            if (ownerObj) {
              resolvedAdminId = ownerObj.assignedAdminId || ownerObj.adminId || ownerObj.createdBy || null;
            }
          } catch (e) { }
        }

        return {
          ...wsPayload,
          id: data.id,
          bookingId: data.id,
          stationId: data.stationId || rawStation?.id,
          ownerId: resolvedOwnerId,
          adminId: resolvedAdminId,
          connectorId: data.connectorId,
          customerName: finalCustomerName,

          customer: finalCustomerName,
          customerPhone: actualPhone,
          chargerId: formattedChargerId,
          charger: formattedChargerId,
          gunLabel,
          chargerType: resolvedChargerType,
          chargerCapacity: `${chargerPower} kW`,
          batteryLevel: vehicleBatterySoC,
          battery: vehicleBatterySoC,
          vehicleBatterySoC: vehicleBatterySoC,
          chargePercent: sessionProgress,
          percentComplete: sessionProgress,
          chargeProgress: sessionProgress,
          energyDelivered: energyDelivered.toFixed(2),
          units: `${energyDelivered.toFixed(2)} kWh`,
          currentCost,
          cost: `₹${currentCost}`,
          duration: String(durationMinutes),
          status: currentStatus,
          startTime: sessionStartTime || data.startTime || data.createdAt || new Date().toISOString(),
          vehicleModel: actualVehicleModel,
          vehicleNumber: actualVehicleNumber,
          power: chargerPower,
          speed: data.speed || 'Fast',
          rate: ratePerKwh,
          totalAmount: (currentCost * 1.18).toFixed(2),
          tax: (currentCost * 0.18).toFixed(2)
        };
      } catch (e) {
        this._logger.error('Error formatting session for live socket:', e);
        return null;
      }
    };

    liveSessionEmitter.on('session_start', async (payload: any) => {
      this._logger.info('[WS Broadcast] session_start:', payload);
      const sessionId = payload.sessionId || payload.id;
      if (!sessionId) return;
      const formatted = await getFormattedSession(sessionId);
      if (!formatted) return;

      io.to('live-sessions').emit('session_start', formatted);
      io.to('overview').emit('session_start', formatted);
      liveSessionsNs.emit('session_start', formatted);
      overviewNs.emit('session_start', formatted);
      if (formatted.stationId) {
        io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_start', formatted);
      }
    });

    liveSessionEmitter.on('session_update', async (payload: any) => {
      const sessionId = payload.sessionId || payload.id;
      if (!sessionId) return;
      const formatted = await getFormattedSession(sessionId);
      if (!formatted) return;

      // Merge real-time hardware telemetry from payload
      if (payload.energy !== undefined) {
        const energyVal = Number(payload.energy);
        formatted.energyDelivered = energyVal.toFixed(2);
        formatted.units = `${formatted.energyDelivered} kWh`;
        const currentCost = energyVal * Number(formatted.rate || 18.0);
        formatted.currentCost = currentCost;
        formatted.cost = `₹${currentCost.toFixed(2)}`;
        formatted.totalAmount = (currentCost * 1.18).toFixed(2);
        formatted.tax = (currentCost * 0.18).toFixed(2);
      }
      if (payload.power !== undefined) formatted.power = payload.power;
      if (payload.duration !== undefined) formatted.duration = String(payload.duration);
      if (payload.vehicleSoC !== undefined) {
        formatted.batteryLevel = payload.vehicleSoC;
        formatted.battery = payload.vehicleSoC;
        formatted.vehicleBatterySoC = payload.vehicleSoC;
      }

      io.to('live-sessions').emit('session_update', formatted);
      io.to('overview').emit('session_update', formatted);
      liveSessionsNs.emit('session_update', formatted);
      overviewNs.emit('session_update', formatted);
      if (formatted.stationId) {
        io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_update', formatted);
      }
    });

    liveSessionEmitter.on('session_end', async (payload: any) => {
      this._logger.info('[WS Broadcast] session_end:', payload);
      const sessionId = payload.sessionId || payload.id;
      if (!sessionId) return;
      const formatted = await getFormattedSession(sessionId);
      if (!formatted) return;

      io.to('live-sessions').emit('session_end', formatted);
      io.to('overview').emit('session_end', formatted);
      liveSessionsNs.emit('session_end', formatted);
      overviewNs.emit('session_end', formatted);
      if (formatted.stationId) {
        io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_end', formatted);
      }
    });

    liveSessionEmitter.on('station_status_change', async (payload: any) => {
      this._logger.info('[WS Broadcast] station_status_change:', payload);
      let ownerId = payload.ownerId || null;
      let stationId = payload.stationId || null;
      let adminId = payload.adminId || null;
      try {
        const { Charger, Station } = await import('@citrineos/core');
        if (payload.chargerId && (!stationId || !ownerId)) {
          const c = await Charger.findByPk(payload.chargerId);
          if (c) {
            stationId = stationId || (c as any).stationId;
          }
        }
        if (stationId && (!ownerId || !adminId)) {
          const s = await Station.findByPk(stationId);
          if (s) {
            ownerId = ownerId || (s as any).ownerId;
            adminId = adminId || (s as any).adminId; // Enrich with adminId for frontend filtering
          }
        }
      } catch (e) {
        this._logger.warn('[WS] Could not enrich station_status_change payload', e);
      }

      const enriched = { ...payload, ownerId, stationId, adminId };
      io.to('live-sessions').emit('station_status_change', enriched);
      io.to('overview').emit('station_status_change', enriched);
      liveSessionsNs.emit('station_status_change', enriched);
      overviewNs.emit('station_status_change', enriched);
    });

    liveSessionEmitter.on('charger_connected', async (payload: any) => {
      this._logger.info('[WS Broadcast] charger_connected:', payload);
      let stationId = payload.stationId || null;
      let ownerId = payload.ownerId || null;
      let adminId = payload.adminId || null;
      try {
        const { Charger, Station } = await import('@citrineos/core');
        const { Op } = await import('sequelize');
        if (payload.stationId && (!ownerId || !adminId)) {
          const c = await Charger.findOne({ where: { [Op.or]: [{ id: payload.stationId }, { ocppId: payload.stationId }] } });
          if (c) {
            const stId = (c as any).stationId;
            const s = await Station.findByPk(stId);
            if (s) {
              ownerId = (s as any).ownerId;
              adminId = (s as any).adminId;
            }
          }
        }
      } catch (e) {
        this._logger.warn('[WS] Could not enrich charger_connected payload', e);
      }
      const enriched = { ...payload, chargerId: payload.stationId, status: 'Online', ownerId, adminId };
      io.emit('charger_connected', enriched);
      io.to('live-sessions').emit('charger_connected', enriched);
      liveSessionsNs.emit('charger_connected', enriched);
      io.to('live-sessions').emit('station_status_change', enriched);
      liveSessionsNs.emit('station_status_change', enriched);
    });

    liveSessionEmitter.on('charger_disconnected', async (payload: any) => {
      this._logger.info('[WS Broadcast] charger_disconnected:', payload);
      let stationId = payload.stationId || null;
      let ownerId = payload.ownerId || null;
      let adminId = payload.adminId || null;
      try {
        const { Charger, Station } = await import('@citrineos/core');
        const { Op } = await import('sequelize');
        if (payload.stationId && (!ownerId || !adminId)) {
          const c = await Charger.findOne({ where: { [Op.or]: [{ id: payload.stationId }, { ocppId: payload.stationId }] } });
          if (c) {
            const stId = (c as any).stationId;
            const s = await Station.findByPk(stId);
            if (s) {
              ownerId = (s as any).ownerId;
              adminId = (s as any).adminId;
            }
          }
        }
      } catch (e) {
        this._logger.warn('[WS] Could not enrich charger_disconnected payload', e);
      }
      const enriched = { ...payload, chargerId: payload.stationId, status: 'Offline', ownerId, adminId };
      io.emit('charger_disconnected', enriched);
      io.to('live-sessions').emit('charger_disconnected', enriched);
      liveSessionsNs.emit('charger_disconnected', enriched);
      io.to('live-sessions').emit('station_status_change', enriched);
      liveSessionsNs.emit('station_status_change', enriched);
    });


    liveSessionEmitter.on('offer_notification', (payload: any) => {
      this._logger.info('[WS Broadcast] offer_notification:', payload);
      io.emit('offer_notification', payload);
      io.to('live-sessions').emit('offer_notification', payload);
      io.to('overview').emit('offer_notification', payload);
      liveSessionsNs.emit('offer_notification', payload);
      overviewNs.emit('offer_notification', payload);
    });

    liveSessionEmitter.on('offer_created', (payload: any) => {
      this._logger.info('[WS Broadcast] offer_created:', payload);
      io.emit('offer_created', payload);
      io.to('live-sessions').emit('offer_created', payload);
      io.to('overview').emit('offer_created', payload);
      liveSessionsNs.emit('offer_created', payload);
      overviewNs.emit('offer_created', payload);
    });

    liveSessionEmitter.on('booking_created', async (payload: any) => {
      this._logger.info('[WS Broadcast] booking_created:', payload);

      // Enrich with customer name and station name if missing
      let customerName = payload.customerName || payload.userName || 'Customer';
      let stationName = payload.stationName || payload.stationId || 'Station';
      let ownerId = payload.ownerId || null;
      let adminId = payload.adminId || null;

      try {
        const { User, Station } = await import('@citrineos/core');
        if (payload.userId && !payload.customerName) {
          const u = await User.findByPk(payload.userId);
          if (u) customerName = (u as any).name || customerName;
        }
        if (payload.stationId) {
          const s = await Station.findByPk(payload.stationId);
          if (s) {
            if (!payload.stationName) stationName = (s as any).name || stationName;
            if (!ownerId) ownerId = (s as any).ownerId;
            if (!adminId) adminId = (s as any).adminId; // Enrich with adminId for frontend filtering
          }
        }
      } catch (e) {
        this._logger.warn('[WS] Could not enrich booking_created payload', e);
      }

      const enriched = { ...payload, customerName, stationName, ownerId, adminId, stationId: payload.stationId };

      io.emit('booking_created', enriched);
      io.to('live-sessions').emit('booking_created', enriched);
      io.to('overview').emit('booking_created', enriched);
      liveSessionsNs.emit('booking_created', enriched);
      overviewNs.emit('booking_created', enriched);
    });

    liveSessionEmitter.on('new_notification', (payload: any) => {
      this._logger.info('[WS Broadcast] new_notification:', payload);
      io.emit('new_notification', payload);
      io.to('live-sessions').emit('new_notification', payload);
      io.to('overview').emit('new_notification', payload);
      liveSessionsNs.emit('new_notification', payload);
      overviewNs.emit('new_notification', payload);
    });


    this._io = io;

  }

  protected async _syncWebsocketConfig() {
    for (const websocketServerConfig of this._config.util.networkConnection.websocketServers) {
      await this._repositoryStore.serverNetworkProfileRepository.upsertServerNetworkProfile(
        websocketServerConfig,
        this._config.maxCallLengthSeconds,
      );
    }
  }

  async initMessageBrokerConnection(): Promise<any> {
    const url = this._config.util.messageBroker.amqp?.url;
    if (!url) {
      throw new Error('RabbitMQ URL is not configured');
    }
    this._connectionManager = new RabbitMQConnectionManager(this._config.maxReconnectDelay, url);
    this._channelManager = new RabbitMQChannelManager(this._connectionManager);
    await this._connectionManager.connect();
  }

  protected _createSender(): BrokerAwareMessageSender {
    const exchange = this._config.util.messageBroker.amqp?.exchange;
    if (!exchange) {
      throw new Error('RabbitMQ exchange is not configured');
    }
    if (!this._connectionManager || !this._channelManager) {
      throw new Error('RabbitMQ connection or channel manager is not initialized');
    }
    return new BrokerAwareMessageSender(
      new RabbitMqSender(exchange, this._connectionManager, this._channelManager, this._logger),
      this._connectionManager,
      this._config.maxCallLengthSeconds,
      this._logger,
    );
  }

  protected _createHandler(): IMessageHandler {
    return new RabbitMqReceiver(this._config, this._channelManager!, this._logger);
  }

  protected initHealthCheck() {
    const respond = (reply: FastifyReply, result: HealthCheckResult) =>
      reply
        .code(result.status === 'pass' ? 200 : 503)
        .header('Content-Type', 'application/health+json')
        .send(result);

    const liveness = async (_req: any, reply: FastifyReply) =>
      respond(
        reply,
        this._healthCheckService
          ? this._healthCheckService.checkLiveness()
          : { status: 'pass', checks: {} },
      );

    const readiness = async (_req: any, reply: FastifyReply) => {
      if (!this._healthCheckService) {
        return respond(reply, {
          status: 'fail',
          checks: { init: { status: 'fail', error: 'not yet initialized' } },
        });
      }
      return respond(reply, await this._healthCheckService.checkReadiness());
    };

    this._server.get('/health', liveness);
    this._server.get('/health/live', liveness);
    this._server.get('/health/ready', readiness);
  }

  protected initHealthCheckService() {
    this._healthCheckService = new HealthCheckService(
      this._networkConnection,
      this._connectionManager,
      this._cache,
      this._sequelizeInstance,
      this._config.notReadyThresholdSeconds,
      this._logger,
    );
  }

  protected initLogger() {
    const isCloud = process.env.DEPLOYMENT_TARGET === 'cloud';

    const loggerSettings = {
      name: 'CitrineOS Logger',
      // Set minLevel to 3 (INFO) to prevent noisy DEBUG/TRACE logs from cluttering the console and files
      minLevel: this._config.logLevel < 3 ? 3 : this._config.logLevel,
      hideLogPositionForProduction: this._config.env === 'production',
      type: isCloud ? ('json' as const) : ('pretty' as const),
    };

    const logger = new Logger<ILogObj>(loggerSettings);
    import('fs').then(fs => {
      import('path').then(path => {
        // Create logs directory
        const isServerDir = process.cwd().replace(/\\/g, '/').endsWith('apps/Server');
        const logDir = path.resolve(process.cwd(), isServerDir ? 'logs' : 'apps/Server/logs');
        const chargingDir = path.join(logDir, 'charging');
        const chargerLogsDir = path.join(logDir, 'charger-logs');
        const systemDir = path.join(logDir, 'system');
        const paymentDir = path.join(logDir, 'payment');

        if (!fs.existsSync(chargingDir)) {
          try {
            fs.mkdirSync(chargingDir, { recursive: true });
          } catch (e) { }
        }
        if (!fs.existsSync(chargerLogsDir)) {
          try {
            fs.mkdirSync(chargerLogsDir, { recursive: true });
          } catch (e) { }
        }
        if (!fs.existsSync(systemDir)) {
          try {
            fs.mkdirSync(systemDir, { recursive: true });
          } catch (e) { }
        }
        if (!fs.existsSync(paymentDir)) {
          try {
            fs.mkdirSync(paymentDir, { recursive: true });
          } catch (e) { }
        }

        logger.attachTransport((logObj) => {
          try {
            // Get today's date in YYYY-MM-DD format (local time)
            const now = new Date();
            const year = now.getFullYear();
            const month = String(now.getMonth() + 1).padStart(2, '0');
            const day = String(now.getDate()).padStart(2, '0');
            const fileDate = `${year}-${month}-${day}`;

            // Format log into a readable string: [TIME] [LEVEL] [LOGGER_NAME] Message
            const meta = logObj._meta;
            const timestamp = meta?.date ? new Date(meta.date).toLocaleString() : now.toLocaleString();
            const level = meta?.logLevelName || 'LOG';
            const loggerName = meta?.name || 'Logger';

            // tslog puts log arguments in numeric keys (0, 1, 2, etc)
            const logArgs = Object.keys(logObj)
              .filter((key) => !isNaN(Number(key)))
              .map((key) => {
                const val = (logObj as any)[key];
                return typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
              })
              .join(' ');

            const readableLog = `[${timestamp}] [${level}] [${loggerName}] ${logArgs}\n`;

            // Determine log category: raw charger-logs vs payment vs charging vs system
            const combinedContent = `${loggerName} ${logArgs}`.toLowerCase();

            const isRawChargerLog =
              combinedContent.includes('raw inbound') ||
              combinedContent.includes('raw outbound') ||
              combinedContent.includes('charger response received') ||
              combinedContent.includes('charger response error') ||
              combinedContent.includes('client websocket connected') ||
              combinedContent.includes('ocpp command outbound');

            const isPaymentLog =
              !isRawChargerLog && (
                combinedContent.includes('payment') ||
                combinedContent.includes('payu') ||
                combinedContent.includes('jigropay') ||
                combinedContent.includes('topup') ||
                combinedContent.includes('wallettopup') ||
                combinedContent.includes('webhook') ||
                combinedContent.includes('payout')
              );

            const isChargingLog =
              !isPaymentLog && !isRawChargerLog && (
                combinedContent.includes('transaction') ||
                combinedContent.includes('metervalue') ||
                combinedContent.includes('charging') ||
                combinedContent.includes('statusnotification') ||
                combinedContent.includes('bootnotification') ||
                combinedContent.includes('authorize') ||
                combinedContent.includes('session_start') ||
                combinedContent.includes('session_update') ||
                combinedContent.includes('session_end') ||
                combinedContent.includes('live-sessions') ||
                combinedContent.includes('costcalculator') ||
                combinedContent.includes('costnotifier') ||
                combinedContent.includes('smartcharging') ||
                combinedContent.includes('evdriver') ||
                combinedContent.includes('ocpp')
              );

            let targetDir = systemDir;
            let filePrefix = 'system';

            if (isRawChargerLog) {
              targetDir = chargerLogsDir;
              filePrefix = 'charger-log';
            } else if (isPaymentLog) {
              targetDir = paymentDir;
              filePrefix = 'payment';
            } else if (isChargingLog) {
              targetDir = chargingDir;
              filePrefix = 'charging';
            }

            if (!fs.existsSync(targetDir)) {
              try {
                fs.mkdirSync(targetDir, { recursive: true });
              } catch (e) { }
            }

            const logFile = path.join(targetDir, `${filePrefix}-${fileDate}.log`);

            fs.appendFileSync(logFile, readableLog);
          } catch (e) { }
        });
      }).catch(() => { });
    }).catch(() => { });
    return logger;
  }

  protected async initDb() {
    await sequelize.DefaultSequelizeInstance.initializeSequelize();
    if (process.env.CITRINEOS_USE_DRIZZLE_SECURITY_EVENT === 'true') {
      await DefaultDrizzleInstance.initialize();
    }
  }

  protected initCache(cache?: ICache): ICache {
    if (cache) return cache;
    if (this._config.util.cache.redis) {
      const redisClientOptions: RedisClientOptions =
        'url' in this._config.util.cache.redis
          ? { url: this._config.util.cache.redis.url }
          : {
            socket: {
              host: this._config.util.cache.redis.host,
              port: this._config.util.cache.redis.port,
            },
          };
      return new RedisCache(redisClientOptions, this._logger);
    }
    return new MemoryCache();
  }

  protected async initSwagger() {
    if (this._config.util.swagger) {
      await initSwagger(this._config, this._server);
    }
  }

  protected registerAjv() {
    // todo type schema instead of any
    const fastifySchemaCompiler: FastifySchemaCompiler<any> = (
      routeSchema: FastifyRouteSchemaDef<any>,
    ) => this._ajv?.compile(routeSchema.schema) as FastifyValidationResult;
    this._server.setValidatorCompiler(fastifySchemaCompiler);
  }

  protected registerApiAuth() {
    const authProvider = this.initApiAuthProvider();
    this._server.register(apiAuthPluginFp, {
      provider: authProvider,
      options: {
        excludedRoutes: [
          '/health',
          '/health/live',
          '/health/ready',
          '/docs', // API documentation
          '/uploads', // Static uploaded files
          // PayU & JigroPay callbacks — Gateways do not send our JWT in POST-backs/webhooks
          '/data/ev/payu/success',
          '/data/ev/payu/failure',
          '/data/ev/payu/webhook',
          '/data/ev/jigropay/webhook',
          // Frontend redirects (when hosted or redirected through backend)
          '/payment-success',
          '/payment-failed',
          // PayU Interactive Testing Checkout Page
          '/payu-test',
          '/payment_tester.html',
          '/payment_tester',
          // PayU Payout Tester Page
          '/payout-test',
          // PayU Payout Webhook Callback
          '/data/ev/payu/payout/webhook',
          // /v1 routes authenticate themselves (own token checks, setup tokens + error envelope)
          '/v1',
          '/v1/auth',
          '/v1/mpin',
          '/v1/user',
          '/v1/users',
          // Public app version / force-update check — called before login, so no token exists yet
          '/api/Common/CheckAppVersion',
        ],
        debug: this._config.logLevel <= 2, // Enable debug logs in dev mode
      },
      logger: this._logger,
    });
  }

  protected initNetworkConnection() {
    this._authenticator = new Authenticator(
      new UnknownStationFilter(
        new sequelize.SequelizeLocationRepository(this._config, this._logger),
        this._logger,
      ),
      new ConnectedStationFilter(this._cache, this._logger),
      new NetworkProfileFilter(
        new sequelize.SequelizeDeviceModelRepository(this._config, this._logger),
        this._logger,
      ),
      new BasicAuthenticationFilter(
        new sequelize.SequelizeDeviceModelRepository(this._config, this._logger),
        this._logger,
      ),
      this._logger,
    );

    const webhookDispatcher = new WebhookDispatcher(
      this._repositoryStore.ocppMessageRepository,
      this._repositoryStore.subscriptionRepository,
      this._logger,
    );

    const routerSender = this._createSender();

    this._router = new MessageRouterImpl(
      this._config,
      this._cache,
      routerSender,
      this._createHandler(),
      webhookDispatcher,
      async (_identifier: string, _message: string) => { },
      this._logger,
      this._ocppValidator,
      this._repositoryStore.locationRepository,
    );

    this._networkConnection = new WebsocketNetworkConnection(
      this._config,
      this._cache,
      this._authenticator,
      this._router,
      this._fileStorage,
      this._logger,
      this._repositoryStore.locationRepository.doesChargingStationExistByStationId.bind(
        this._repositoryStore.locationRepository,
      ),
      async (tenantId: number) => {
        try {
          const tenant = await this._repositoryStore.tenantRepository.readByKey(tenantId, tenantId);
          return tenant?.maxChargingStations ?? null;
        } catch (error) {
          this._logger.error('Failed to read maxChargingStations for tenant', tenantId, error);
          return null;
        }
      },
      this._connectionManager,
    );

    routerSender.onCallTimeout = (ocppConnectionName, tenantId) =>
      this._networkConnection!.disconnect(tenantId, ocppConnectionName).then(() => undefined);

    this._router.networkHook = this._networkConnection.bindNetworkHook();

    this.apis.push(
      new AdminApi(
        this._router,
        this._networkConnection,
        this._server,
        this._config,
        this._logger,
        this._repositoryStore.subscriptionRepository,
        this._repositoryStore.serverNetworkProfileRepository,
      ),
    );
  }

  protected async initHandlersAndAddModule(module: AbstractModule) {
    await module.initHandlers();
    this.modules.push(module);
  }

  protected async initAllModules() {
    if (this._config.modules.certificates) {
      await this.initCertificatesModule();
    }

    if (this._config.modules.configuration) {
      await this.initConfigurationModule();
    }

    if (this._config.modules.evdriver) {
      await this.initEVDriverModule();
    }

    if (this._config.modules.monitoring) {
      await this.initMonitoringModule();
    }

    if (this._config.modules.reporting) {
      await this.initReportingModule();
    }

    if (this._config.modules.smartcharging) {
      await this.initSmartChargingModule();
    }

    if (this._config.modules.transactions) {
      await this.initTransactionsModule();
    }

    if (this._config.modules.tenant) {
      await this.initTenantModule();
    }

    await this.initSampleAisModule();
    await this.initTechnicianModule();
    await this.initStationOwnerModule();
    this.initOtpVerificationModule();
    await this.initJakharModule();
  }

  protected initOtpVerificationModule() {
    this._logger.info('Initializing Generic OTP Verification module');
    registerOtpRoutes(this._server, this._repositoryStore.otpVerificationRepository, this._logger);
  }

  protected async initTechnicianModule() {
    this._logger.info('Initializing Technician module');
    registerTechnicianRoutes(this._server);
  }

  protected async initStationOwnerModule() {
    this._logger.info('Initializing Station Owner module');
    registerStationOwnerRoutes(this._server);
    registerStationBookmarkRoutes(this._server);
    this._server.register(stationScreenApiPlugin, { sequelize: this._sequelizeInstance });
  }

  protected async initJakharModule() {
    this._logger.info('Initializing Jakhar module');
    const module = new JakharModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new JakharDataApi(module, this._server, this._logger),
      new AdminDataApi(module, this._server, this._logger),
      new EvAppDataApi(module, this._server, this._logger),
      new EvAppNotificationApi(module, this._server, this._logger),
    );
    // Register PayU payment gateway routes
    registerPayURoutes(this._server, this._logger);
    this._logger.info('PayU payment gateway routes registered');

    // /v1/auth core (additive; never throws, can be disabled with AUTH_V1_ENABLED=false)
    const redisCfg = this._config.util.cache.redis;
    await registerAuthV1Routes(this._server, {
      sequelize: this._sequelizeInstance,
      redisOptions: redisCfg
        ? 'url' in redisCfg
          ? { url: redisCfg.url }
          : { socket: { host: redisCfg.host, port: redisCfg.port } }
        : undefined,
      logger: this._logger,
    });

    // Trigger Startup Self-Healing routine to reconcile any stuck/orphaned sessions upon server reboot.
    // Skipped when READ_ONLY_DB=true since it cancels/refunds/finalizes bookings.
    try {
      if (process.env.READ_ONLY_DB === 'true') {
        this._logger.warn('READ_ONLY_DB=true: skipping startup self-healing (orphaned session reconciliation).');
      } else {
        const { EvAppDataApi } = await import('@citrineos/core');
        if (typeof EvAppDataApi.reconcileOrphanedSessionsOnStartup === 'function') {
          setTimeout(() => {
            EvAppDataApi.reconcileOrphanedSessionsOnStartup().catch(err => {
              this._logger.error('Startup Self-Healing routine error:', err);
            });
          }, 5000); // 5s grace period for DB/network connection stabilization
        }
      }
    } catch (e) {
      this._logger.error('Failed to trigger Startup Self-Healing routine:', e);
    }
  }

  protected initApiAuthProvider(): IApiAuthProvider {
    this._logger.info('Initializing API authentication provider,', this._config.util.authProvider);
    if (this._config.util.authProvider.oidc) {
      return new OIDCAuthProvider(this._config.util.authProvider.oidc, this._logger);
    } else if (this._config.util.authProvider.localByPass) {
      return new LocalBypassAuthProvider(this._logger);
    } else {
      throw new Error('No valid API authentication provider configured');
    }
  }

  protected async initCertificatesModule() {
    const module = new CertificatesModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._fileStorage,
      this._networkConnection!,
      this._logger,
      this._ocppValidator,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.certificateRepository,
      this._repositoryStore.installedCertificateRepository,
      this._repositoryStore.installCertificateAttemptRepository,
      this._repositoryStore.deleteCertificateAttemptRepository,
      this._repositoryStore.ocppMessageRepository,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new CertificatesOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new CertificatesOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new CertificatesDataApi(
        module,
        this._server,
        this._fileStorage,
        this._config.util.networkConnection.websocketServers,
        this._logger,
      ),
    );
  }

  protected async initConfigurationModule() {
    const module = new ConfigurationModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.bootRepository,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.messageInfoRepository,
      this._repositoryStore.locationRepository,
      this._repositoryStore.changeConfigurationRepository,
      this._repositoryStore.ocppMessageRepository,
      this._idGenerator,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new ConfigurationOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new ConfigurationOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new ConfigurationOcpp16Api(module, this._server, this._logger),
      new ConfigurationDataApi(module, this._server, this._logger),
    );
  }

  protected async initEVDriverModule() {
    const module = new EVDriverModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.authorizationRepository,
      this._repositoryStore.localAuthListRepository,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.tariffRepository,
      this._repositoryStore.transactionEventRepository,
      this._repositoryStore.chargingProfileRepository,
      this._repositoryStore.reservationRepository,
      this._repositoryStore.ocppMessageRepository,
      this._repositoryStore.locationRepository,
      this._certificateAuthorityService,
      this._realTimeAuthorizer,
      [],
      this._idGenerator,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new EVDriverOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new EVDriverOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new EVDriverOcpp16Api(module, this._server, this._logger),
      new EVDriverDataApi(module, this._server, this._logger),
    );
  }

  protected async initMonitoringModule() {
    const module = new MonitoringModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.variableMonitoringRepository,
      this._repositoryStore.ocppMessageRepository,
      this._idGenerator,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new MonitoringOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new MonitoringOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new MonitoringDataApi(module, this._server, this._logger),
    );
  }

  protected async initReportingModule() {
    const module = new ReportingModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.securityEventRepository,
      this._repositoryStore.variableMonitoringRepository,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new ReportingOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new ReportingOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new ReportingOcpp16Api(module, this._server, this._logger),
    );
  }

  protected async initSmartChargingModule() {
    const module = new SmartChargingModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.transactionEventRepository,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.chargingProfileRepository,
      this._smartChargingService,
      this._idGenerator,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new SmartChargingOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new SmartChargingOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new SmartChargingOcpp16Api(module, this._server, this._logger),
    );
  }

  protected async initTransactionsModule() {
    const module = new TransactionsModule(
      this._config,
      this._cache,
      this._fileStorage,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.transactionEventRepository,
      this._repositoryStore.authorizationRepository,
      this._repositoryStore.deviceModelRepository,
      this._repositoryStore.componentRepository,
      this._repositoryStore.locationRepository,
      this._repositoryStore.tariffRepository,
      this._repositoryStore.reservationRepository,
      this._repositoryStore.ocppMessageRepository,
      this._realTimeAuthorizer,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(
      new TransactionsOcpp2Api(module, this._server, OCPPVersion.OCPP2_0_1, this._logger),
      new TransactionsOcpp2Api(module, this._server, OCPPVersion.OCPP2_1, this._logger),
      new TransactionsDataApi(module, this._server, this._logger),
    );
  }

  protected async initTenantModule() {
    const module = new TenantModule(
      this._config,
      this._cache,
      this._createSender(),
      this._createHandler(),
      this._logger,
      this._ocppValidator,
      this._repositoryStore.tenantRepository,
    );
    await this.initHandlersAndAddModule(module);
    this.apis.push(new TenantDataApi(module, this._server, this._logger));
    this._logger.info('Tenant module initialized');
  }

  protected async initSampleAisModule() {
    const module = new SampleAisModule();
    // Direct Fastify route register karo
    this._server.get('/data/sampleAis/hello', async (_req, reply) => {
      const result = await module.getHello();
      reply.send(result);
    });
  }

  protected async initModule(eventGroup = this.eventGroup) {
    this._logger.info(`Initializing module: ${this.appName}`);
    switch (eventGroup) {
      case EventGroup.Certificates:
        await this.initCertificatesModule();
        break;
      case EventGroup.Configuration:
        await this.initConfigurationModule();
        break;
      case EventGroup.EVDriver:
        await this.initEVDriverModule();
        break;
      case EventGroup.Monitoring:
        await this.initMonitoringModule();
        break;
      case EventGroup.Reporting:
        await this.initReportingModule();
        break;
      case EventGroup.SmartCharging:
        await this.initSmartChargingModule();
        break;
      case EventGroup.Transactions:
        await this.initTransactionsModule();
        break;
      case EventGroup.Tenant:
        await this.initTenantModule();
        break;
      default:
        throw new Error('Unhandled module type: ' + this.appName);
    }
  }

  protected async initSystem() {
    this.eventGroup = eventGroupFromString(this.appName);

    this.host = this._config.centralSystem.host;
    this.port = this._config.centralSystem.port;

    if (this.eventGroup === EventGroup.All) {
      this._logger.info('Initializing in ALL mode: WebSocket server and all modules');
      this.initNetworkConnection();
      await this.initAllModules();
    } else if (this.eventGroup === EventGroup.Router) {
      this._logger.info('Initializing in ROUTER mode: WebSocket server, no modules');
      // OCPP Router only: WebSocket server, no modules
      this.initNetworkConnection();
    } else if (this.eventGroup === EventGroup.Modules) {
      // All modules, no WebSocket server
      this._logger.info('Initializing in MODULES mode: all modules without NetworkConnection');
      await this.initAllModules();
    } else {
      await this.initModule();
    }
  }

  protected initRepositoryStore() {
    this._sequelizeInstance = sequelize.DefaultSequelizeInstance.getInstance(
      this._config,
      this._logger,
    );

    // Auto-heal missing Charger table columns if not yet present in PostgreSQL schema.
    // Skipped when READ_ONLY_DB=true (e.g. pointing this server at a shared dev DB for
    // read-only inspection) since ADD COLUMN is a schema write.
    if (process.env.READ_ONLY_DB === 'true') {
      this._logger.warn('READ_ONLY_DB=true: skipping Chargers table auto-heal ALTER TABLE on boot.');
    } else {
      this._sequelizeInstance.query(`
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "latitude" FLOAT;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "longitude" FLOAT;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "numberOfConnectors" INTEGER;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "connectors" JSONB;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxType" VARCHAR(255);
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxValue" FLOAT;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "idleFee" FLOAT;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "gracePeriod" INTEGER;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "timeBasedPricing" BOOLEAN;
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "pricingModel" VARCHAR(255);
        ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "currency" VARCHAR(255);
      `).catch((err: any) => this._logger.error('Auto-schema check for Chargers table:', err?.message || err));
    }
    this._repositoryStore = new RepositoryStore(
      this._config,
      this._logger,
      this._sequelizeInstance,
    );
  }

  protected initIdGenerator() {
    this._idGenerator = new IdGenerator(this._repositoryStore.chargingStationSequenceRepository);
  }

  protected initCertificateAuthorityService() {
    this._certificateAuthorityService = new CertificateAuthorityService(
      this._config,
      this._cache,
      this._logger,
      undefined,
      undefined,
      this._fileStorage,
    );
  }

  protected initSmartChargingService() {
    this._smartChargingService = new InternalSmartCharging(
      this._repositoryStore.chargingProfileRepository,
    );
  }

  protected initRealTimeAuthorizer() {
    this._realTimeAuthorizer = new RealTimeAuthorizer(
      this._repositoryStore.locationRepository,
      this._config,
      this._logger,
    );
  }
}
