// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

export interface GeoLocation {
  formattedAddress?: string;
  city: string;
  state: string;
}

/** The subset of the module cache this needs (get/set with namespace + TTL seconds). */
export interface GeoCache {
  get(key: string, namespace: string): Promise<unknown>;
  set(key: string, value: string, namespace: string, expireSeconds: number): Promise<unknown>;
}

const NAMESPACE = 'EvAppData';
const TTL_SECONDS = 24 * 60 * 60;

interface GoogleComponent {
  long_name: string;
  types: string[];
}

/** Pull formattedAddress, city + state out of a Google Geocoding response. Null when no usable address found. */
export function parseGoogleLocation(body: unknown): GeoLocation | null {
  const results = (
    body as { status?: string; results?: Array<{ address_components?: GoogleComponent[]; formatted_address?: string }> }
  )?.results;
  if (!Array.isArray(results) || results.length === 0) return null;

  const formattedAddress = results[0]?.formatted_address;

  let city: string | undefined;
  let state: string | undefined;
  for (const result of results) {
    for (const c of result.address_components ?? []) {
      if (!state && c.types.includes('administrative_area_level_1')) state = c.long_name;
      if (!city && (c.types.includes('locality') || c.types.includes('postal_town')))
        city = c.long_name;
    }
    if (city && state) break;
  }
  // Some rural points have no locality; the district is the next best "city".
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

  // Clean administrative suffixes like "Nagar Nigam", "Municipal Corporation", etc.
  if (city) {
    city = city.replace(/\s*(Nagar\s*Nigam(\s*Area)?|Municipal\s*Corporation)\s*/gi, '').trim();
  }

  if (formattedAddress) {
    return {
      formattedAddress,
      city: city || '',
      state: state || '',
    };
  }

  return city && state ? { city, state } : null;
}

/**
 * Server-side reverse geocoding so the mobile app never holds a Google key. Results are cached
 * per ~100 m cell for 24 h, concurrent lookups of one cell share a single Google call, and the
 * lookup is time-boxed: it resolves null instead of ever delaying or failing the caller.
 */
export class ReverseGeocoder {
  private readonly inflight = new Map<string, Promise<GeoLocation | null>>();

  constructor(
    private readonly options: {
      /** Read on every call so a key added to the environment later is picked up. */
      apiKey: () => string | undefined;
      cache: () => GeoCache | null | undefined;
      fetchFn?: typeof fetch;
      timeoutMs?: number;
    },
  ) {}

  static cacheKey(lat: number, lng: number): string {
    return `geo:v2:${lat.toFixed(3)}:${lng.toFixed(3)}`;
  }

  async reverse(lat: number, lng: number): Promise<GeoLocation | null> {
    const key = ReverseGeocoder.cacheKey(lat, lng);
    const cache = this.options.cache();

    if (cache) {
      try {
        const hit = await cache.get(key, NAMESPACE);
        if (hit)
          return typeof hit === 'string' ? (JSON.parse(hit) as GeoLocation) : (hit as GeoLocation);
      } catch {
        // a cache problem must never fail the request
      }
    }

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const lookup = this.lookup(lat, lng).then(async (location) => {
      if (location && cache) {
        await cache
          .set(key, JSON.stringify(location), NAMESPACE, TTL_SECONDS)
          .catch(() => undefined);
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

  private async lookup(lat: number, lng: number): Promise<GeoLocation | null> {
    const apiKey = this.options.apiKey()?.trim();
    if (!apiKey) return null;
    try {
      const url =
        'https://maps.googleapis.com/maps/api/geocode/json' +
        `?latlng=${encodeURIComponent(`${lat},${lng}`)}&key=${encodeURIComponent(apiKey)}`;
      const res = await (this.options.fetchFn ?? fetch)(url, {
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 1500),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { status?: string };
      return body.status === 'OK' ? parseGoogleLocation(body) : null;
    } catch {
      return null;
    }
  }
}
