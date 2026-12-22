import { CacheNamespace } from '../../common/integrations/cache.js';
import { queryOne, hasDbPool } from '../../common/db/index.js';
import { createIdentifier } from '../base.js';
import { CryptoUtils } from '../../common/utils/crypto.js';
import { emitChargerStream } from '../utils/chargerFaultDetector.js';

export function getClientIdFromUrl(url = '') {
  return String(url).split('?')[0].split('/').filter(Boolean).pop() || '';
}

export function extractBasicCredentials(req) {
  const auth = String(req?.headers?.authorization || '');
  if (!auth.toLowerCase().startsWith('basic ')) {
    return { username: null, password: null };
  }
  try {
    const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx < 0) return { username: null, password: null };
    return { username: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
  } catch {
    return { username: null, password: null };
  }
}

export class UpgradeAuthenticationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpgradeAuthenticationError';
  }

  terminateConnection(socket) {
    try {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.end();
      socket.destroy();
    } catch {
      // ignore closed socket
    }
  }
}

export class UpgradeUnknownError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UpgradeUnknownError';
  }

  terminateConnection(socket) {
    try {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.end();
      socket.destroy();
    } catch {
      // ignore closed socket
    }
  }
}

class AuthenticatorFilter {
  constructor(logger = console) {
    this._logger = logger;
  }

  shouldFilter(_options) {
    return true;
  }

  async authenticate(tenantId, identifier, request, options = {}) {
    if (!this.shouldFilter(options)) return;
    await this.filter(tenantId, identifier, request, options);
  }
}

export class UnknownStationFilter extends AuthenticatorFilter {
  constructor(locationRepository, logger = console) {
    super(logger);
    this._locationRepository = locationRepository;
  }

  shouldFilter(options) {
    return !options?.allowUnknownChargingStations;
  }

  async filter(tenantId, identifier) {
    const isKnown = await this._locationRepository?.doesChargingStationExistByStationId?.(
      tenantId,
      identifier,
    );
    if (!isKnown) {
      throw new UpgradeUnknownError(`Unknown identifier ${identifier}`);
    }
  }
}

export class ConnectedStationFilter extends AuthenticatorFilter {
  constructor(cache, logger = console) {
    super(logger);
    this._cache = cache;
  }

  async filter(tenantId, ocppConnectionName) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const existing = await this._cache?.get?.(identifier, CacheNamespace.Connections);
    if (existing !== null && existing !== undefined) {
      throw new UpgradeAuthenticationError(
        `New connection attempted for already connected identifier ${identifier}`,
      );
    }
  }
}

export class NetworkProfileFilter extends AuthenticatorFilter {
  constructor(deviceModelRepository, logger = console) {
    super(logger);
    this._deviceModelRepository = deviceModelRepository;
  }

  async filter(tenantId, identifier, _request, options) {
    const allowed = await this._isConfigurationSlotAllowed(
      tenantId,
      identifier,
      options.securityProfile,
    );
    if (!allowed) {
      throw new UpgradeAuthenticationError(`SecurityProfile not allowed ${options.securityProfile}`);
    }
  }

  async _isConfigurationSlotAllowed(tenantId, identifier, securityProfile) {
    if (!this._deviceModelRepository?.readAllByQuerystring) return true;
    const rows = await this._deviceModelRepository
      .readAllByQuerystring(tenantId, {
        tenantId,
        ocppConnectionName: identifier,
        component_name: 'OCPPCommCtrlr',
        variable_name: 'NetworkConfigurationPriority',
        type: 'Actual',
      })
      .catch(() => []);

    const configStr = rows?.[0]?.value;
    if (!configStr || String(configStr).trim() === '') {
      this._logger?.debug?.('Has no configuration slots configured');
      return true;
    }

    const slots = String(configStr)
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => {
        if (Number.isNaN(n)) {
          this._logger?.error?.(`NetworkConfigurationPriority elements must be integers: ${configStr}`);
          return false;
        }
        return true;
      });
    if (slots.length === 0) return true;
    if (!hasDbPool()) return slots.includes(Number(securityProfile));

    let allowed = false;
    for (const configurationSlot of slots) {
      const mapping = await queryOne(
        `SELECT csnp."websocketServerConfigId", snp."securityProfile"
           FROM "ChargingStationNetworkProfiles" csnp
           LEFT JOIN "ServerNetworkProfiles" snp ON snp."id" = csnp."websocketServerConfigId"
          WHERE csnp."tenantId" = $1
            AND csnp."ocppConnectionName" = $2
            AND csnp."configurationSlot" = $3
          LIMIT 1`,
        [tenantId, identifier, configurationSlot],
      ).catch(() => null);
      if (mapping) {
        if (
          mapping.securityProfile !== null &&
          mapping.securityProfile !== undefined &&
          Number(securityProfile) >= Number(mapping.securityProfile)
        ) {
          allowed = true;
        }
      } else {
        this._logger?.warn?.('Unknown configuration slot; skipping security profile network profile check.');
        allowed = true;
      }
    }
    if (!allowed) {
      emitChargerStream(
        this._logger,
        identifier,
        'connection',
        'warn',
        `Station ${identifier} unable to connect with security profile ${securityProfile}`,
      );
    }
    return allowed;
  }
}

export class BasicAuthenticationFilter extends AuthenticatorFilter {
  constructor(deviceModelRepository, logger = console) {
    super(logger);
    this._deviceModelRepository = deviceModelRepository;
  }

  shouldFilter(options) {
    return (
      (options?.securityProfile === 1 || options?.securityProfile === 2) &&
      !options?.ignoreAuthenticationHeaders
    );
  }

  async filter(tenantId, ocppConnectionName, request) {
    const { username, password } = extractBasicCredentials(request);
    if (!username || !password) {
      throw new UpgradeAuthenticationError('Auth header missing or incorrectly formatted');
    }
    if (username !== ocppConnectionName || !(await this._isPasswordValid(tenantId, username, password))) {
      throw new UpgradeAuthenticationError(`Unauthorized ${ocppConnectionName}`);
    }
  }

  async _isPasswordValid(tenantId, username, password) {
    const rows = await this._deviceModelRepository
      ?.readAllByQuerystring?.(tenantId, {
        tenantId,
        ocppConnectionName: username,
        component_name: 'SecurityCtrlr',
        variable_name: 'BasicAuthPassword',
        type: 'Actual',
      })
      .catch(() => []);

    if (rows && rows[0]?.value) {
      return CryptoUtils.isPasswordMatch(password, String(rows[0].value));
    }
    emitChargerStream(this._logger, username, 'connection', 'warn', `Has no BasicAuth password configured for ${username}`);
    return false;
  }
}

export class Authenticator {
  constructor(
    unknownStationFilter,
    connectedStationFilter,
    networkProfileFilter,
    basicAuthenticationFilter,
    logger = console,
  ) {
    this._unknownStationFilter = unknownStationFilter;
    this._connectedStationFilter = connectedStationFilter;
    this._networkProfileFilter = networkProfileFilter;
    this._basicAuthenticationFilter = basicAuthenticationFilter;
    this._logger = logger;
  }

  async authenticate(request, tenantId, options = {}) {
    const identifier = getClientIdFromUrl(request.url);
    await this._unknownStationFilter?.authenticate(tenantId, identifier, request, options);
    await this._connectedStationFilter?.authenticate(tenantId, identifier, request, options);
    await this._networkProfileFilter?.authenticate(tenantId, identifier, request, options);
    await this._basicAuthenticationFilter?.authenticate(tenantId, identifier, request, options);
    return { identifier };
  }
}
