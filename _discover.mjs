import { writeFileSync } from 'fs';

const BASE = 'http://localhost:8080';

async function hit(method, path) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, { method, signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    return { status: res.status, ms: Date.now() - t0, len: text.length };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, error: String(e.message || e) };
  }
}

const probe = {
  health: await hit('GET', '/health'),
  docsJson: await hit('GET', '/docs/json'),
};

// Pull the full route list from the Swagger spec.
let endpoints = [];
let tags = {};
try {
  const res = await fetch(`${BASE}/docs/json`, { signal: AbortSignal.timeout(15000) });
  const spec = await res.json();
  const paths = spec.paths || {};
  for (const p of Object.keys(paths)) {
    for (const m of Object.keys(paths[p])) {
      const op = paths[p][m] || {};
      const tg = (op.tags && op.tags[0]) || 'untagged';
      endpoints.push({ method: m.toUpperCase(), path: p, tag: tg, summary: op.summary || '' });
      tags[tg] = (tags[tg] || 0) + 1;
    }
  }
  writeFileSync('_swagger.json', JSON.stringify(spec, null, 2));
} catch (e) {
  endpoints = [{ error: String(e.message || e) }];
}

endpoints.sort((a, b) => (a.path || '').localeCompare(b.path || '') || (a.method || '').localeCompare(b.method || ''));
writeFileSync('_endpoints.json', JSON.stringify({ probe, total: endpoints.length, tags, endpoints }, null, 2));
console.log('DISCOVER_DONE total=' + endpoints.length + ' health=' + probe.health.status);
