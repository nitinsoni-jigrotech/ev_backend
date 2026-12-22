export function toV1Station(c) {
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
    distanceKm: c.distanceKm != null ? `${c.distanceKm.toFixed(1)} km` : null,
    isFavorite: !!c.isFavorite,
    connectorTypes: c.connectorTypes ?? [],
  };
}

const byDistance = (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);

export function selectStationsPage(cards, opts) {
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
