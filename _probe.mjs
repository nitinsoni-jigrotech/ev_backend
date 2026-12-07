import { writeFileSync } from 'fs';

const BASE = 'http://localhost:8080';
const targets = [
  ['GET', '/health'],
  ['GET', '/docs/json'],
  ['GET', '/data/ev/stations'],
  ['GET', '/data/admin/dashboard/stats'],
  ['GET', '/data/admin/dashboard/recent-activity'],
];
const out = [];
for (const [method, path] of targets) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}${path}`, { method, signal: AbortSignal.timeout(6000) });
    const text = await res.text();
    out.push({ method, path, status: res.status, ms: Date.now() - t0, sample: text.slice(0, 200) });
  } catch (e) {
    out.push({ method, path, status: 0, ms: Date.now() - t0, error: String(e.message || e) });
  }
}
writeFileSync('_probe.json', JSON.stringify(out, null, 2));
console.log('done');
