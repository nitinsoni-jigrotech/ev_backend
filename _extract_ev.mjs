import { readFileSync, writeFileSync } from 'fs';

const spec = JSON.parse(readFileSync('_swagger.json', 'utf8'));
const paths = spec.paths || {};

function deref(schema) {
  if (!schema) return schema;
  if (schema.$ref) {
    const ref = schema.$ref.replace('#/', '').split('/');
    let cur = spec;
    for (const k of ref) cur = cur?.[k];
    return cur;
  }
  return schema;
}

const want = (p) => /^\/data\/(ev|auth)/.test(p);
const out = [];
for (const p of Object.keys(paths)) {
  if (!want(p)) continue;
  for (const m of Object.keys(paths[p])) {
    const op = paths[p][m] || {};
    const entry = { method: m.toUpperCase(), path: p, tag: (op.tags || [])[0] || '', summary: op.summary || '' };
    // params
    const params = (op.parameters || []).map((pp) => ({ name: pp.name, in: pp.in, required: !!pp.required }));
    if (params.length) entry.params = params;
    // body
    const rb = op.requestBody?.content?.['application/json']?.schema;
    if (rb) {
      const s = deref(rb);
      entry.bodyProps = s?.properties ? Object.keys(s.properties) : undefined;
      entry.required = s?.required;
    }
    out.push(entry);
  }
}
out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
writeFileSync('_ev_api.json', JSON.stringify({ total: out.length, endpoints: out }, null, 2));
console.log('EV_EXTRACT_DONE total=' + out.length);
