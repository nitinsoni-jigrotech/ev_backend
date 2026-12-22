import { LocalStorage } from '../../common/integrations/storage.js';
import { checkCertificateError } from '../utils/chargerFaultDetector.js';

export class TlsCredentialManager {
  constructor(config, fileStorage, logger = console) {
    this.config = config;
    this._fileStorage = fileStorage;
    this._logger = logger;
    this._credentialsPromise = this._readFromStorage().catch((err) => {
      checkCertificateError(this._logger, '_tls', 'TLS_CREDENTIAL_LOAD', err);
      throw err;
    });
  }

  async reload() {
    this._credentialsPromise = this._readFromStorage().catch((err) => {
      checkCertificateError(this._logger, '_tls', 'TLS_CREDENTIAL_RELOAD', err);
      throw err;
    });
    await this._credentialsPromise;
    this._logger.info?.('TLS credentials reloaded from storage');
  }

  async _readFromStorage() {
    const requiredPaths = [
      this.config.tlsKeyFilePath,
      this.config.tlsCertificateChainFilePath,
      ...(this.config.rootCACertificateFilePath ? [this.config.rootCACertificateFilePath] : []),
    ].filter(Boolean);

    let allExist = false;
    if (this._fileStorage?.exists && requiredPaths.length > 0) {
      const results = await Promise.all(requiredPaths.map((p) => this._fileStorage.exists(p)));
      allExist = results.every(Boolean);
    }

    const storage = allExist ? this._fileStorage : new LocalStorage('', '');

    const keyStr = await storage.getFile(this.config.tlsKeyFilePath);
    if (!keyStr) throw new Error(`TLS key file not found: ${this.config.tlsKeyFilePath}`);

    const certStr = await storage.getFile(this.config.tlsCertificateChainFilePath);
    if (!certStr) {
      throw new Error(`TLS certificate chain file not found: ${this.config.tlsCertificateChainFilePath}`);
    }

    const creds = {
      key: Buffer.from(keyStr),
      cert: Buffer.from(certStr),
    };

    if (this.config.rootCACertificateFilePath) {
      const caStr = await storage.getFile(this.config.rootCACertificateFilePath);
      if (caStr) creds.ca = Buffer.from(caStr);
    }
    return creds;
  }

  async getServerOptions(config = this.config) {
    const credentials = await this._credentialsPromise;
    return {
      ...credentials,
      requestCert: config.securityProfile > 2,
      rejectUnauthorized: config.securityProfile > 2,
    };
  }
}
