const fs = require('fs');

const endpoints = [
  { method: 'GET', path: '/data/ev/stations/search', label: 'Home Screen Search Bar' },
  { method: 'GET', path: '/data/ev/stations/filter', label: 'Home Screen Filter Chips' }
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
              { name: 'lat', in: 'query', required: false, type: 'number' },
              { name: 'lng', in: 'query', required: false, type: 'number' },
              { name: 'q', in: 'query', required: false, type: 'string' },
              { name: 'fastCharging', in: 'query', required: false, type: 'boolean' },
              { name: 'sortBy', in: 'query', required: false, type: 'string' }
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
