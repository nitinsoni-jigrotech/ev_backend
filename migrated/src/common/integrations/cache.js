import { createClient } from 'redis';

export const CacheNamespace = Object.freeze({
  Connections: 'Connections',
  Transactions: 'Transactions',
  TenantPathMapping: 'TenantPathMapping',
  BootStatus: 'boot_status',
  Other: 'other',
  CentralSystem: 'csms',
  ChargingStation: 'cs',
  Protocol: 'prtcl',
  Default: 'default',
});

export class MemoryCache {
  constructor() {
    this._cache = new Map();
    this._timeouts = new Map();
    this._subscribers = new Map();
  }

  _key(key, namespace) {
    return `${namespace || CacheNamespace.Default}:${key}`;
  }

  async exists(key, namespace) {
    return this._cache.has(this._key(key, namespace));
  }

  async existsAnyInNamespace(namespace) {
    const prefix = `${namespace || CacheNamespace.Default}:`;
    for (const k of this._cache.keys()) {
      if (k.startsWith(prefix)) return true;
    }
    return false;
  }

  async get(key, namespace, parse = (val) => val) {
    const fullKey = this._key(key, namespace);
    if (!this._cache.has(fullKey)) return null;
    const raw = this._cache.get(fullKey);
    return parse ? parse(raw) : raw;
  }

  async set(key, value, namespace, expireInSeconds) {
    const fullKey = this._key(key, namespace);
    const valStr = typeof value === 'string' ? value : JSON.stringify(value);
    this._cache.set(fullKey, valStr);
    this._notify(fullKey, valStr);
    if (expireInSeconds && expireInSeconds > 0) {
      this._scheduleExpire(fullKey, expireInSeconds);
    }
    return true;
  }

  async setIfNotExist(key, value, namespace, expireInSeconds) {
    const fullKey = this._key(key, namespace);
    if (this._cache.has(fullKey)) return false;
    await this.set(key, value, namespace, expireInSeconds);
    return true;
  }

  async remove(key, namespace) {
    const fullKey = this._key(key, namespace);
    const existed = this._cache.delete(fullKey);
    if (this._timeouts.has(fullKey)) {
      clearTimeout(this._timeouts.get(fullKey));
      this._timeouts.delete(fullKey);
    }
    this._notify(fullKey, null);
    return existed ? 1 : 0;
  }

  async updateExpiration(key, expireInSeconds, namespace) {
    const fullKey = this._key(key, namespace);
    if (!this._cache.has(fullKey)) return false;
    this._scheduleExpire(fullKey, expireInSeconds);
    return true;
  }

  async onChange(key, timeoutSeconds, namespace) {
    const fullKey = this._key(key, namespace);
    let timer;
    let handlerRef;
    return Promise.race([
      new Promise((resolve) => {
        if (!this._subscribers.has(fullKey)) this._subscribers.set(fullKey, new Set());
        handlerRef = (val) => {
          this._subscribers.get(fullKey)?.delete(handlerRef);
          clearTimeout(timer);
          resolve(val);
        };
        this._subscribers.get(fullKey).add(handlerRef);
      }),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          if (handlerRef) this._subscribers.get(fullKey)?.delete(handlerRef);
          resolve(this.get(key, namespace));
        }, timeoutSeconds * 1000);
        timer.unref?.();
      }),
    ]);
  }

  async ping() {
    return 'PONG';
  }

  async disconnect() {
    for (const timer of this._timeouts.values()) clearTimeout(timer);
    this._timeouts.clear();
    this._cache.clear();
  }

  _scheduleExpire(fullKey, seconds) {
    if (this._timeouts.has(fullKey)) clearTimeout(this._timeouts.get(fullKey));
    const t = setTimeout(() => {
      this._cache.delete(fullKey);
      this._timeouts.delete(fullKey);
      this._notify(fullKey, null);
    }, seconds * 1000);
    t.unref?.();
    this._timeouts.set(fullKey, t);
  }

  _notify(fullKey, val) {
    const subs = this._subscribers.get(fullKey);
    if (!subs) return;
    for (const fn of Array.from(subs)) fn(val);
  }
}

export class RedisCache {
  constructor(clientOptions, logger = console) {
    this._logger = logger;
    this._clientOptions = clientOptions;
    this._client = createClient(clientOptions);
    this._client.on('error', (err) => {
      if (typeof this._logger?.logTo === 'function') this._logger.logTo('system', 'error', `Redis client error: ${err?.message || err}`, { error: err });
      else this._logger.error?.('Redis client error', err);
    });
    this._ready = this._client.connect().catch((err) => {
      if (typeof this._logger?.logTo === 'function') this._logger.logTo('system', 'error', `Redis initial connect failed: ${err?.message || err}`, { error: err });
      else this._logger.error?.('Redis initial connect failed', err);
    });
  }

  _key(key, namespace) {
    return `${namespace || CacheNamespace.Default}:${key}`;
  }

  async exists(key, namespace) {
    await this._ready;
    return (await this._client.exists(this._key(key, namespace))) > 0;
  }

  async existsAnyInNamespace(namespace) {
    await this._ready;
    const keys = await this._client.keys(`${namespace || CacheNamespace.Default}:*`);
    return keys.length > 0;
  }

  async get(key, namespace, parse = (val) => val) {
    await this._ready;
    const raw = await this._client.get(this._key(key, namespace));
    if (raw === null) return null;
    return parse ? parse(raw) : raw;
  }

  async set(key, value, namespace, expireInSeconds) {
    await this._ready;
    const valStr = typeof value === 'string' ? value : JSON.stringify(value);
    const opts = expireInSeconds ? { EX: expireInSeconds } : undefined;
    await this._client.set(this._key(key, namespace), valStr, opts);
    return true;
  }

  async setIfNotExist(key, value, namespace, expireInSeconds) {
    await this._ready;
    const valStr = typeof value === 'string' ? value : JSON.stringify(value);
    const opts = { NX: true, ...(expireInSeconds ? { EX: expireInSeconds } : {}) };
    const res = await this._client.set(this._key(key, namespace), valStr, opts);
    return res === 'OK';
  }

  async remove(key, namespace) {
    await this._ready;
    return this._client.del(this._key(key, namespace));
  }

  async updateExpiration(key, expireInSeconds, namespace) {
    await this._ready;
    return this._client.expire(this._key(key, namespace), expireInSeconds);
  }

  async onChange(key, timeoutSeconds, namespace) {
    await this._ready;
    const fullKey = this._key(key, namespace);
    const sub = createClient(this._clientOptions);
    await sub.connect();
    let timer;
    try {
      return await Promise.race([
        new Promise((resolve) => {
          sub.subscribe(`__keyspace@0__:${fullKey}`, async (msg) => {
            if (msg === 'set') {
              const val = await this._client.get(fullKey);
              resolve(val);
            } else if (msg === 'del' || msg === 'expired') {
              resolve(null);
            }
          });
        }),
        new Promise((resolve) => {
          timer = setTimeout(() => {
            this.get(key, namespace).then(resolve, () => resolve(null));
          }, timeoutSeconds * 1000);
          timer.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
      await sub.quit().catch(() => {});
    }
  }

  async ping() {
    await this._ready;
    return this._client.ping();
  }

  async disconnect() {
    await this._client.quit().catch(() => {});
  }
}
