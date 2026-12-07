const fs = require('fs');

const files = ['src/technician/routes.ts', 'src/stationOwner/routes.ts'];

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  content = content.replace(/schema: \{/g, 'schema: <any>{');
  fs.writeFileSync(f, content);
  console.log(`Fixed ${f}`);
});
