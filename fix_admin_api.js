const fs = require('fs');
let c = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

c = c.replace(/const evUserIds =/g, 'let evUserIds =');
c = c.replace(/let evUserIds =/g, (match, offset) => {
  if (offset > 40000) return 'evUserIds =';
  return match;
});

