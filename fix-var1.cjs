const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

code = code.replace(
    /formData\.append\('var1', var1\);/,
    `formData.append('var1', var1 || '');`
);

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
console.log("Fixes Applied!");
