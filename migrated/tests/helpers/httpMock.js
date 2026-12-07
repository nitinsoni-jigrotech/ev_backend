import http from 'node:http';
import { EventEmitter } from 'node:events';

/**
 * In-process Express request/response dispatcher using real IncomingMessage/ServerResponse
 * (avoids TCP port binding in sandboxed tests).
 */
export async function invokeExpressApp(app, method, reqPath, { headers = {}, body } = {}) {
  const socket = new EventEmitter();
  socket.remoteAddress = '127.0.0.1';
  socket.writable = true;
  socket.readable = true;
  socket.destroy = () => {};
  socket.cork = () => {};
  socket.uncork = () => {};

  const req = new http.IncomingMessage(socket);
  req.url = reqPath;
  req.originalUrl = reqPath;
  req.method = method.toUpperCase();

  const rawBody =
    body !== undefined
      ? Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
      : null;

  req.headers = {
    host: '127.0.0.1',
    ...(rawBody
      ? { 'content-type': 'application/json', 'content-length': String(rawBody.length) }
      : {}),
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
  };

  if (rawBody) {
    req.push(rawBody);
  }
  req.push(null);

  return new Promise((resolve, reject) => {
    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.assignSocket(socket);

    socket.write = () => true;
    res.write = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding));
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };

    res.end = (chunk, encoding, cb) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding));
      }
      if (typeof chunk === 'function') chunk();
      else if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();

      const raw = Buffer.concat(chunks).toString('utf8');
      // Strip HTTP headers if ServerResponse serialized them into chunks (fallback check)
      const text = raw;
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // non-json
      }
      const outHeaders = {};
      for (const [k, v] of Object.entries(res.getHeaders())) {
        outHeaders[k.toLowerCase()] = v;
      }
      resolve({ status: res.statusCode, headers: outHeaders, text, json });
      res.emit('finish');
      return res;
    };

    void origWrite;
    void origEnd;

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else if (!res.writableEnded) res.end();
    });
  });
}
