import jsrsasign from 'jsrsasign';
import * as pkijs from 'pkijs';
import { LocalStorage } from '../../../common/integrations/storage.js';
import { AcmeClient } from './AcmeClient.js';
import { HubjectClient } from './HubjectClient.js';
import {
  createPemBlock,
  extractCertificateArrayFromEncodedString,
  extractEncodedContentFromCSR,
  parseCertificateChainPem,
  parseX509Date,
  sendOCSPRequest,
} from './CertificateUtil.js';

const { KJUR, X509 } = jsrsasign;

let pkijsEngineInitialized = false;
function ensurePkijsEngine() {
  if (pkijsEngineInitialized) return;
  if (globalThis.crypto) {
    const engine = new pkijs.CryptoEngine({ crypto: globalThis.crypto });
    pkijs.setEngine('crypto', engine);
    pkijsEngineInitialized = true;
  }
}

export class CertificateAuthorityService {
  constructor(
    config,
    cache,
    logger = console,
    chargingStationClient = null,
    v2gClient = null,
    fileStorage = null,
  ) {
    ensurePkijsEngine();
    this._config = config;
    this._cache = cache;
    this._logger = logger?.getSubLogger
      ? logger.getSubLogger({ name: 'CertificateAuthorityService' })
      : logger;
    this._fileStorage = fileStorage || new LocalStorage('', '');
    this._v2gClient = v2gClient || CertificateAuthorityService._instantiateV2GClient(config, cache, this._logger);
    this._chargingStationClientPromise = chargingStationClient
      ? Promise.resolve(chargingStationClient)
      : null;
  }

  _getChargingStationClient() {
    if (!this._chargingStationClientPromise) {
      this._chargingStationClientPromise =
        CertificateAuthorityService._instantiateChargingStationClient(
          this._config,
          this._fileStorage,
          this._logger,
        ).catch((err) => {
          this._chargingStationClientPromise = null;
          throw err;
        });
    }
    return this._chargingStationClientPromise;
  }

  async getCertificateChain(csrString, ocppConnectionName, certificateType) {
    this._logger.info?.(
      `Getting certificate chain for certificateType: ${certificateType} and ocppConnectionName: ${ocppConnectionName}`,
    );
    switch (certificateType) {
      case 'V2GCertificate':
      case 'V2G20Certificate': {
        const signedCert = await this._v2gClient.getSignedCertificate(
          extractEncodedContentFromCSR(csrString),
        );
        const caCerts = await this._v2gClient.getCACertificates();
        return this._createCertificateChainWithoutRootCA(signedCert, caCerts);
      }
      case 'ChargingStationCertificate':
        return (await this._getChargingStationClient()).getCertificateChain(csrString);
      default:
        throw new Error(`Unsupported certificate type: ${certificateType}`);
    }
  }

  async signedSubCaCertificateByExternalCA(csrString) {
    return (await this._getChargingStationClient()).signCertificateByExternalCA(csrString);
  }

  async getSignedContractData(iso15118SchemaVersion, exiRequest) {
    return this._v2gClient.getSignedContractData(iso15118SchemaVersion, exiRequest);
  }

  async getRootCACertificateFromExternalCA(certificateType) {
    switch (certificateType) {
      case 'V2GRootCertificate': {
        const caCerts = await this._v2gClient.getCACertificates();
        const rootCACert = extractCertificateArrayFromEncodedString(caCerts).pop();
        if (rootCACert) {
          return createPemBlock(Buffer.from(rootCACert.toSchema().toBER(false)).toString('base64'));
        }
        throw new Error(`V2GRootCertificate not found from ${caCerts}`);
      }
      case 'CSMSRootCertificate':
        return (await this._getChargingStationClient()).getRootCACertificate();
      default:
        throw new Error(`Certificate type: ${certificateType} not implemented.`);
    }
  }

  async updateSecurityCertChainKeyMap(serverId, certificateChain, privateKey) {
    (await this._getChargingStationClient()).updateCertificateChainKeyMap(
      serverId,
      certificateChain,
      privateKey,
    );
  }

  async validateCertificateChainPem(certificateChainPem) {
    const certificatePems = parseCertificateChainPem(certificateChainPem);
    if (certificatePems.length < 1) return 'NoCertificateAvailable';

    try {
      const rootCerts = await this._v2gClient.getRootCertificates();
      const lastCertInChain = new X509();
      lastCertInChain.readCertPEM(certificatePems[certificatePems.length - 1]);
      let rootCertPem;
      for (const rootCert of rootCerts) {
        const root = new X509();
        root.readCertPEM(rootCert);
        if (
          root.getSubjectString() === lastCertInChain.getIssuerString() &&
          root.getExtSubjectKeyIdentifier()?.kid?.hex ===
            lastCertInChain.getExtAuthorityKeyIdentifier()?.kid?.hex
        ) {
          rootCertPem = rootCert;
          break;
        }
      }
      if (!rootCertPem) return 'NoCertificateAvailable';
      certificatePems.push(rootCertPem);

      for (let i = 0; i < certificatePems.length - 1; i++) {
        const subjectCert = new X509();
        subjectCert.readCertPEM(certificatePems[i]);
        const notAfter = parseX509Date(subjectCert.getNotAfter());
        if (notAfter && notAfter.getTime() < Date.now()) {
          return 'CertificateExpired';
        }
        const ocspUrls = subjectCert.getExtAIAInfo()?.ocsp;
        if (!ocspUrls || ocspUrls.length === 0) return 'CertChainError';

        const ocspRequest = new KJUR.asn1.ocsp.OCSPRequest({
          reqList: [{ issuerCert: certificatePems[i + 1], subjectCert: certificatePems[i] }],
        });
        const ocspResponse = KJUR.asn1.ocsp.OCSPUtil.getOCSPResponseInfo(
          await sendOCSPRequest(ocspRequest, ocspUrls[0]),
        );
        if (ocspResponse.certStatus === 'revoked') return 'CertificateRevoked';
        if (ocspResponse.certStatus !== 'good') return 'NoCertificateAvailable';
      }
    } catch (error) {
      this._logger.error?.(`Failed to validate certificate chain: ${error}`);
      return 'NoCertificateAvailable';
    }
    return 'Accepted';
  }

  async validateCertificateHashData(ocspRequestData) {
    for (const reqData of ocspRequestData) {
      const ocspRequest = new KJUR.asn1.ocsp.Request({
        alg: reqData.hashAlgorithm,
        keyhash: reqData.issuerKeyHash,
        namehash: reqData.issuerNameHash,
        serial: reqData.serialNumber,
      });
      try {
        const ocspResponse = KJUR.asn1.ocsp.OCSPUtil.getOCSPResponseInfo(
          await sendOCSPRequest(ocspRequest, reqData.responderURL),
        );
        if (ocspResponse.certStatus === 'revoked') return 'CertificateRevoked';
        if (ocspResponse.certStatus !== 'good') return 'NoCertificateAvailable';
      } catch (error) {
        this._logger.error?.(`Failed to fetch OCSP response: ${error}`);
        return 'NoCertificateAvailable';
      }
    }
    return 'Accepted';
  }

  _createCertificateChainWithoutRootCA(signedCert, caCerts) {
    let certificateChain = '';
    const leafRaw = extractCertificateArrayFromEncodedString(signedCert)[0];
    if (!leafRaw) {
      throw new Error(`Cannot extract leaf certificate from the pem: ${signedCert}`);
    }
    certificateChain += createPemBlock(
      Buffer.from(leafRaw.toSchema().toBER(false)).toString('base64'),
    );
    const chainWithoutRoot = extractCertificateArrayFromEncodedString(caCerts).slice(0, -1);
    for (const certItem of chainWithoutRoot) {
      certificateChain += createPemBlock(
        Buffer.from(certItem.toSchema().toBER(false)).toString('base64'),
      );
    }
    return certificateChain;
  }

  static _instantiateV2GClient(config, cache, logger) {
    const name = config.util?.certificateAuthority?.v2gCA?.name;
    if (name === 'hubject') return new HubjectClient(config, cache, logger);
    throw new Error(`Unsupported V2G CA: ${name}`);
  }

  static async _instantiateChargingStationClient(config, fileStorage, logger) {
    const name = config.util?.certificateAuthority?.chargingStationCA?.name;
    if (name === 'acme') return AcmeClient.create(config, fileStorage, logger);
    throw new Error(`Unsupported Charging Station CA: ${name}`);
  }
}
