const fs = require('fs');
let content = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');
content = content.replace(/<<<<<<< HEAD\r?\n=======\r?\n(?:\r?\n)*>>>>>>> [^\r\n]+\r?\n/g, '\n');
fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', content);
