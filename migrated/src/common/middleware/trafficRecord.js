import { createTrafficRecorder, isTrafficRecordEnabled } from '../utils/trafficRecorder.js';

export function createTrafficRecordMiddleware(options = {}) {
  let recorder = options.recorder || null;

  return function trafficRecordMiddleware(req, res, next) {
    const enabled = options.forceEnabled ?? isTrafficRecordEnabled(process.env);
    if (!enabled) return next();

    if (!recorder) {
      recorder = createTrafficRecorder({
        prefix: options.prefix || 'new',
        filePath: options.filePath,
      });
    }

    const startNs = process.hrtime.bigint();
    let capturedBody;

    const origJson = res.json.bind(res);
    const origSend = res.send.bind(res);

    res.json = (body) => {
      capturedBody = body;
      return origJson(body);
    };

    res.send = (body) => {
      if (capturedBody === undefined) capturedBody = body;
      return origSend(body);
    };

    res.on('finish', () => {
      try {
        const latencyMs = Number(process.hrtime.bigint() - startNs) / 1e6;
        const responseHeaders = {
          'content-type': res.getHeader('content-type') || '',
          'cache-control': res.getHeader('cache-control') || '',
          location: res.getHeader('location') || '',
        };
        recorder.record({
          server: options.server || 'new',
          method: req.method,
          url: req.originalUrl || req.url,
          headers: req.headers,
          body: req.body,
          status: res.statusCode,
          responseHeaders,
          responseBody: capturedBody,
          latencyMs,
        });
      } catch {
        // Never allow recording I/O to break request handling
      }
    });

    return next();
  };
}
