const fs = require('fs');
const files = [
  'apps/Server/src/stationOwner/routes.ts',
  'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts',
  'packages/core/src/modules/Jakhar/src/module/DataApi.ts',
  'packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts'
];
files.forEach(f => {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  let inConflict = false;
  let conflictBlock = [];
  lines.forEach((l, i) => {
    if(l.startsWith('<<<<<<< HEAD')) {
      inConflict = true;
      conflictBlock.push(\n--- CONFLICT IN  LINE  ---);
    }
    if(inConflict) conflictBlock.push(l);
    if(l.startsWith('>>>>>>>')) {
      inConflict = false;
    }
  });
  if(conflictBlock.length > 0) {
    console.log(conflictBlock.join('\n'));
  }
});
