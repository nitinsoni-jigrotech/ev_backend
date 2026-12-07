export function requestRewriteMiddleware(logger = console) {
  return (req, _res, next) => {
    const rawUrl = req.originalUrl || req.url || '/';
    const [pathOnly, queryPart] = rawUrl.split('?');

    logger.info?.(`[API HIT] ${req.method} ${rawUrl}`);

    if (
      pathOnly === '/user/bookings' ||
      pathOnly === '/api/v1/user/bookings' ||
      pathOnly === '/v1/user/bookings'
    ) {
      const qs = queryPart ? `?${queryPart}` : '';
      // Mirror Fastify's onRequest hook which sets request.raw.url without rewriting router path
      req.originalUrl = `/data/ev/bookings${qs}`;
    }

    return next();
  };
}
