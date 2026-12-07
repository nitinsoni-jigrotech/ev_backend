// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/** The fields of a station card (EvAppDataApi.toStationCard) this listing reads. */
export interface StationCardInput {
  id: string;
  name?: string | null;
  fullAddress?: string | null;
  city?: string | null;
  state?: string | null;
  lat?: number | null;
  lng?: number | null;
  getDirectionUrl?: string | null;
  image?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  pricePerUnit?: number | null;
  priceLabel?: string | null;
  maxPower?: number | null;
  powerLabel?: string | null;
  isFastCharging?: boolean;
  availabilityLabel?: string | null;
  distanceKm?: number | null;
  connectorTypes?: string[];
  isFavorite?: boolean;
}

export type StationFilter = 'FAST' | 'PRICE' | 'DISTANCE';

export interface StationsPageOptions {
  q?: string;
  filter?: StationFilter;
  hasLocation: boolean;
  page: number;
  limit: number;
}

export interface V1Station {
  id: string;
  name: string | null;
  fullAddress: string | null;
  lat: number | null;
  lng: number | null;
  getDirectionUrl: string | null;
  image: string | null;
  rating: number;
  reviewCount: number;
  priceLabel: string | null;
  powerLabel: string | null;
  isFastCharging: boolean;
  availabilityLabel: string | null;
  distanceKm: string | null;
  isFavorite: boolean;
  connectorTypes: string[];
}

export function toV1Station(c: StationCardInput): V1Station {
  return {
    id: c.id,
    name: c.name ?? null,
    fullAddress: c.fullAddress ?? null,
    lat: c.lat ?? null,
    lng: c.lng ?? null,
    getDirectionUrl: c.getDirectionUrl ?? null,
    image: c.image ?? null,
    rating: c.rating ?? 0,
    reviewCount: c.reviewCount ?? 0,
    priceLabel: c.priceLabel ?? null,
    powerLabel: c.powerLabel ?? null,
    isFastCharging: !!c.isFastCharging,
    availabilityLabel: c.availabilityLabel ?? null,
    // Display string ("2.1 km"), one decimal; null when the caller's position is unknown.
    distanceKm: c.distanceKm != null ? `${c.distanceKm.toFixed(1)} km` : null,
    isFavorite: !!c.isFavorite,
    connectorTypes: c.connectorTypes ?? [],
  };
}

const byDistance = (a: StationCardInput, b: StationCardInput) =>
  (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);

/**
 * Search, order and paginate. Order rules:
 *  - FAST      only fast-charging stations, highest power first (nearest breaks ties)
 *  - PRICE     cheapest per-unit price first
 *  - DISTANCE  nearest first (stations with no distance last)
 *  - none      nearest first when the caller's position is known, otherwise the input order
 * Pure and side-effect free: the input array is not mutated.
 */
export function selectStationsPage(cards: StationCardInput[], opts: StationsPageOptions) {
  const term = (opts.q ?? '').trim().toLowerCase();
  let list = cards;

  if (term) {
    list = list.filter((c) =>
      [c.name, c.fullAddress, c.city, c.state].some((field) =>
        (field ?? '').toLowerCase().includes(term),
      ),
    );
  }
  const rawFilter = opts.filter ? String(opts.filter).trim().toUpperCase() : undefined;
  const filter = rawFilter === 'FAST' || rawFilter === 'PRICE' || rawFilter === 'DISTANCE' ? rawFilter : undefined;

  if (filter === 'FAST') list = list.filter((c) => c.isFastCharging);

  list = [...list];
  if (filter === 'FAST') {
    list.sort((a, b) => (b.maxPower ?? 0) - (a.maxPower ?? 0) || byDistance(a, b));
  } else if (filter === 'PRICE') {
    list.sort((a, b) => (a.pricePerUnit ?? 0) - (b.pricePerUnit ?? 0) || byDistance(a, b));
  } else if (filter === 'DISTANCE' || (!filter && opts.hasLocation)) {
    list.sort(byDistance);
  }

  const totalItems = list.length;
  const start = (opts.page - 1) * opts.limit;
  return {
    stations: list.slice(start, start + opts.limit).map(toV1Station),
    pagination: {
      totalItems,
      totalPages: Math.ceil(totalItems / opts.limit),
      currentPage: opts.page,
      pageSize: opts.limit,
    },
  };
}
