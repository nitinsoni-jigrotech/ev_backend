import fs from 'node:fs/promises';
import * as acme from 'acme-client';
import { LocalStorage } from '../../../common/integrations/storage.js';
import { createSignedCertificateFromCSR, parseCertificateChainPem } from './CertificateUtil.js';

export class AcmeClient {
  constructor(config, fileStorage, securityCertChainKeyMap, client, logger = console) {
    this._fileStorage = fileStorage;
    this._securityCertChainKeyMap = securityCertChainKeyMap;
    this._client = client;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'Acme' }) : logger;
    this._email = config.util.certificateAuthority.chargingStationCA.acme?.email;
    this._preferredChain = { name: 'ISRG Root X1', file: 'isrgrootx1' };
  }

  static async create(config, fileStorage, logger = console, client = null) {
    const log = logger?.getSubLogger ? logger.getSubLogger({ name: 'Acme' }) : logger;
    const securityProfile3Servers = (config.util?.networkConnection?.websocketServers || []).filter(
      (s) => s.securityProfile === 3,
    );
    const requiredPaths = securityProfile3Servers.flatMap((s) => [
      s.tlsCertificateChainFilePath,
      s.mtlsCertificateAuthorityKeyFilePath,
    ]);
    const existResults = await Promise.all(requiredPaths.map((p) => fileStorage.exists(p)));
    const allExistInFileStorage = existResults.every(Boolean);
    const storage = allExistInFileStorage ? fileStorage : new LocalStorage('', '');
    const diskStorage = new LocalStorage('', '');

    const securityCertChainKeyMap = new Map();
    for (const server of securityProfile3Servers) {
      const certChainBuf = await storage.getFile(server.tlsCertificateChainFilePath);
      const mtlsKeyBuf = await storage.getFile(server.mtlsCertificateAuthorityKeyFilePath);
      if (certChainBuf === undefined || mtlsKeyBuf === undefined) {
        throw new Error(`Certificate file not found for server ${server.id}`);
      }
      securityCertChainKeyMap.set(server.id, [
        Buffer.isBuffer(certChainBuf) ? certChainBuf.toString('utf8') : String(certChainBuf),
        Buffer.isBuffer(mtlsKeyBuf) ? mtlsKeyBuf.toString('utf8') : String(mtlsKeyBuf),
      ]);
    }

    const acmeEnv = config.util?.certificateAuthority?.chargingStationCA?.acme?.env;
    const directoryUrl =
      acmeEnv === 'production'
        ? acme.directory.letsencrypt.production
        : acme.directory.letsencrypt.staging;

    let resolvedClient = client;
    if (!resolvedClient) {
      const accountKeyFilePath =
        config.util?.certificateAuthority?.chargingStationCA?.acme?.accountKeyFilePath;
      const accountKeyBuf = await diskStorage.getFile(accountKeyFilePath);
      if (!accountKeyBuf) {
        throw new Error('Account key file not found');
      }
      resolvedClient = new acme.Client({
        directoryUrl,
        accountKey: Buffer.isBuffer(accountKeyBuf) ? accountKeyBuf.toString('utf8') : accountKeyBuf,
      });
    }

    return new AcmeClient(config, fileStorage, securityCertChainKeyMap, resolvedClient, log);
  }

  async getRootCACertificate() {
    const response = await fetch(`https://letsencrypt.org/certs/${this._preferredChain.file}.pem`);
    if (!response.ok && response.status !== 304) {
      throw new Error(`Failed to fetch certificate: ${response.status}: ${await response.text()}`);
    }
    return response.text();
  }

  async signCertificateByExternalCA(csrString) {
    const folderPath = '/usr/local/apps/citrineos/Server/src/assets/.well-known/acme-challenge';
    const cert = await this._client?.auto({
      csr: csrString,
      email: this._email,
      termsOfServiceAgreed: true,
      preferredChain: this._preferredChain.name,
      challengePriority: ['http-01'],
      skipChallengeVerification: true,
      challengeCreateFn: async (_authz, challenge, keyAuthorization) => {
        if (typeof this._fileStorage.createDirectory === 'function') {
          if (!(await this._fileStorage.exists(folderPath))) {
            await this._fileStorage.createDirectory(folderPath, { recursive: true });
          }
        } else {
          await fs.mkdir(folderPath, { recursive: true }).catch(() => {});
        }
        await this._fileStorage.saveFile(challenge.token, Buffer.from(keyAuthorization), folderPath);
      },
      challengeRemoveFn: async () => {
        if (typeof this._fileStorage.deleteFile === 'function') {
          await this._fileStorage.deleteFile(folderPath, { recursive: true, force: true });
        }
      },
    });
    if (!cert) throw new Error('Failed to get signed certificate');
    return cert;
  }

  async getCertificateChain(csrString) {
    const nextEntry = this._securityCertChainKeyMap.entries().next().value;
    if (!nextEntry) {
      throw new Error('Failed to get certificate chain, securityCertChainKeyMap is empty');
    }
    const [, [certChain, subCAPrivateKey]] = nextEntry;
    const certChainArray = parseCertificateChainPem(certChain);
    if (certChainArray.length < 2) {
      throw new Error(
        `The size of the chain is ${certChainArray.length}. Sub CA certificate for signing not found`,
      );
    }
    const signedCertPem = createSignedCertificateFromCSR(
      csrString,
      certChainArray[1],
      subCAPrivateKey,
    ).getPEM();
    certChainArray[0] = signedCertPem.replace(/\n+$/, '');
    return certChainArray.join('\n');
  }

  updateCertificateChainKeyMap(serverId, certificateChain, privateKey) {
    if (this._securityCertChainKeyMap.has(serverId)) {
      this._securityCertChainKeyMap.set(serverId, [certificateChain, privateKey]);
      this._logger.info?.(`Updated certificate chain key map for server ${serverId}`);
    } else {
      this._logger.error?.(`Server ${serverId} not found in the map`);
    }
  }
}
