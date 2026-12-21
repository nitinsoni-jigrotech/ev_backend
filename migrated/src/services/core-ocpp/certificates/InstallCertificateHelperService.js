import path from 'node:path';
import jsrsasign from 'jsrsasign';
import { queryOne } from '../../../common/db/index.js';
import { extractCertificateDetails, generateCSR } from './CertificateUtil.js';

export const PemType = Object.freeze({
  Root: 'Root',
  SubCA: 'SubCA',
  Leaf: 'Leaf',
});

export class InstallCertificateHelperService {
  constructor(
    certificateRepository,
    installedCertificateRepository,
    installCertificateAttemptRepository,
    deleteCertificateAttemptRepository,
    certificateAuthorityService,
    networkConnection,
    fileStorage,
    logger = console,
  ) {
    this.certificateRepository = certificateRepository;
    this.installedCertificateRepository = installedCertificateRepository;
    this.installCertificateAttemptRepository = installCertificateAttemptRepository;
    this.deleteCertificateAttemptRepository = deleteCertificateAttemptRepository;
    this.certificateAuthorityService = certificateAuthorityService;
    this.networkConnection = networkConnection;
    this.fileStorage = fileStorage;
    this.logger = logger;
  }

  async prepareToInstallCertificate(
    tenantId,
    ocppConnectionName,
    certificate,
    certificateType,
    requestId = null,
  ) {
    const hash = this.getCertificateHash(certificate);
    const existingPending = await queryOne(
      `SELECT ica.*
       FROM "InstallCertificateAttempts" ica
       INNER JOIN "Certificates" c ON c."id" = ica."certificateId"
       WHERE ica."tenantId" = $1
         AND ica."ocppConnectionName" = $2
         AND ica."certificateType" = $3
         AND ica."status" IS NULL
         AND c."certificateFileHash" = $4
         ${requestId != null ? 'AND ica."requestId" = $5' : ''}
       LIMIT 1`,
      requestId != null
        ? [tenantId, ocppConnectionName, certificateType, hash, requestId]
        : [tenantId, ocppConnectionName, certificateType, hash],
    );

    if (!existingPending) {
      const details = extractCertificateDetails(certificate);
      let existingCertificate = await this.certificateRepository.readOnlyOneByQuery(tenantId, {
        where: { certificateFileHash: hash },
      });
      if (!existingCertificate) {
        existingCertificate = await this.createNewCertificate(
          certificate,
          details.serialNumber,
          details.issuerName,
          details.organizationName,
          details.commonName,
          details.countryName,
          details.validBefore,
          details.signatureAlgorithm,
          tenantId,
        );
      }
      await this.installCertificateAttemptRepository.create({
        tenantId,
        ocppConnectionName,
        certificateType,
        certificateId: existingCertificate.id,
        ...(requestId != null ? { requestId } : {}),
      });
    }
  }

  async finalizeInstalledCertificate(tenantId, ocppConnectionName, status, requestId = null) {
    const where = { ocppConnectionName, status: null };
    if (requestId != null) where.requestId = requestId;
    const existingPending = await this.installCertificateAttemptRepository.readOnlyOneByQuery(
      tenantId,
      { where },
    );

    if (!existingPending) return;

    await this.installCertificateAttemptRepository.updateByKey(
      tenantId,
      { status },
      existingPending.id,
    );

    if (status === 'Accepted') {
      const existingInstalled = await this.installedCertificateRepository.readOnlyOneByQuery(
        tenantId,
        {
          where: {
            ocppConnectionName,
            certificateType: existingPending.certificateType,
          },
        },
      );
      if (existingInstalled) {
        await this.installedCertificateRepository.updateByKey(
          tenantId,
          { certificateId: existingPending.certificateId },
          existingInstalled.id,
        );
      } else {
        const certificate = await this.certificateRepository.readByKey(
          tenantId,
          existingPending.certificateId,
        );
        if (certificate?.certificateFileId) {
          const certificateBuffer = await this.fileStorage.getFile(certificate.certificateFileId);
          if (!certificateBuffer) {
            this.logger.error?.(
              'Failed to retrieve certificate file from storage for certificate',
              certificate,
            );
            return;
          }
          const certString = Buffer.isBuffer(certificateBuffer)
            ? certificateBuffer.toString('utf8')
            : String(certificateBuffer);
          const cert = new jsrsasign.X509();
          cert.readCertPEM(certString);
          await this.installedCertificateRepository.create({
            tenantId,
            ocppConnectionName,
            certificateId: existingPending.certificateId,
            certificateType: existingPending.certificateType,
          });
        }
      }
    }
  }

  async createNewCertificate(
    certificate,
    serialNumber,
    issuerName,
    organizationName,
    commonName,
    countryName,
    validBefore,
    signatureAlgorithm,
    tenantId = 1,
  ) {
    const certificateHash = this.getCertificateHash(certificate);
    const certificateFileId = await this.fileStorage.saveFile(
      `Existing_Cert_${serialNumber}.pem`,
      Buffer.from(certificate),
    );
    return this.certificateRepository.create({
      tenantId,
      serialNumber,
      issuerName,
      organizationName,
      commonName,
      countryName,
      validBefore: validBefore?.toISOString ? validBefore.toISOString() : validBefore,
      signatureAlgorithm,
      certificateFileId,
      certificateFileHash: certificateHash,
    });
  }

  async handleUploadExistingCertificate(tenantId, identifier, uploadExistingCertificate, filePath) {
    this.logger.info?.(
      `Uploading existing ${uploadExistingCertificate.certificateType} certificate for charger ${identifier}`,
    );
    const certificate = uploadExistingCertificate.certificate;
    const details = extractCertificateDetails(certificate);
    const hash = this.getCertificateHash(certificate);

    let existingInstalled = await this.installedCertificateRepository.readOnlyOneByQuery(tenantId, {
      where: {
        ocppConnectionName: identifier,
        certificateType: uploadExistingCertificate.certificateType,
      },
    });

    if (existingInstalled) {
      let existingCertificate = existingInstalled.certificateId
        ? await this.certificateRepository.readByKey(tenantId, existingInstalled.certificateId)
        : null;
      if (existingCertificate && existingCertificate.certificateFileId) {
        throw new Error('Cannot upload exiting certificate because it already exists');
      }
      if (existingCertificate && !existingCertificate.certificateFileId) {
        const certificateFileId = await this.fileStorage.saveFile(
          `Existing_Key_${details.serialNumber}.pem`,
          Buffer.from(certificate),
          filePath,
        );
        await this.certificateRepository.create({ ...existingCertificate, certificateFileId });
      } else {
        existingCertificate = await this.certificateRepository.readOnlyOneByQuery(tenantId, {
          where: { certificateFileHash: hash },
        });
        if (!existingCertificate) {
          existingCertificate = await this.createNewCertificate(
            certificate,
            details.serialNumber,
            details.issuerName,
            details.organizationName,
            details.commonName,
            details.countryName,
            details.validBefore,
            details.signatureAlgorithm,
            tenantId,
          );
        }
        existingInstalled = await this.installedCertificateRepository.updateByKey(
          tenantId,
          { certificateId: existingCertificate.id },
          existingInstalled.id,
        );
      }
    } else {
      let existingCertificate = await this.certificateRepository.readOnlyOneByQuery(tenantId, {
        where: { certificateFileHash: hash },
      });
      if (!existingCertificate) {
        existingCertificate = await this.createNewCertificate(
          certificate,
          details.serialNumber,
          details.issuerName,
          details.organizationName,
          details.commonName,
          details.countryName,
          details.validBefore,
          details.signatureAlgorithm,
          tenantId,
        );
      }
      existingInstalled = await this.installedCertificateRepository.create({
        tenantId,
        ocppConnectionName: identifier,
        certificateId: existingCertificate.id,
        certificateType: uploadExistingCertificate.certificateType,
      });
    }
    return existingInstalled;
  }

  async generateSubCACertificateSignedByCAServer(certificate) {
    const [csrPem, privateKeyPem] = generateCSR(certificate);
    const signedCertificate =
      await this.certificateAuthorityService.signedSubCaCertificateByExternalCA(csrPem);
    return [signedCertificate, privateKeyPem];
  }

  async storeCertificateAndKey(tenantId, certificateEntity, certPem, keyPem, filePrefix, filePath) {
    const certificateHash = this.getCertificateHash(certPem);
    const privateKeyFileId = await this.fileStorage.saveFile(
      `${filePrefix}_Key_${certificateEntity.serialNumber}.pem`,
      Buffer.from(keyPem),
      filePath,
    );
    const certificateFileId = await this.fileStorage.saveFile(
      `${filePrefix}_Certificate_${certificateEntity.serialNumber}.pem`,
      Buffer.from(certPem),
      filePath,
    );
    const certObj = new jsrsasign.X509();
    certObj.readCertPEM(certPem);
    return this.certificateRepository.createOrUpdateCertificate(tenantId, {
      ...certificateEntity,
      privateKeyFileId,
      certificateFileId,
      certificateFileHash: certificateHash,
      issuerName: certObj.getIssuerString(),
      tenantId,
    });
  }

  async saveCertificatesToServerConfigs(
    websocketServersConfig,
    certificateChainPem,
    leafKeyPem,
    subCAKeyPem,
    rootCACertPem,
  ) {
    const tlsServers = (websocketServersConfig || []).filter((c) => c.securityProfile >= 2);
    for (const serverConfig of tlsServers) {
      if (serverConfig.tlsCertificateChainFilePath) {
        await this.fileStorage.saveFile(
          path.basename(serverConfig.tlsCertificateChainFilePath),
          Buffer.from(certificateChainPem),
          path.dirname(serverConfig.tlsCertificateChainFilePath),
        );
      }
      if (serverConfig.tlsKeyFilePath) {
        await this.fileStorage.saveFile(
          path.basename(serverConfig.tlsKeyFilePath),
          Buffer.from(leafKeyPem),
          path.dirname(serverConfig.tlsKeyFilePath),
        );
      }
      if (serverConfig.mtlsCertificateAuthorityKeyFilePath) {
        await this.fileStorage.saveFile(
          path.basename(serverConfig.mtlsCertificateAuthorityKeyFilePath),
          Buffer.from(subCAKeyPem),
          path.dirname(serverConfig.mtlsCertificateAuthorityKeyFilePath),
        );
      }
      if (rootCACertPem && serverConfig.rootCACertificateFilePath) {
        await this.fileStorage.saveFile(
          path.basename(serverConfig.rootCACertificateFilePath),
          Buffer.from(rootCACertPem),
          path.dirname(serverConfig.rootCACertificateFilePath),
        );
      }
      this.logger.info?.(`Saved TLS certificate files for server ${serverConfig.id}`);
    }
  }

  getCertificateHash(pemString) {
    try {
      const cert = new jsrsasign.X509();
      cert.readCertPEM(pemString);
      return jsrsasign.KJUR.crypto.Util.sha256(cert.hex);
    } catch {
      throw new Error('Invalid PEM format or unsupported certificate');
    }
  }
}
