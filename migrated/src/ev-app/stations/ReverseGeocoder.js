import { emitDomainLog } from '../../common/utils/logger.js';

const NAMESPACE = 'EvAppData';
const TTL_SECONDS = 24 * 60 * 60;

export function parseGoogleLocation(body) {
  const results = body?.results;
  if (!Array.isArray(results) || results.length === 0) return null;

  const formattedAddress = results[0]?.formatted_address;

  let city;
  let state;
  for (const result of results) {
    for (const c of result.address_components ?? []) {
      if (!state && c.types.includes('administrative_area_level_1')) state = c.long_name;
      if (!city && (c.types.includes('locality') || c.types.includes('postal_town'))) {
        city = c.long_name;
      }
    }
    if (city && state) break;
  }

  if (!city) {
    for (const result of results) {
      const c = (result.address_components ?? []).find((x) =>
        x.types.includes('administrative_area_level_2'),
      );
      if (c) {
        city = c.long_name;
        break;
      }
    }
  }

  if (city) {
    city = city.replace(/\s*(Nagar\s*Nigam(\s*Area)?|Municipal\s*Corporation)\s*/gi, '').trim();
  }

  if (formattedAddress) {
    return { formattedAddress, city: city || '', state: state || '' };
  }

  return city && state ? { city, state } : null;
}

export class ReverseGeocoder {
  constructor(options) {
    this.options = options;
    this.inflight = new Map();
  }

  static cacheKey(lat, lng) {
    return `geo:v2:${lat.toFixed(3)}:${lng.toFixed(3)}`;
  }

  async reverse(lat, lng) {
    const key = ReverseGeocoder.cacheKey(lat, lng);
    const cache = this.options.cache?.();

    if (cache) {
      try {
        const hit = await cache.get(key, NAMESPACE);
        if (hit) {
          return typeof hit === 'string' ? JSON.parse(hit) : hit;
        }
      } catch {
        // cache failure must never break request
      }
    }

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const lookup = this.lookup(lat, lng).then(async (location) => {
      if (location && cache) {
        await cache.set(key, JSON.stringify(location), NAMESPACE, TTL_SECONDS).catch(() => undefined);
      }
      return location;
    });
    this.inflight.set(key, lookup);
    try {
      return await lookup;
    } finally {
      this.inflight.delete(key);
    }
  }

  async lookup(lat, lng) {
    const apiKey = this.options.apiKey?.();
    if (!apiKey || apiKey.trim() === '') return null;

    const fetchFn = this.options.fetchFn || fetch;
    const timeoutMs = this.options.timeoutMs ?? 2500;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const startedAt = Date.now();
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetchFn(url, { signal: controller.signal });
      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        emitDomainLog(this.options.logger, 'integrations', 'warn', `[Maps] Geocode failed http=${res.status} latency=${latencyMs}ms`);
        return null;
      }
      const body = await res.json();
      emitDomainLog(this.options.logger, 'integrations', 'info', `[Maps] Geocode status=${body?.status || 'OK'} latency=${latencyMs}ms`);
      return parseGoogleLocation(body);
    } catch (err) {
      emitDomainLog(this.options.logger, 'integrations', 'warn', `[Maps] Geocode error latency=${Date.now() - startedAt}ms reason=${err?.message || err}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
