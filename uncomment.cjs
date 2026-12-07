const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

code = code.replace(/\/\*\s*(try \{[\s\S]*?catch \(payuError\) \{[\s\S]*?\}\s*)\*\//, '$1');

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
console.log("Done");
