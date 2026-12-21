import {
  HUBJECT_DEFAULT_BASEURL,
  HUBJECT_DEFAULT_CLIENTID,
  HUBJECT_DEFAULT_CLIENTSECRET,
  HUBJECT_DEFAULT_TOKENURL,
} from '../../../common/config/constants.js';
import { createPemBlock } from './CertificateUtil.js';

export class HubjectClient {
  static AUTH_TOKEN_CACHE_KEY = 'HUBJECT_AUTH_TOKEN';
  static AUTH_TOKEN_CACHE_NAMESPACE = 'hubject';

  constructor(config, cache, logger = console) {
    const hubjectConfig = config.util?.certificateAuthority?.v2gCA?.hubject;
    if (!hubjectConfig) {
      throw new Error('Missing Hubject configuration');
    }
    this._baseUrl = hubjectConfig.baseUrl;
    this._tokenUrl = hubjectConfig.tokenUrl;
    this._clientId = hubjectConfig.clientId;
    this._clientSecret = hubjectConfig.clientSecret;
    this._cache = cache;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'Hubject' }) : logger;
  }

  async getSignedCertificate(csrString) {
    return this._makeAuthenticatedRequest(async () => {
      const url = `${this._baseUrl}/.well-known/cpo/simpleenroll`;
      return fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/pkcs10',
          Authorization: await this._getAuthorizationToken(),
          'Content-Type': 'application/pkcs10',
        },
        body: csrString,
      });
    }, 'Get signed certificate response is unexpected');
  }

  async getCACertificates() {
    return this._makeAuthenticatedRequest(async () => {
      const url = `${this._baseUrl}/.well-known/cpo/cacerts`;
      return fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/pkcs10, application/pkcs7',
          Authorization: await this._getAuthorizationToken(),
          'Content-Transfer-Encoding': 'application/pkcs10',
        },
      });
    }, 'Get CA certificates response is unexpected');
  }

  async getSignedContractData(xsdMsgDefNamespace, certificateInstallationReq) {
    const responseText = await this._makeAuthenticatedRequest(async () => {
      const url = `${this._baseUrl}/v1/ccp/signedContractData`;
      return fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: await this._getAuthorizationToken(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ certificateInstallationReq, xsdMsgDefNamespace }),
      });
    }, 'Get signed contract data response is unexpected');

    const contractData = JSON.parse(responseText);
    let certificateInstallationRes;
    for (const emaidContent of contractData?.CCPResponse?.emaidContent || []) {
      if (emaidContent.messageDef?.certificateInstallationRes) {
        certificateInstallationRes = emaidContent.messageDef.certificateInstallationRes;
      }
    }
    if (!certificateInstallationRes) {
      throw new Error('Failed to find CertificateInstallationRes in response.');
    }
    return certificateInstallationRes;
  }

  async getRootCertificates() {
    const responseText = await this._makeAuthenticatedRequest(async () => {
      const url = `${this._baseUrl}/v1/root/rootCerts`;
      return fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: await this._getAuthorizationToken(),
        },
      });
    }, 'Get root certificates response is unexpected');

    const rootCertificatesResponse = JSON.parse(responseText);
    return (rootCertificatesResponse?.RootCertificateCollection?.rootCertificates || []).map((r) =>
      createPemBlock(r.caCertificate),
    );
  }

  async _getDefaultToken(tokenUrl) {
    const response = await fetch(tokenUrl, { method: 'GET' });
    if (!response.ok && response.status !== 304) {
      throw new Error(`Get token response is unexpected: ${response.status}: ${await response.text()}`);
    }
    const token = (await response.json()).data;
    let tokenValue = token.split('Bearer ')[1];
    tokenValue = tokenValue.split('\n')[0];
    return `Bearer ${tokenValue}`;
  }

  async _getAuthorizationToken(retryCount = 0) {
    if (
      this._baseUrl === HUBJECT_DEFAULT_BASEURL &&
      this._tokenUrl === HUBJECT_DEFAULT_TOKENURL &&
      this._clientId === HUBJECT_DEFAULT_CLIENTID &&
      this._clientSecret === HUBJECT_DEFAULT_CLIENTSECRET
    ) {
      this._logger.warn?.('Using default Hubject credentials.');
      return this._getDefaultToken(this._tokenUrl);
    }

    const MAX_RETRIES = 10;
    if (retryCount >= MAX_RETRIES) {
      throw new Error(`Max retries (${MAX_RETRIES}) exceeded while waiting for auth token.`);
    }

    const cachedToken = await this._cache.get(
      HubjectClient.AUTH_TOKEN_CACHE_KEY,
      HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE,
    );
    if (cachedToken) return cachedToken;

    const lockKey = `${HubjectClient.AUTH_TOKEN_CACHE_KEY}_LOCK`;
    const lockAcquired = await this._cache.setIfNotExist(
      lockKey,
      'locked',
      HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE,
      30,
    );
    if (!lockAcquired) {
      const waitMs = 1000 + retryCount * 500;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return this._getAuthorizationToken(retryCount + 1);
    }

    try {
      const tokenAfterLock = await this._cache.get(
        HubjectClient.AUTH_TOKEN_CACHE_KEY,
        HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE,
      );
      if (tokenAfterLock) return tokenAfterLock;
      return await this._fetchNewToken();
    } finally {
      await this._cache.remove(lockKey, HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE);
    }
  }

  async _fetchNewToken() {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this._clientId,
      client_secret: this._clientSecret,
      audience: this._baseUrl,
    });
    const response = await fetch(this._tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!response.ok) {
      throw new Error(`Get token response is unexpected: ${response.status}: ${await response.text()}`);
    }
    const tokenResponse = await response.json();
    if (!tokenResponse.access_token) {
      throw new Error('Error while making call for hubject auth token');
    }
    const token = `Bearer ${tokenResponse.access_token}`;
    const expiresIn = tokenResponse.expires_in || 3600;
    await this._cache.set(
      HubjectClient.AUTH_TOKEN_CACHE_KEY,
      token,
      HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE,
      expiresIn - 60,
    );
    return token;
  }

  async _makeAuthenticatedRequest(requestFn, errorPrefix) {
    let response = await requestFn();
    if (response.status === 403 || response.status === 401) {
      await this._cache.remove(
        HubjectClient.AUTH_TOKEN_CACHE_KEY,
        HubjectClient.AUTH_TOKEN_CACHE_NAMESPACE,
      );
      response = await requestFn();
    }
    if (response.status !== 200) {
      const msg = `${errorPrefix}: ${response.status}: ${await response.text()}`;
      this._logger.error?.(msg);
      throw new Error(msg);
    }
    return response.text();
  }
}
