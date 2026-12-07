const fs = require('fs');

const endpoints = [
  { method: 'POST', path: '/data/ev/route/plan', label: 'Route Planner' }
];

try {
  const swaggerFiles = ['_swagger.json', 'test_swagger.json', 'swagger_output.json'];
  for (const swaggerPath of swaggerFiles) {
    if (fs.existsSync(swaggerPath)) {
      let content = fs.readFileSync(swaggerPath, 'utf8');
      if (content.charCodeAt(0) === 0xFEFF) content = content.slice(1);
      let swagger = JSON.parse(content);
      let added = false;
      for (const e of endpoints) {
        if (!swagger.paths[e.path]) swagger.paths[e.path] = {};
        if (!swagger.paths[e.path][e.method.toLowerCase()]) {
          swagger.paths[e.path][e.method.toLowerCase()] = {
            tags: ['EV Mobile App'],
            summary: e.label,
            parameters: [
              { name: 'body', in: 'body', required: true, schema: { type: 'object', properties: { origin: { type: 'string' }, destination: { type: 'string' }, originLat: { type: 'number' }, originLng: { type: 'number' }, destinationLat: { type: 'number' }, destinationLng: { type: 'number' } } } }
            ],
            responses: { '200': { description: 'Success' } }
          };
          added = true;
        }
      }
      if (added) {
        fs.writeFileSync(swaggerPath, JSON.stringify(swagger, null, 2));
        console.log('Updated', swaggerPath);
      }
    }
  }
} catch (e) { console.error(e); }
