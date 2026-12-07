const fs = require('fs');

const endpoints = [
  { method: 'GET', path: '/data/public/contact-info', tag: 'Public', summary: 'Get Website Contact Info' },
  { method: 'POST', path: '/data/public/queries', tag: 'Public', summary: 'Submit Website Query', body: true },
  { method: 'GET', path: '/data/admin/website/queries', tag: 'Website Admin', summary: 'Get Website Queries' },
  { method: 'PUT', path: '/data/admin/website/queries/{id}/resolve', tag: 'Website Admin', summary: 'Resolve Website Query' },
  { method: 'PUT', path: '/data/admin/website/contact-info', tag: 'Website Admin', summary: 'Update Website Contact Info', body: true },
];

try {
  let eps = JSON.parse(fs.readFileSync('_endpoints.json', 'utf8'));
  for (let ep of endpoints) {
    if (!eps.endpoints.find(e => e.path === ep.path && e.method === ep.method)) {
      eps.endpoints.push({
        method: ep.method,
        path: ep.path,
        tag: ep.tag,
        summary: ep.summary
      });
      eps.tags[ep.tag] = (eps.tags[ep.tag] || 0) + 1;
      eps.total++;
    }
  }
  eps.endpoints.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync('_endpoints.json', JSON.stringify(eps, null, 2));
  console.log('Updated _endpoints.json');
} catch (e) {
  console.error(e);
}

function updateSwagger(filename) {
  try {
    if (!fs.existsSync(filename)) return;
    let swg = JSON.parse(fs.readFileSync(filename, 'utf8'));
    for (let ep of endpoints) {
      const p = ep.path.replace('{id}', '{id}');
      if (!swg.paths[p]) swg.paths[p] = {};
      const methodStr = ep.method.toLowerCase();
      if (!swg.paths[p][methodStr]) {
        swg.paths[p][methodStr] = {
          tags: [ep.tag],
          summary: ep.summary,
          responses: {
            "200": {
              description: "Default Response"
            }
          }
        };
        if (p.includes('{id}')) {
          swg.paths[p][methodStr].parameters = [{
            name: 'id',
            in: 'path',
            required: true,
            type: 'string'
          }];
        }
        if (ep.body) {
          swg.paths[p][methodStr].parameters = swg.paths[p][methodStr].parameters || [];
          swg.paths[p][methodStr].parameters.push({
            name: 'body',
            in: 'body',
            required: true,
            schema: { type: 'object' }
          });
        }
      }
    }
    fs.writeFileSync(filename, JSON.stringify(swg, null, 2));
    console.log('Updated ' + filename);
  } catch (e) {
    console.error('Error updating ' + filename, e);
  }
}

updateSwagger('_swagger.json');
updateSwagger('swagger_output.json');
updateSwagger('test_swagger.json');
