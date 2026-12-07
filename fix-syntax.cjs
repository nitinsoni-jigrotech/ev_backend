const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

code = code.replace(/'`EV-NOTIF-\$\{Date\.now\(\)\}`,/g, '`EV-NOTIF-${Date.now()}`,');
fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
