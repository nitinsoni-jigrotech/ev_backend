import { buildRouteContainer } from '../common/http/routeUtils.js';
import { createHealthRouter } from '../common/docs/healthRouter.js';
import { createOcppRouter } from '../ocpp/routes/ocpp.routes.js';
import { createAuthRouter } from '../auth/routes/auth.routes.js';
import { createEvRouter } from '../ev-app/routes/ev.routes.js';
import { createPayuRouter } from '../payments/routes/payments.routes.js';
import { createAdminRouter } from '../admin/routes/admin.routes.js';
import { createSuperadminRouter } from '../superadmin/routes/superadmin.routes.js';
import { createCrmRouter } from '../crm/index.js';
import { createStationOwnerRouter } from '../station-owner/routes/stationOwner.routes.js';
import { createTechnicianRouter } from '../technician/routes/technician.routes.js';
import { createStationScreenRouter } from '../station-screen/routes/stationScreen.routes.js';
import { createSwaggerRouter } from '../common/docs/swaggerRouter.js';

export function registerRoutes(app, deps = {}) {
  const container = deps.container || buildRouteContainer(deps);

  const hasExplicitSwaggerOpt = Object.prototype.hasOwnProperty.call(deps, 'swaggerConfig');
  const swaggerConfig = hasExplicitSwaggerOpt
    ? deps.swaggerConfig
    : container.systemConfig && Object.prototype.hasOwnProperty.call(container.systemConfig, 'util')
      ? container.systemConfig.util?.swagger
      : { path: process.env.SWAGGER_PATH || '/docs', exposeData: true, exposeMessage: true };

  const swaggerRouter = createSwaggerRouter({ swaggerConfig, logger: container.logger });

  const routers = {
    health: createHealthRouter(container),
    swagger: swaggerRouter,
    auth: createAuthRouter(container),
    payu: createPayuRouter(container),
    ev: createEvRouter(container),
    ocpp: createOcppRouter(container),
    crm: createCrmRouter(container),
    superadmin: createSuperadminRouter(container),
    admin: createAdminRouter(container),
    stationOwner: createStationOwnerRouter(container),
    technician: createTechnicianRouter(container),
    stationScreen: createStationScreenRouter(container),
  };

  app.use(routers.health);
  if (routers.swagger) {
    app.use(routers.swagger);
  }
  app.use(routers.auth);
  app.use(routers.payu);
  app.use(routers.ev);
  app.use(routers.ocpp);
  app.use(routers.crm);
  app.use(routers.superadmin);
  app.use(routers.admin);
  app.use(routers.stationOwner);
  app.use(routers.technician);
  app.use(routers.stationScreen);

  return { container, routers };
}

export * from '../common/http/routeUtils.js';
export * from '../common/docs/healthRouter.js';
export * from '../ocpp/routes/ocpp.routes.js';
export * from '../auth/routes/auth.routes.js';
export * from '../ev-app/routes/ev.routes.js';
export * from '../payments/routes/payments.routes.js';
export * from '../admin/routes/admin.routes.js';
export * from '../superadmin/routes/superadmin.routes.js';
export * from '../crm/routes/crm.routes.js';
export * from '../station-owner/routes/stationOwner.routes.js';
export * from '../technician/routes/technician.routes.js';
export * from '../station-screen/routes/stationScreen.routes.js';
export * from '../common/docs/swaggerRouter.js';
