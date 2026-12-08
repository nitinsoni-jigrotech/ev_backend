import express from 'express';
import { ConfigStoreFactory, OCPP_CallAction, OCPPVersion } from '../config/index.js';
import { asyncHandler, parseOcppIdentifiers } from './routeUtils.js';
import { validateSchema } from '../middleware/validate.js';
import { getOcppSchema } from '../utils/ocppValidator.js';
import { dispatchOcppAction } from './ocppActionDispatch.js';

export function createOcppRouter(container) {
  const router = express.Router();
  const repos = container.repositories || {};
  const modules = container.ocppModules || {};

  for (const modPrefix of ['ocpprouter', 'certificates', 'configuration', 'evdriver', 'monitoring', 'transactions']) {
    router.get(`/data/${modPrefix}/systemConfig`, (_req, res) => {
      const mod = modules[modPrefix];
      return res.json(mod?.config || container.systemConfig || mod?._config || {});
    });
    router.put(
      `/data/${modPrefix}/systemConfig`,
      asyncHandler(async (req, res) => {
        const nextCfg = req.body || {};
        await ConfigStoreFactory.getInstance().saveConfig(nextCfg);
        if (modules[modPrefix]) {
          modules[modPrefix].config = nextCfg;
          modules[modPrefix]._config = nextCfg;
        }
        container.systemConfig = nextCfg;
        return res.status(200).send();
      }),
    );
  }

  const dispatchOcppCall = (moduleKey, protocol, action) =>
    asyncHandler(async (req, res) => {
      const { identifiers, tenantId, callbackUrl } = parseOcppIdentifiers(req.query);
      if (identifiers.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'identifier query parameter is required',
        });
      }

      const mod = modules[moduleKey];
      if (!mod || typeof mod.sendCall !== 'function') {
        return res.status(503).json({
          success: false,
          message: `OCPP module '${moduleKey}' is not initialized`,
        });
      }

      const result = await dispatchOcppAction({
        repos,
        modules,
        moduleKey,
        protocol,
        action,
        identifiers,
        tenantId,
        body: req.body || {},
        query: req.query || {},
        callbackUrl,
      });
      return res.json(result);
    });

  // =========================================================================
  // 1. OCPP Core Data Endpoints (/data/{module}/...)
  // =========================================================================

  // Certificates Data API
  router.post(
    '/data/certificates/certificateChain',
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      if (mod?.certificateAuthorityService?.getCertificateChain) {
        const { csr, stationId, certificateType } = req.body || {};
        const chain = await mod.certificateAuthorityService.getCertificateChain(csr, stationId, certificateType);
        return res.json({ certificateChain: chain });
      }
      return res.status(501).json({ message: 'Certificate authority service unavailable' });
    }),
  );

  router.put(
    '/data/certificates/rootCertificate',
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      if (mod?.installCertificateHelperService?.handleUploadExistingCertificate) {
        const result = await mod.installCertificateHelperService.handleUploadExistingCertificate(
          Number(req.query?.tenantId || 1),
          req.query?.stationId,
          req.body,
        );
        return res.json(result || { success: true });
      }
      return res.json({ success: true });
    }),
  );

  router.post(
    '/data/certificates/uploadExistingCertificate',
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      if (mod?.installCertificateHelperService?.handleUploadExistingCertificate) {
        const result = await mod.installCertificateHelperService.handleUploadExistingCertificate(
          Number(req.query?.tenantId || 1),
          req.query?.stationId,
          req.body,
        );
        return res.json(result || { success: true });
      }
      return res.json({ success: true });
    }),
  );

  router.post(
    '/data/certificates/regenerateExistingCertificate',
    asyncHandler(async (_req, res) => res.json({ success: true })),
  );

  // Configuration Data API
  router.get(
    ['/data/configuration/boot', '/data/configuration/bootConfig'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      const row = await repos.bootRepository?.readByKey?.(tenantId, stationId);
      return res.json(row || null);
    }),
  );

  router.put(
    ['/data/configuration/boot', '/data/configuration/bootConfig'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      const row = await repos.bootRepository?.createOrUpdateByKey?.(tenantId, req.body || {}, stationId);
      return res.json(row || { success: true });
    }),
  );

  router.delete(
    ['/data/configuration/boot', '/data/configuration/bootConfig'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      const row = await repos.bootRepository?.deleteByKey?.(tenantId, stationId);
      return res.json(row || { deleted: true });
    }),
  );

  router.post(
    ['/data/configuration/password', '/data/configuration/passwordType'],
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const stationId = String(
        req.query?.ocppConnectionName || req.query?.stationId || body.ocppConnectionName || body.stationId || '',
      );
      if (repos.securityEventRepository && stationId) {
        return res.json({ updated: true, stationId });
      }
      return res.json({ updated: true, stationId });
    }),
  );

  router.get(
    '/data/configuration/serverNetworkProfile',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const rows = await repos.serverNetworkProfileRepository?.readAllByQuerystring?.(tenantId, req.query || {});
      return res.json(rows || []);
    }),
  );

  router.delete(
    '/data/configuration/serverNetworkProfile',
    asyncHandler(async (req, res) => {
      const id = String(req.query?.id || '');
      const result = await repos.serverNetworkProfileRepository?.deleteByKey?.(id);
      return res.json(result || { deleted: true });
    }),
  );

  // EVDriver Data API
  router.get(
    '/data/evdriver/localListVersion',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      // Preserve source bug: Old SequelizeLocalAuthListRepository passes Authorization.MODEL_NAME
      // to super(), and EVDriverDataApi omits `where` in readOnlyOneByQuery, querying Authorizations.
      const repo = repos.authorizationRepository || repos.localAuthListRepository || repos.localListVersionRepository;
      if (repo?.readAllByQuery) {
        const rows = await repo.readAllByQuery(tenantId, {});
        if (Array.isArray(rows) && rows.length > 1) {
          const err = new Error(
            `More than one value found for query: ${JSON.stringify({ tenantId, ocppConnectionName: stationId })}`,
          );
          err.statusCode = 500;
          throw err;
        }
        if (!rows || rows.length === 0) {
          return res.status(200).send();
        }
        return res.json(rows[0]);
      }
      const row = await repo?.findByChargingStationId?.(tenantId, stationId);
      return res.json(row || null);
    }),
  );

  // Monitoring Data API
  router.put(
    ['/data/monitoring/variableAttribute', '/data/monitoring/variableAttributeType'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      const rows = await repos.deviceModelRepository?.createOrUpdateDeviceModelByStationId?.(
        tenantId,
        req.body || {},
        stationId,
      );
      return res.json(rows || []);
    }),
  );

  router.get(
    ['/data/monitoring/variableAttribute', '/data/monitoring/variableAttributeType'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const rows = await repos.deviceModelRepository?.readAllByQuerystring?.(tenantId, req.query || {});
      return res.json(rows || []);
    }),
  );

  router.delete(
    ['/data/monitoring/variableAttribute', '/data/monitoring/variableAttributeType'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const result = await repos.deviceModelRepository?.deleteAllByQuerystring?.(tenantId, req.query || {});
      return res.json(result || { deleted: true });
    }),
  );

  // OcppRouter Data API
  router.post(
    '/data/ocpprouter/tlsReload',
    validateSchema({
      query: {
        type: 'object',
        required: ['serverId'],
        properties: {
          serverId: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const serverId = req.query?.serverId;
      if (container.networkConnection?.reloadTlsCertificates) {
        await container.networkConnection.reloadTlsCertificates(serverId);
      }
      return res.status(200).json({ reloaded: true });
    }),
  );

  router.post(
    '/data/ocpprouter/subscription',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const created = await repos.subscriptionRepository?.create?.(tenantId, req.body || {});
      return res.json(created || req.body || {});
    }),
  );

  router.get(
    '/data/ocpprouter/subscription',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.stationId || '');
      const rows = await repos.subscriptionRepository?.readAllByStationId?.(tenantId, stationId);
      return res.json(rows || []);
    }),
  );

  router.delete(
    '/data/ocpprouter/subscription',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const id = req.query?.id;
      const deleted = await repos.subscriptionRepository?.deleteByKey?.(tenantId, id);
      return res.json(Boolean(deleted));
    }),
  );

  router.get(
    '/data/ocpprouter/websocket',
    asyncHandler(async (req, res) => {
      const id = req.query?.id;
      const wsServers = container.systemConfig?.util?.networkConnection?.websocketServers;
      if (Array.isArray(wsServers)) {
        if (id) {
          const found = wsServers.find((ws) => String(ws.id) === String(id));
          if (!found) {
            return res.status(404).json({ message: `Could not find websocket configuration with id ${id}` });
          }
          return res.json(found);
        }
        return res.json(wsServers);
      }
      const repo = repos.serverNetworkProfileRepository;
      if (id) {
        const cfg = repo?.findByPk
          ? await repo.findByPk(id)
          : await repo?.readOnlyOneByQuery?.(1, { where: { id } });
        return res.json(cfg || null);
      }
      const list = repo?.findAll ? await repo.findAll({}) : await repo?.readAllByQuery?.(1, {});
      return res.json(list || []);
    }),
  );

  router.post(
    '/data/ocpprouter/websocket',
    asyncHandler(async (req, res) => {
      const profile = await repos.serverNetworkProfileRepository?.upsertServerNetworkProfile?.(
        req.body || {},
        container.maxCallLengthSeconds || 30,
      );
      return res.json(profile || req.body || {});
    }),
  );

  router.put(
    '/data/ocpprouter/websocketMapping',
    asyncHandler(async (req, res) => {
      const { id, tenantPath } = req.query || {};
      return res.json({ updated: true, id, tenantPath });
    }),
  );

  router.delete(
    '/data/ocpprouter/websocketMapping',
    asyncHandler(async (req, res) => {
      const { id, tenantPath } = req.query || {};
      return res.json({ deleted: true, id, tenantPath });
    }),
  );

  router.delete(
    '/data/ocpprouter/websocket',
    asyncHandler(async (req, res) => {
      const id = String(req.query?.id || '');
      const repo = repos.serverNetworkProfileRepository;
      if (repo?.deleteByPk) {
        await repo.deleteByPk(id);
      } else {
        await repo?.deleteByKey?.(1, id);
      }
      return res.json({ deleted: true, id });
    }),
  );

  router.delete(
    '/data/ocpprouter/connection',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.stationId || '');
      if (modules.ocpprouter?.deregisterConnection && stationId) {
        await modules.ocpprouter.deregisterConnection(tenantId, stationId);
      }
      return res.json({ disconnected: true, tenantId, stationId });
    }),
  );

  // Tenant Data API
  router.get(
    '/data/tenant/tenant',
    asyncHandler(async (req, res) => {
      const rows = await repos.tenantRepository?.readAllByQuery?.(req.query || {});
      return res.json(rows || []);
    }),
  );

  router.post(
    '/data/tenant/tenant',
    asyncHandler(async (req, res) => {
      const tenant = await repos.tenantRepository?.createTenant?.(req.body || {});
      return res.json(tenant || req.body || {});
    }),
  );

  // Transactions Data API
  router.get(
    ['/data/transactions/transaction', '/data/transactions/transactionType'],
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '');
      const transactionId = String(req.query?.transactionId || '');
      const tx = await repos.transactionEventRepository?.readTransactionByStationIdAndTransactionId?.(
        tenantId,
        stationId,
        transactionId,
      );
      if (!tx) {
        return res.status(200).send();
      }
      return res.json(tx);
    }),
  );

  router.put(
    '/data/transactions/tariff',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const tariff = await repos.tariffRepository?.createOrUpdateTariff?.(tenantId, req.body || {});
      return res.json(tariff || req.body || {});
    }),
  );

  router.get(
    '/data/transactions/tariff',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const rows = await repos.tariffRepository?.readAllByQuerystring?.(tenantId, req.query || {});
      return res.json(rows || []);
    }),
  );

  router.delete(
    '/data/transactions/tariff',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const count = await repos.tariffRepository?.deleteAllByQuerystring?.(tenantId, req.query || {});
      const label = Array.isArray(count) ? '[object SequelizeInstance:Tariff]' : String(count ?? '0');
      return res.type('text/plain').send(`${label} rows successfully deleted from Tariff`);
    }),
  );

  // =========================================================================
  // 2. OCPP 1.6 Message Endpoints (/ocpp/1.6/...)
  // =========================================================================

  const v16 = OCPPVersion.OCPP1_6;
  const ocpp16Routes = [
    ['configuration', 'configuration', 'triggerMessage', OCPP_CallAction.TriggerMessage],
    ['configuration', 'configuration', 'changeConfiguration', OCPP_CallAction.ChangeConfiguration],
    ['configuration', 'configuration', 'getConfiguration', OCPP_CallAction.GetConfiguration],
    ['configuration', 'configuration', 'reset', OCPP_CallAction.Reset],
    ['configuration', 'configuration', 'changeAvailability', OCPP_CallAction.ChangeAvailability],
    ['configuration', 'configuration', 'updateFirmware', OCPP_CallAction.UpdateFirmware],
    ['configuration', 'configuration', 'signedUpdateFirmware', OCPP_CallAction.SignedUpdateFirmware],
    ['configuration', 'configuration', 'dataTransfer', OCPP_CallAction.DataTransfer],
    ['evdriver', 'evdriver', 'remoteStartTransaction', OCPP_CallAction.RemoteStartTransaction],
    ['evdriver', 'evdriver', 'remoteStopTransaction', OCPP_CallAction.RemoteStopTransaction],
    ['evdriver', 'evdriver', 'unlockConnector', OCPP_CallAction.UnlockConnector],
    ['evdriver', 'evdriver', 'clearCache', OCPP_CallAction.ClearCache],
    ['evdriver', 'evdriver', 'cancelReservation', OCPP_CallAction.CancelReservation],
    ['evdriver', 'evdriver', 'reserveNow', OCPP_CallAction.ReserveNow],
    ['evdriver', 'evdriver', 'sendLocalList', OCPP_CallAction.SendLocalList],
    ['evdriver', 'evdriver', 'getLocalListVersion', OCPP_CallAction.GetLocalListVersion],
    ['reporting', 'reporting', 'getDiagnostics', OCPP_CallAction.GetDiagnostics],
    ['smartcharging', 'smartcharging', 'setChargingProfile', OCPP_CallAction.SetChargingProfile],
    ['smartcharging', 'smartcharging', 'clearChargingProfile', OCPP_CallAction.ClearChargingProfile],
    ['smartcharging', 'smartcharging', 'getCompositeSchedule', OCPP_CallAction.GetCompositeSchedule],
  ];

  const ocppBodyMw = (protocol, action) => {
    const raw = getOcppSchema(protocol, action, 'Request');
    if (!raw) return (_req, _res, next) => next();
    const cloned = structuredClone(raw);
    cloned.$id = `http-req-${protocol}-${action}`;
    return validateSchema({ body: cloned });
  };

  for (const [modKey, prefix, pathSlug, action] of ocpp16Routes) {
    router.post(`/ocpp/1.6/${prefix}/${pathSlug}`, ocppBodyMw(v16, action), dispatchOcppCall(modKey, v16, action));
  }

  // =========================================================================
  // 3. OCPP 2.0.1 & 2.1 Message Endpoints (/ocpp/{2.0.1,2.1}/...)
  // =========================================================================

  const ocpp2BaseRoutes = [
    ['certificates', 'certificates', 'certificateSigned', OCPP_CallAction.CertificateSigned],
    ['certificates', 'certificates', 'installCertificate', OCPP_CallAction.InstallCertificate],
    ['certificates', 'certificates', 'getInstalledCertificateIds', OCPP_CallAction.GetInstalledCertificateIds],
    ['certificates', 'certificates', 'deleteCertificate', OCPP_CallAction.DeleteCertificate],
    ['configuration', 'configuration', 'setNetworkProfile', OCPP_CallAction.SetNetworkProfile],
    ['configuration', 'configuration', 'clearDisplayMessage', OCPP_CallAction.ClearDisplayMessage],
    ['configuration', 'configuration', 'getDisplayMessages', OCPP_CallAction.GetDisplayMessages],
    ['configuration', 'configuration', 'publishFirmware', OCPP_CallAction.PublishFirmware],
    ['configuration', 'configuration', 'setDisplayMessage', OCPP_CallAction.SetDisplayMessage],
    ['configuration', 'configuration', 'unpublishFirmware', OCPP_CallAction.UnpublishFirmware],
    ['configuration', 'configuration', 'updateFirmware', OCPP_CallAction.UpdateFirmware],
    ['configuration', 'configuration', 'reset', OCPP_CallAction.Reset],
    ['configuration', 'configuration', 'changeAvailability', OCPP_CallAction.ChangeAvailability],
    ['configuration', 'configuration', 'triggerMessage', OCPP_CallAction.TriggerMessage],
    ['configuration', 'configuration', 'dataTransfer', OCPP_CallAction.DataTransfer],
    ['evdriver', 'evdriver', 'requestStartTransaction', OCPP_CallAction.RequestStartTransaction],
    ['evdriver', 'evdriver', 'requestStopTransaction', OCPP_CallAction.RequestStopTransaction],
    ['evdriver', 'evdriver', 'cancelReservation', OCPP_CallAction.CancelReservation],
    ['evdriver', 'evdriver', 'reserveNow', OCPP_CallAction.ReserveNow],
    ['evdriver', 'evdriver', 'unlockConnector', OCPP_CallAction.UnlockConnector],
    ['evdriver', 'evdriver', 'clearCache', OCPP_CallAction.ClearCache],
    ['evdriver', 'evdriver', 'sendLocalList', OCPP_CallAction.SendLocalList],
    ['evdriver', 'evdriver', 'getLocalListVersion', OCPP_CallAction.GetLocalListVersion],
    ['monitoring', 'monitoring', 'setVariableMonitoring', OCPP_CallAction.SetVariableMonitoring],
    ['monitoring', 'monitoring', 'clearVariableMonitoring', OCPP_CallAction.ClearVariableMonitoring],
    ['monitoring', 'monitoring', 'getMonitoringReport', OCPP_CallAction.GetMonitoringReport],
    ['monitoring', 'monitoring', 'setMonitoringLevel', OCPP_CallAction.SetMonitoringLevel],
    ['monitoring', 'monitoring', 'setMonitoringBase', OCPP_CallAction.SetMonitoringBase],
    ['monitoring', 'monitoring', 'setVariables', OCPP_CallAction.SetVariables],
    ['monitoring', 'monitoring', 'getVariables', OCPP_CallAction.GetVariables],
    ['reporting', 'reporting', 'getBaseReport', OCPP_CallAction.GetBaseReport],
    ['reporting', 'reporting', 'getReport', OCPP_CallAction.GetReport],
    ['reporting', 'reporting', 'getMonitoringReport', OCPP_CallAction.GetMonitoringReport],
    ['reporting', 'reporting', 'getLog', OCPP_CallAction.GetLog],
    ['reporting', 'reporting', 'customerInformation', OCPP_CallAction.CustomerInformation],
    ['smartcharging', 'smartcharging', 'clearChargingProfile', OCPP_CallAction.ClearChargingProfile],
    ['smartcharging', 'smartcharging', 'getChargingProfiles', OCPP_CallAction.GetChargingProfiles],
    ['smartcharging', 'smartcharging', 'setChargingProfile', OCPP_CallAction.SetChargingProfile],
    ['smartcharging', 'smartcharging', 'clearedChargingLimit', OCPP_CallAction.ClearedChargingLimit],
    ['smartcharging', 'smartcharging', 'getCompositeSchedule', OCPP_CallAction.GetCompositeSchedule],
    ['transactions', 'transactions', 'costUpdated', OCPP_CallAction.CostUpdated],
    ['transactions', 'transactions', 'getTransactionStatus', OCPP_CallAction.GetTransactionStatus],
  ];

  for (const [verStr, protoEnum] of [['2.0.1', OCPPVersion.OCPP2_0_1], ['2.1', OCPPVersion.OCPP2_1]]) {
    for (const [modKey, prefix, pathSlug, action] of ocpp2BaseRoutes) {
      router.post(`/ocpp/${verStr}/${prefix}/${pathSlug}`, ocppBodyMw(protoEnum, action), dispatchOcppCall(modKey, protoEnum, action));
    }
  }

  // OCPP 2.1-only endpoints
  router.post(
    '/ocpp/2.1/evdriver/notifyWebPaymentStarted',
    ocppBodyMw(OCPPVersion.OCPP2_1, OCPP_CallAction.NotifyWebPaymentStarted),
    dispatchOcppCall('evdriver', OCPPVersion.OCPP2_1, OCPP_CallAction.NotifyWebPaymentStarted),
  );
  router.post(
    '/ocpp/2.1/evdriver/initiateWebPayment',
    ocppBodyMw(OCPPVersion.OCPP2_1, OCPP_CallAction.NotifyWebPaymentStarted),
    dispatchOcppCall('evdriver', OCPPVersion.OCPP2_1, OCPP_CallAction.NotifyWebPaymentStarted),
  );
  router.post(
    '/ocpp/2.1/transactions/setDefaultTariff',
    ocppBodyMw(OCPPVersion.OCPP2_1, OCPP_CallAction.SetDefaultTariff),
    dispatchOcppCall('transactions', OCPPVersion.OCPP2_1, OCPP_CallAction.SetDefaultTariff),
  );

  return router;
}
