import express from 'express';
import crypto from 'node:crypto';
import jsrsasign from 'jsrsasign';
import { ConfigStoreFactory, OCPP_CallAction, OCPPVersion, systemConfigSchema } from '../../common/config/index.js';
import { query, queryAll } from '../../common/db/index.js';
import { CacheNamespace } from '../../common/integrations/cache.js';
import { generatePassword, isValidPassword } from '../../common/utils/crypto.js';
import { TotpUtil } from '../../common/utils/validation.js';
import {
  CountryNameEnumType,
  generateCertificate,
  SignatureAlgorithmEnumType,
} from '../certificates/CertificateUtil.js';
import { PemType } from '../certificates/InstallCertificateHelperService.js';
import { asyncHandler, parseOcppIdentifiers } from '../../common/http/routeUtils.js';
import { validateSchema } from '../../common/middleware/validate.js';
import { getOcppSchema } from '../validation/ocppValidator.js';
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
      validateSchema({ body: { type: 'object' } }),
      asyncHandler(async (req, res) => {
        const parsed = systemConfigSchema.safeParse(req.body);
        if (!parsed.success) {
          const message = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
            .join('; ');
          return res.status(400).json({
            statusCode: 400,
            error: 'Bad Request',
            message: `Invalid systemConfig: ${message}`,
            issues: parsed.error.issues,
          });
        }
        const nextCfg = parsed.data;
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
    validateSchema({
      query: {
        type: 'object',
        properties: { tenantId: { type: 'integer', default: 1 } },
      },
      body: {
        type: 'object',
        required: ['organizationName', 'commonName', 'selfSigned'],
        properties: {
          keyLength: { type: 'integer' },
          organizationName: { type: 'string' },
          commonName: { type: 'string' },
          validBefore: { type: 'string' },
          countryName: { type: 'string' },
          signatureAlgorithm: { type: 'string' },
          isCA: { type: 'boolean' },
          pathLen: { type: 'integer' },
          selfSigned: { type: 'boolean' },
          filePath: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      const helper = mod?.installCertificateHelperService;
      if (!helper) {
        return res.status(501).json({ message: 'Certificate authority service unavailable' });
      }
      const { tenantId } = parseOcppIdentifiers(req.query);
      const certRequest = req.body || {};
      const defaultValidityDate = new Date();
      defaultValidityDate.setFullYear(defaultValidityDate.getFullYear() + 1);
      const baseValidBefore = certRequest.validBefore || defaultValidityDate.toISOString();
      const baseCert = {
        serialNumber: Date.now(),
        keyLength: certRequest.keyLength || 2048,
        organizationName: certRequest.organizationName,
        commonName: `${certRequest.commonName} ${PemType.Root}`,
        validBefore: baseValidBefore,
        countryName: certRequest.countryName || CountryNameEnumType.US,
        signatureAlgorithm: certRequest.signatureAlgorithm || SignatureAlgorithmEnumType.ECDSA,
        isCA: true,
        pathLen: certRequest.pathLen || 1,
      };
      let leafCertPem;
      let subCACertPem;
      let leafKeyPem;
      let subCAKeyPem;
      let rootCACertPem;
      let responseBody;
      if (certRequest.selfSigned) {
        const [rootCertificatePem, rootPrivateKeyPem] = generateCertificate(baseCert, console);
        const rootCert = await helper.storeCertificateAndKey(
          tenantId,
          baseCert,
          rootCertificatePem,
          rootPrivateKeyPem,
          PemType.Root,
          certRequest.filePath,
        );
        const subCertInput = {
          serialNumber: Number(rootCert.serialNumber) + 1,
          keyLength: rootCert.keyLength,
          organizationName: rootCert.organizationName,
          commonName: `${certRequest.commonName} ${PemType.SubCA}`,
          validBefore: rootCert.validBefore,
          signedBy: rootCert.id,
          countryName: rootCert.countryName,
          signatureAlgorithm: rootCert.signatureAlgorithm,
          isCA: true,
          pathLen: 0,
        };
        const [subCertificatePem, subPrivateKeyPem] = generateCertificate(
          subCertInput,
          console,
          rootPrivateKeyPem,
          rootCertificatePem,
        );
        const subCert = await helper.storeCertificateAndKey(
          tenantId,
          subCertInput,
          subCertificatePem,
          subPrivateKeyPem,
          PemType.SubCA,
          certRequest.filePath,
        );
        const leafCertInput = {
          serialNumber: Number(subCert.serialNumber) + 1,
          keyLength: subCert.keyLength,
          organizationName: subCert.organizationName,
          commonName: certRequest.commonName,
          validBefore: subCert.validBefore,
          signedBy: subCert.id,
          countryName: subCert.countryName,
          signatureAlgorithm: subCert.signatureAlgorithm,
          isCA: false,
          pathLen: undefined,
        };
        const [leafCertificatePem, leafPrivateKeyPem] = generateCertificate(
          leafCertInput,
          console,
          subPrivateKeyPem,
          subCertificatePem,
        );
        const leafCert = await helper.storeCertificateAndKey(
          tenantId,
          leafCertInput,
          leafCertificatePem,
          leafPrivateKeyPem,
          PemType.Leaf,
          certRequest.filePath,
        );
        leafCertPem = leafCertificatePem;
        subCACertPem = subCertificatePem;
        leafKeyPem = leafPrivateKeyPem;
        subCAKeyPem = subPrivateKeyPem;
        rootCACertPem = rootCertificatePem;
        responseBody = [leafCert, subCert, rootCert];
      } else {
        baseCert.commonName = certRequest.commonName;
        baseCert.pathLen = 0;
        const [certificatePem, privateKeyPem] = await helper.generateSubCACertificateSignedByCAServer(baseCert);
        const subCert = await helper.storeCertificateAndKey(
          tenantId,
          baseCert,
          certificatePem,
          privateKeyPem,
          PemType.SubCA,
          certRequest.filePath,
        );
        const leafCertInput = {
          serialNumber: Number(subCert.serialNumber) + 1,
          keyLength: subCert.keyLength,
          organizationName: subCert.organizationName,
          commonName: certRequest.commonName,
          validBefore: subCert.validBefore,
          signedBy: subCert.id,
          countryName: subCert.countryName,
          signatureAlgorithm: subCert.signatureAlgorithm,
          isCA: false,
          pathLen: undefined,
        };
        const [leafCertificatePem, leafPrivateKeyPem] = generateCertificate(
          leafCertInput,
          console,
          privateKeyPem,
          certificatePem,
        );
        const leafCert = await helper.storeCertificateAndKey(
          tenantId,
          leafCertInput,
          leafCertificatePem,
          leafPrivateKeyPem,
          PemType.Leaf,
          certRequest.filePath,
        );
        leafCertPem = leafCertificatePem;
        subCACertPem = certificatePem;
        leafKeyPem = leafPrivateKeyPem;
        subCAKeyPem = privateKeyPem;
        responseBody = [leafCert, subCert];
      }
      await helper.saveCertificatesToServerConfigs(
        container.systemConfig?.util?.networkConnection?.websocketServers || [],
        leafCertPem + subCACertPem,
        leafKeyPem,
        subCAKeyPem,
        rootCACertPem,
      );
      return res.json(responseBody);
    }),
  );

  router.put(
    '/data/certificates/rootCertificate',
    validateSchema({
      body: {
        type: 'object',
        required: ['certificateType', 'ocppConnectionName'],
        properties: {
          certificateType: { type: 'string' },
          ocppConnectionName: { type: 'string' },
          tenantId: { type: 'integer' },
          callbackUrl: { type: 'string' },
          fileId: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      const installReq = req.body || {};
      const fileStorage = mod?._fileStorage;
      let rootCAPem;
      if (installReq.fileId) {
        rootCAPem = (await fileStorage.getFile(installReq.fileId)).toString();
      } else {
        rootCAPem = await mod.certificateAuthorityService.getRootCACertificateFromExternalCA(
          installReq.certificateType,
        );
      }
      const confirmation = await mod.sendCall(
        installReq.ocppConnectionName,
        installReq.tenantId ?? 1,
        OCPPVersion.OCPP2_0_1,
        OCPP_CallAction.InstallCertificate,
        { certificateType: installReq.certificateType, certificate: rootCAPem },
        installReq.callbackUrl,
      );
      if (!confirmation.success) {
        throw new Error(`Send InstallCertificateRequest failed: ${confirmation.payload}`);
      }
      return res.json({ success: true });
    }),
  );

  router.post(
    '/data/certificates/uploadExistingCertificate',
    validateSchema({
      query: {
        type: 'object',
        required: ['identifier'],
        properties: {
          tenantId: { type: 'integer' },
          identifier: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        },
      },
      body: {
        type: 'object',
        required: ['certificateType', 'certificate'],
        properties: {
          certificateType: { type: 'string' },
          certificate: { type: 'string' },
          filePath: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      const { identifiers, tenantId } = parseOcppIdentifiers(req.query);
      if (mod?.installCertificateHelperService?.handleUploadExistingCertificate) {
        const results = await Promise.all(
          identifiers.map((id) =>
            mod.installCertificateHelperService.handleUploadExistingCertificate(
              tenantId,
              id,
              req.body,
              req.body?.filePath,
            ),
          ),
        );
        return res.json(results);
      }
      return res.json([]);
    }),
  );

  router.post(
    '/data/certificates/regenerateExistingCertificate',
    validateSchema({
      query: {
        type: 'object',
        required: ['identifier'],
        properties: { tenantId: { type: 'integer', default: 1 }, identifier: { type: 'string' } },
      },
      body: {
        type: 'object',
        required: ['installedCertificateId'],
        properties: {
          installedCertificateId: { type: 'integer' },
          validBefore: { type: 'string' },
          filePath: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const mod = modules.certificates;
      const { tenantId } = parseOcppIdentifiers(req.query);
      const ocppConnectionName = String(req.query.identifier);
      const { installedCertificateId, validBefore } = req.body || {};
      const existingInstalled = await repos.installedCertificateRepository?.readOnlyOneByQuery?.(tenantId, {
        where: { id: installedCertificateId, ocppConnectionName },
      });
      if (!existingInstalled) {
        throw new Error('Installed certificate not found');
      }
      const existingCert = await repos.certificateRepository?.readOnlyOneByQuery?.(tenantId, {
        where: { id: existingInstalled.certificateId },
      });
      if (!existingCert) throw new Error('Certificate not found');
      if (!existingCert.certificateFileId) throw new Error('Certificate file not found');
      if (!existingCert.privateKeyFileId) throw new Error('Certificate privateKeyFileId not found');
      const fileStorage = mod?._fileStorage;
      const certBuf = await fileStorage?.getFile?.(existingCert.certificateFileId);
      const keyBuf = await fileStorage?.getFile?.(existingCert.privateKeyFileId);
      if (!certBuf || !keyBuf) throw new Error('Certificate files not found');
      const certStr = certBuf.toString();
      const keyStr = keyBuf.toString();
      const x509 = new jsrsasign.X509();
      x509.readCertPEM(certStr);
      const newCertInput = {
        serialNumber: Date.now(),
        issuerName: x509.getSubjectString(),
        organizationName: existingCert.organizationName,
        commonName: existingCert.commonName,
        keyLength: existingCert.keyLength,
        validBefore,
        signatureAlgorithm: existingCert.signatureAlgorithm,
        countryName: existingCert.countryName,
        isCA: existingCert.isCA,
        pathLen: existingCert.pathLen,
        signedBy: existingCert.id,
        tenantId,
      };
      const [newCertPem, newKeyPem] = generateCertificate(newCertInput, console, keyStr, certStr);
      newCertInput.certificateFileHash = mod.installCertificateHelperService.getCertificateHash(newCertPem);
      newCertInput.certificateFileId = await fileStorage.saveFile(
        `Regenerated_Cert_${newCertInput.serialNumber}.pem`,
        Buffer.from(newCertPem),
      );
      newCertInput.privateKeyFileId = await fileStorage.saveFile(
        `Regenerated_Key_${newCertInput.serialNumber}.pem`,
        Buffer.from(newKeyPem),
      );
      const savedCert = await repos.certificateRepository.create(newCertInput);
      const updated = await repos.installedCertificateRepository.updateByKey(
        tenantId,
        { certificateId: savedCert.id },
        existingInstalled.id,
      );
      return res.json(updated);
    }),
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
    validateSchema({
      query: {
        type: 'object',
        properties: { tenantId: { type: 'integer', default: 1 }, callbackUrl: { type: 'string' } },
      },
      body: {
        type: 'object',
        required: ['ocppConnectionName'],
        properties: {
          ocppConnectionName: { type: 'string' },
          password: { type: 'string', minLength: 16, maxLength: 40, pattern: '^[a-zA-Z0-9*\\-_=:+|@.]{16,40}$' },
          setOnCharger: { type: 'boolean' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const { tenantId, callbackUrl } = parseOcppIdentifiers(req.query);
      const ocppConnectionName = body.ocppConnectionName;
      if (body.setOnCharger && !body.password) {
        return res.json({ success: false, payload: 'Password is required when setOnCharger is true' });
      }
      if (body.password && !isValidPassword(body.password)) {
        return res.json({ success: false, payload: 'Invalid password' });
      }
      const password = body.password || generatePassword();
      if (!body.setOnCharger) {
        const mod = modules.configuration;
        try {
          const correlationId = crypto.randomUUID();
          const cachePromise = container.cache?.onChange?.(
            correlationId,
            container.systemConfig?.maxCachingSeconds || 30,
            ocppConnectionName,
          );
          const conf = await mod.sendCall(
            ocppConnectionName,
            tenantId,
            OCPPVersion.OCPP2_0_1,
            OCPP_CallAction.SetVariables,
            {
              setVariableData: [
                {
                  variable: { name: 'BasicAuthPassword' },
                  attributeValue: password,
                  attributeType: 'Actual',
                  component: { name: 'SecurityCtrlr' },
                },
              ],
            },
            callbackUrl,
            correlationId,
          );
          if (!conf.success) throw new Error('Failed sending request');
          const resJson = cachePromise ? await cachePromise : null;
          if (!resJson) throw new Error('Timeout');
          const parsed = typeof resJson === 'string' ? JSON.parse(resJson) : resJson;
          const results = parsed?.setVariableResult || [];
          const passwordUpdated =
            results.length > 0 && results.every((r) => r.attributeStatus === 'Accepted');
          if (!passwordUpdated) {
            throw new Error(`Failure updating password on ${ocppConnectionName} station`);
          }
        } catch {
          return res.json({ success: false, payload: `Failed updating password on ${ocppConnectionName} station` });
        }
      }
      const timestamp = new Date().toISOString();
      const variableAttributes =
        await repos.deviceModelRepository.createOrUpdateDeviceModelByStationId(
          tenantId,
          {
            component: { name: 'SecurityCtrlr' },
            variable: { name: 'BasicAuthPassword' },
            variableAttribute: [{ type: 'Actual', value: password, mutability: 'WriteOnly' }],
            variableCharacteristics: { dataType: 'passwordString', supportsMonitoring: false },
          },
          ocppConnectionName,
          timestamp,
        );
      for (const va of variableAttributes || []) {
        await repos.deviceModelRepository.updateResultByStationId?.(
          tenantId,
          {
            attributeType: va.type,
            attributeStatus: 'Accepted',
            attributeStatusInfo: { reasonCode: 'SetOnCharger' },
            component: { name: 'SecurityCtrlr' },
            variable: { name: 'BasicAuthPassword' },
          },
          ocppConnectionName,
          timestamp,
          va,
        ).catch(() => {});
      }
      return res.json({
        success: true,
        payload: `Updated ${variableAttributes.length} attributes`,
      });
    }),
  );

  router.get(
    '/data/configuration/serverNetworkProfile',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const ocppConnectionName = req.query?.ocppConnectionName ? String(req.query.ocppConnectionName) : null;
      const params = [tenantId];
      let whereSql = 'csnp."tenantId" = $1';
      if (ocppConnectionName) {
        params.push(ocppConnectionName);
        whereSql += ` AND csnp."ocppConnectionName" = $${params.length}`;
      }
      const rows = await queryAll(
        `SELECT csnp.*,
                row_to_json(snp.*) AS "serverNetworkProfile",
                row_to_json(stnp.*) AS "setNetworkProfile"
         FROM "ChargingStationNetworkProfiles" csnp
         LEFT JOIN "ServerNetworkProfiles" snp ON snp."id" = csnp."websocketServerConfigId"
         LEFT JOIN "SetNetworkProfiles" stnp ON stnp."id" = csnp."setNetworkProfileId"
         WHERE ${whereSql}`,
        params,
      ).catch(() => []);
      return res.json(rows || []);
    }),
  );

  router.delete(
    '/data/configuration/serverNetworkProfile',
    validateSchema({
      query: {
        type: 'object',
        required: ['ocppConnectionName', 'configurationSlot'],
        properties: {
          ocppConnectionName: { type: 'string' },
          configurationSlot: {
            anyOf: [
              { type: 'integer' },
              { type: 'array', items: { type: 'integer' } },
            ],
          },
          tenantId: { type: 'integer', default: 1 },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const ocppConnectionName = String(req.query.ocppConnectionName);
      const rawSlots = Array.isArray(req.query.configurationSlot)
        ? req.query.configurationSlot
        : [req.query.configurationSlot];
      const slots = rawSlots.map((x) => Number(x));
      const { rowCount } = await query(
        `DELETE FROM "ChargingStationNetworkProfiles"
         WHERE "ocppConnectionName" = $1 AND "tenantId" = $2 AND "configurationSlot" = ANY($3::int[])`,
        [ocppConnectionName, tenantId, slots],
      );
      return res.json({ success: true, payload: `${rowCount || 0} rows successfully destroyed` });
    }),
  );

  // EVDriver Data API
  router.get(
    '/data/evdriver/localListVersion',
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const stationId = String(req.query?.ocppConnectionName || req.query?.stationId || '').trim();
      const repo = repos.localAuthListRepository || repos.localListVersionRepository;
      if (repo?.readOnlyOneByQuery) {
        const where = stationId ? { ocppConnectionName: stationId } : {};
        const row = await repo.readOnlyOneByQuery(tenantId, { where });
        if (!row) {
          return res.status(200).send();
        }
        return res.json(row);
      }
      if (repo?.readAllByQuery) {
        const where = stationId ? { ocppConnectionName: stationId } : {};
        const rows = await repo.readAllByQuery(tenantId, { where });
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
      const setOnCharger =
        req.query?.setOnCharger === true || String(req.query?.setOnCharger || '').toLowerCase() === 'true';
      const body = req.body ? structuredClone(req.body) : {};
      if (Array.isArray(body.variableAttribute)) {
        body.variableAttribute = body.variableAttribute.map((va) => ({
          ...va,
          mutability: va.mutability ?? 'ReadWrite',
        }));
      }
      const timestamp = new Date().toISOString();
      const rows = await repos.deviceModelRepository?.createOrUpdateDeviceModelByStationId?.(
        tenantId,
        body,
        stationId,
        timestamp,
      );
      if (setOnCharger && Array.isArray(rows) && rows.length > 0) {
        for (const r of rows) {
          await repos.deviceModelRepository?.updateResultByStationId?.(
            tenantId,
            {
              attributeType: r.type,
              attributeStatus: 'Accepted',
              attributeStatusInfo: { reasonCode: 'SetOnCharger' },
              component: body.component,
              variable: body.variable,
            },
            stationId,
            timestamp,
            r,
          ).catch(() => {});
        }
      }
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
      const label = result == null ? '0' : result.toString();
      return res.type('text/plain').send(`${label} rows successfully deleted from VariableAttribute`);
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
    validateSchema({
      query: {
        type: 'object',
        required: ['tenantId'],
        properties: { tenantId: { type: 'integer' } },
      },
      body: {
        type: 'object',
        required: ['ocppConnectionName', 'url'],
        properties: {
          ocppConnectionName: { type: 'string' },
          url: { type: 'string' },
          messageRegexFilter: { type: 'string' },
          onClose: { type: 'boolean' },
          onConnect: { type: 'boolean' },
          onMessage: { type: 'boolean' },
          sentMessage: { type: 'boolean' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const body = req.body || {};
      if (!body.onClose && !body.onConnect && !body.onMessage && !body.sentMessage) {
        const err = new Error('Must specify at least one of onConnect, onClose, onMessage, sentMessage to true.');
        err.statusCode = 400;
        throw err;
      }
      const created = await repos.subscriptionRepository?.create?.({ ...body, tenantId });
      return res.json(created?.id ?? created);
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
      await repos.subscriptionRepository?.deleteByKey?.(tenantId, String(id));
      return res.json(true);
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
    validateSchema({
      body: {
        type: 'object',
        required: ['id', 'host', 'port', 'pingInterval', 'protocol', 'securityProfile', 'allowUnknownChargingStations', 'tenantId'],
        properties: {
          id: { type: 'string' },
          host: { type: 'string' },
          port: { type: 'number' },
          pingInterval: { type: 'number' },
          protocol: { type: 'string' },
          securityProfile: { type: 'number' },
          allowUnknownChargingStations: { type: 'boolean' },
          tenantId: { type: 'number' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const cfg = container.systemConfig;
      const wsServers = cfg?.util?.networkConnection?.websocketServers;
      if (Array.isArray(wsServers)) {
        const existing = wsServers.find((ws) => ws.id === req.body.id);
        if (existing) {
          const err = new Error(`Websocket configuration with id ${req.body.id} already exists.`);
          err.statusCode = 400;
          throw err;
        }
        wsServers.push(req.body);
        await ConfigStoreFactory.getInstance().saveConfig(cfg);
        return res.json(req.body);
      }
      const profile = await repos.serverNetworkProfileRepository?.upsertServerNetworkProfile?.(
        req.body || {},
        container.maxCallLengthSeconds || 30,
      );
      return res.json(profile || req.body || {});
    }),
  );

  router.put(
    '/data/ocpprouter/websocketMapping',
    validateSchema({
      query: {
        type: 'object',
        required: ['id', 'path', 'tenantId'],
        properties: { id: { type: 'string' }, path: { type: 'string' }, tenantId: { type: 'integer' } },
      },
    }),
    asyncHandler(async (req, res) => {
      const serverId = String(req.query.id);
      const mapPath = String(req.query.path);
      const tenantId = Number(req.query.tenantId);
      const cfg = (await ConfigStoreFactory.getInstance().fetchConfig()) || container.systemConfig;
      const websocketConfig = cfg?.util?.networkConnection?.websocketServers?.find((ws) => ws.id === serverId);
      if (!websocketConfig) {
        const err = new Error(`Websocket configuration with id ${serverId} not found`);
        err.statusCode = 404;
        throw err;
      }
      if (!websocketConfig.tenantPathMapping) websocketConfig.tenantPathMapping = {};
      if (
        websocketConfig.tenantPathMapping[mapPath] !== undefined &&
        websocketConfig.tenantPathMapping[mapPath] !== tenantId
      ) {
        const err = new Error(`Path ${mapPath} is already mapped to tenant ${websocketConfig.tenantPathMapping[mapPath]}`);
        err.statusCode = 400;
        throw err;
      }
      websocketConfig.tenantPathMapping[mapPath] = tenantId;
      websocketConfig.dynamicTenantResolution = true;
      await ConfigStoreFactory.getInstance().saveConfig(cfg);
      await repos.serverNetworkProfileRepository?.upsertServerNetworkProfile?.(
        websocketConfig,
        cfg.maxCallLengthSeconds || 30,
      );
      await container.cache?.set?.(
        `${websocketConfig.id}:${mapPath}`,
        String(tenantId),
        CacheNamespace.TenantPathMapping,
      );
      return res.json(websocketConfig);
    }),
  );

  router.delete(
    '/data/ocpprouter/websocketMapping',
    validateSchema({
      query: {
        type: 'object',
        required: ['id', 'path', 'tenantId'],
        properties: { id: { type: 'string' }, path: { type: 'string' }, tenantId: { type: 'integer' } },
      },
    }),
    asyncHandler(async (req, res) => {
      const serverId = String(req.query.id);
      const mapPath = String(req.query.path);
      const tenantId = Number(req.query.tenantId);
      const cfg = (await ConfigStoreFactory.getInstance().fetchConfig()) || container.systemConfig;
      const websocketConfig = cfg?.util?.networkConnection?.websocketServers?.find((ws) => ws.id === serverId);
      if (!websocketConfig) {
        const err = new Error(`Websocket configuration with id ${serverId} not found`);
        err.statusCode = 404;
        throw err;
      }
      if (websocketConfig.tenantPathMapping) {
        if (websocketConfig.tenantPathMapping[mapPath] === undefined) {
          const err = new Error(`Mapping for path ${mapPath} not found in websocket configuration ${serverId}`);
          err.statusCode = 404;
          throw err;
        }
        if (websocketConfig.tenantPathMapping[mapPath] !== tenantId) {
          const err = new Error(`Mapping for path ${mapPath} is not mapped to tenant ${tenantId}`);
          err.statusCode = 400;
          throw err;
        }
        delete websocketConfig.tenantPathMapping[mapPath];
        await ConfigStoreFactory.getInstance().saveConfig(cfg);
        await repos.serverNetworkProfileRepository?.upsertServerNetworkProfile?.(
          websocketConfig,
          cfg.maxCallLengthSeconds || 30,
        );
        await container.cache?.remove?.(
          `${websocketConfig.id}:${mapPath}`,
          CacheNamespace.TenantPathMapping,
        );
      }
      return res.json(websocketConfig);
    }),
  );

  router.delete(
    '/data/ocpprouter/websocket',
    validateSchema({
      query: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string' } },
      },
    }),
    asyncHandler(async (req, res) => {
      const id = String(req.query.id);
      const cfg = container.systemConfig;
      const wsServers = cfg?.util?.networkConnection?.websocketServers;
      if (Array.isArray(wsServers)) {
        const existingConfigIndex = wsServers.findIndex((ws) => String(ws.id) === id);
        if (existingConfigIndex !== -1) {
          wsServers.splice(existingConfigIndex, 1);
          await ConfigStoreFactory.getInstance().saveConfig(cfg);
        }
        return res.status(200).send();
      }
      if (repos.serverNetworkProfileRepository?.deleteAllByQuery) {
        await repos.serverNetworkProfileRepository.deleteAllByQuery(1, { where: { id } });
      }
      return res.status(200).send();
    }),
  );

  router.delete(
    '/data/ocpprouter/connection',
    validateSchema({
      query: {
        type: 'object',
        required: ['ocppConnectionName', 'tenantId'],
        properties: { ocppConnectionName: { type: 'string' }, tenantId: { type: 'integer' } },
      },
    }),
    asyncHandler(async (req, res) => {
      const { tenantId } = parseOcppIdentifiers(req.query);
      const ocppConnectionName = String(req.query.ocppConnectionName);
      const actorUserId = req.user?.id || req.user?.userId || req.user?.sub || 'admin';
      if (container.networkConnection?.disconnect) {
        await container.networkConnection.disconnect(tenantId, ocppConnectionName, { userId: String(actorUserId) });
      } else if (modules.ocpprouter?.deregisterConnection) {
        await modules.ocpprouter.deregisterConnection(tenantId, ocppConnectionName);
      }
      return res.status(200).send();
    }),
  );

  // EVDriver WebPayment Initiate Endpoint (C25.FR.01-22)
  router.post(
    '/evdriver/webpayment/initiate',
    validateSchema({
      body: {
        type: 'object',
        required: ['identifier', 'evseId', 'totp'],
        properties: {
          identifier: { type: 'string' },
          evseId: { type: 'integer' },
          totp: { type: 'string' },
          maxCost: { type: 'number' },
          maxTime: { type: 'integer' },
          maxEnergy: { type: 'number' },
          timeout: { type: 'integer' },
          tenantId: { type: 'integer' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const { identifier, evseId, totp, maxCost, maxTime, maxEnergy } = body;
      const tenantId = body.tenantId ?? 1;
      const lockTimeout = body.timeout ?? 300;
      let sharedSecret;
      try {
        const attrs = await repos.deviceModelRepository.readAllByQuerystring(tenantId, {
          tenantId,
          ocppConnectionName: identifier,
          component_name: 'WebPaymentsCtrlr',
          variable_name: 'SharedSecret',
          type: 'Actual',
        });
        sharedSecret = attrs[0]?.value ?? undefined;
      } catch {
        return res.status(503).json({ error: 'Failed to read station configuration. Please try again.' });
      }
      if (!sharedSecret) {
        return res.status(503).json({ error: 'Web payment not configured for this station.' });
      }
      if (!TotpUtil.validate(sharedSecret, totp)) {
        return res.status(401).json({ error: 'TOTP validation failed. The QR code may be expired.' });
      }
      await container.cache?.set?.(
        `webpayment:${tenantId}:${identifier}:${evseId}`,
        JSON.stringify({ maxCost, maxTime, maxEnergy }),
        CacheNamespace.Other,
        lockTimeout,
      );
      try {
        await modules.evdriver?.sendCall?.(
          identifier,
          tenantId,
          OCPPVersion.OCPP2_1,
          OCPP_CallAction.NotifyWebPaymentStarted,
          { evseId, timeout: lockTimeout },
        );
      } catch {
        // Non-fatal per C25.FR.21
      }
      return res.json({
        success: true,
        stationId: identifier,
        evseId,
        timeout: lockTimeout,
        limits: { maxCost, maxTime, maxEnergy },
      });
    }),
  );

  // Tenant Data API
  router.get(
    '/data/tenant/tenant',
    asyncHandler(async (req, res) => {
      const rows = await repos.tenantRepository?.readAllByQuery?.(1, { where: req.query || {} });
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
