import jsrsasign from 'jsrsasign';
import { EventGroup, OCPPVersion, OCPP_2_VER_LIST, OCPP_CallAction } from '../../common/config/constants.js';
import { RepositoryStore } from '../../common/models/index.js';
import { AbstractModule, ErrorCode, MessageOrigin, OcppError } from '../base.js';
import { CertificateAuthorityService } from './CertificateAuthorityService.js';
import { parseCSRForVerification, sendOCSPRequest, validatePEMEncodedCSR } from './CertificateUtil.js';
import { InstallCertificateHelperService } from './InstallCertificateHelperService.js';
import { checkCertificateError } from '../utils/chargerFaultDetector.js';

export class CertificatesModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    fileStorage,
    networkConnection,
    logger = console,
    ocppValidator = null,
    repos = null,
    certificateAuthorityService = null,
    installCertificateHelperService = null,
  ) {
    super(config, cache, handler, sender, EventGroup.Certificates, logger, ocppValidator);
    const store = repos || new RepositoryStore(this._logger);
    this._requests = config.modules?.certificates?.requests ?? [];
    this._responses = config.modules?.certificates?.responses ?? [];
    this._fileStorage = fileStorage;

    this._deviceModelRepository = store.deviceModelRepository;
    this._certificateRepository = store.certificateRepository;
    this._installedCertificateRepository = store.installedCertificateRepository;
    this._installCertificateAttemptRepository = store.installCertificateAttemptRepository;
    this._deleteCertificateAttemptRepository = store.deleteCertificateAttemptRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;
    this._certificateAuthorityService =
      certificateAuthorityService || new CertificateAuthorityService(config, cache, this._logger);

    this._installCertificateHelperService =
      installCertificateHelperService ||
      new InstallCertificateHelperService(
        this._certificateRepository,
        this._installedCertificateRepository,
        this._installCertificateAttemptRepository,
        this._deleteCertificateAttemptRepository,
        this._certificateAuthorityService,
        networkConnection,
        this._fileStorage,
        this._logger,
      );

    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.Get15118EVCertificate, this._handleGet15118EVCertificate);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetCertificateStatus, this._handleGetCertificateStatus);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.SignCertificate, this._handleSignCertificate);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.CertificateSigned, this._handleCertificateSigned);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.DeleteCertificate, this._handleDeleteCertificate);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetInstalledCertificateIds, this._handleGetInstalledCertificateIds);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.InstallCertificate, this._handleInstallCertificate);
  }

  get certificateAuthorityService() { return this._certificateAuthorityService; }
  get certificateRepository() { return this._certificateRepository; }
  get installedCertificateRepository() { return this._installedCertificateRepository; }
  get deleteCertificateAttemptRepository() { return this._deleteCertificateAttemptRepository; }
  get installCertificateHelperService() { return this._installCertificateHelperService; }

  async _handleGet15118EVCertificate(message) {
    const request = message.payload;
    try {
      const exiResponse = await this._certificateAuthorityService.getSignedContractData(
        request.iso15118SchemaVersion,
        request.exiRequest,
      );
      await this.sendCallResultWithMessage(message, { status: 'Accepted', exiResponse });
    } catch (error) {
      await this.sendCallResultWithMessage(message, {
        status: 'Failed',
        statusInfo: {
          reasonCode: ErrorCode.GenericError,
          additionalInfo: error instanceof Error ? error.message : undefined,
        },
        exiResponse: '',
      });
    }
  }

  async _handleGetCertificateStatus(message) {
    const reqData = message.payload.ocspRequestData;
    try {
      const ocspRequest = new jsrsasign.KJUR.asn1.ocsp.Request({
        alg: reqData.hashAlgorithm,
        keyhash: reqData.issuerKeyHash,
        namehash: reqData.issuerNameHash,
        serial: reqData.serialNumber,
      });
      const ocspResponse = await sendOCSPRequest(ocspRequest, reqData.responderURL);
      await this.sendCallResultWithMessage(message, { status: 'Accepted', ocspResponse });
    } catch (error) {
      this._logger.error?.(`GetCertificateStatus failed: ${error}`);
      await this.sendCallResultWithMessage(message, {
        status: 'Failed',
        statusInfo: { reasonCode: ErrorCode.GenericError },
      });
    }
  }

  async _handleSignCertificate(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const csrString = message.payload.csr.replace(/\n/g, '');
    const certificateType = message.payload.certificateType;
    const requestId = message.protocol === OCPPVersion.OCPP2_1 ? message.payload.requestId : undefined;

    const validationResult = validatePEMEncodedCSR(message.payload.csr);
    if (!validationResult.isValid) {
      checkCertificateError(this._logger, ocppConnectionName, 'SignCertificate', 'Invalid CSR format');
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(message.context.correlationId, ErrorCode.FormatViolation, 'Invalid CSR format.'),
      );
      return;
    }

    await this.sendCallResultWithMessage(message, { status: 'Accepted' });

    let certificateChainPem;
    try {
      await this._verifySignCertRequest(csrString, tenantId, ocppConnectionName, certificateType);
      certificateChainPem = await this._certificateAuthorityService.getCertificateChain(
        csrString,
        ocppConnectionName,
        certificateType,
      );
    } catch (error) {
      this._logger.error?.('Sign certificate failed:', error);
      checkCertificateError(this._logger, ocppConnectionName, 'SignCertificate', error);
      return;
    }

    await this.installCertificateHelperService.prepareToInstallCertificate(
      tenantId,
      ocppConnectionName,
      certificateChainPem,
      certificateType,
      requestId,
    );

    const certSignedRequest = {
      certificateChain: certificateChainPem,
      certificateType,
    };
    if (message.protocol === OCPPVersion.OCPP2_1 && requestId != null) {
      certSignedRequest.requestId = requestId;
    }
    await this.sendCall(
      ocppConnectionName,
      tenantId,
      message.protocol,
      OCPP_CallAction.CertificateSigned,
      certSignedRequest,
    );
  }

  async _handleCertificateSigned(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    let requestId;
    if (message.protocol === OCPPVersion.OCPP2_1) {
      const originalRequest = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
        where: {
          ocppConnectionName,
          correlationId: message.context.correlationId,
          origin: MessageOrigin.ChargingStationManagementSystem,
        },
      });
      if (originalRequest) {
        requestId = originalRequest.message?.[3]?.requestId ?? undefined;
      }
    }
    checkCertificateError(this._logger, ocppConnectionName, 'CertificateSigned', message.payload?.status);
    await this.installCertificateHelperService.finalizeInstalledCertificate(
      tenantId,
      ocppConnectionName,
      message.payload.status,
      requestId,
    );
  }

  async _handleDeleteCertificate(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const pending = await this.deleteCertificateAttemptRepository.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, status: null },
    });
    if (!pending) return;

    await this.deleteCertificateAttemptRepository.updateByKey(
      tenantId,
      { status: message.payload.status },
      pending.id,
    );
    checkCertificateError(this._logger, ocppConnectionName, 'DeleteCertificate', message.payload?.status);
    if (message.payload.status === 'Accepted') {
      await this.installedCertificateRepository.deleteAllByQuery(tenantId, {
        where: {
          ocppConnectionName,
          hashAlgorithm: pending.hashAlgorithm,
          issuerNameHash: pending.issuerNameHash,
          issuerKeyHash: pending.issuerKeyHash,
          serialNumber: pending.serialNumber,
        },
      });
    }
  }

  async _handleGetInstalledCertificateIds(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const correlationId = message.context.correlationId;
    const certificateHashDataList = message.payload.certificateHashDataChain;

    if (message.payload.status === 'NotFound') {
      const request = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
        where: {
          ocppConnectionName,
          correlationId,
          origin: MessageOrigin.ChargingStationManagementSystem,
        },
      });
      const certificateType = request?.message?.[3]?.certificateType;
      await this.installedCertificateRepository.deleteAllByQuery(tenantId, {
        where: certificateType ? { ocppConnectionName, certificateType } : { ocppConnectionName },
      });
      return;
    }

    if (Array.isArray(certificateHashDataList) && certificateHashDataList.length > 0) {
      for (const wrap of certificateHashDataList) {
        const hashData = wrap.certificateHashData;
        const certificateType = wrap.certificateType;
        const existing = await this._installedCertificateRepository.readOnlyOneByQuery(tenantId, {
          where: { ocppConnectionName, certificateType },
        });
        if (existing) {
          await this._installedCertificateRepository.updateByKey(
            tenantId,
            {
              hashAlgorithm: hashData.hashAlgorithm,
              issuerNameHash: hashData.issuerNameHash,
              issuerKeyHash: hashData.issuerKeyHash,
              serialNumber: hashData.serialNumber,
            },
            existing.id,
          );
        } else {
          await this._installedCertificateRepository.create({
            tenantId,
            ocppConnectionName,
            certificateType,
            hashAlgorithm: hashData.hashAlgorithm,
            issuerNameHash: hashData.issuerNameHash,
            issuerKeyHash: hashData.issuerKeyHash,
            serialNumber: hashData.serialNumber,
          });
        }
      }
    }
  }

  async _handleInstallCertificate(message) {
    checkCertificateError(this._logger, message.context.ocppConnectionName, 'InstallCertificate', message.payload?.status);
    await this.installCertificateHelperService.finalizeInstalledCertificate(
      message.context.tenantId,
      message.context.ocppConnectionName,
      message.payload.status,
    );
  }

  async _verifySignCertRequest(csrString, tenantId, ocppConnectionName, certificateType) {
    if (
      !certificateType ||
      !['V2GCertificate', 'V2G20Certificate', 'ChargingStationCertificate'].includes(certificateType)
    ) {
      throw new Error(`Unsupported certificate type: ${certificateType}`);
    }
    const csr = parseCSRForVerification(csrString);
    if (!(await csr.verify())) {
      throw new Error('Verify the signature on this csr using its public key failed');
    }
    if (certificateType === 'ChargingStationCertificate') {
      const organizationName = await this._deviceModelRepository.readAllByQuerystring(tenantId, {
        tenantId,
        ocppConnectionName,
        component_name: 'SecurityCtrlr',
        variable_name: 'OrganizationName',
        type: 'Actual',
      });
      if (!organizationName || organizationName.length < 1) {
        throw new Error('Expected organizationName not found in DB');
      }
      const orgAttr = csr.subject.typesAndValues.find((a) => a.type === '2.5.4.10');
      if (!orgAttr) throw new Error('organizationName attribute not found in CSR');
      if (organizationName[0].value !== orgAttr.value.valueBlock.value) {
        throw new Error(
          `Expect organizationName ${organizationName[0].value} but get ${orgAttr.value} from the csr`,
        );
      }
    }
  }
}
