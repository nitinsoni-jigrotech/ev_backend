const fs = require('fs');
const lines = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8').split('\n');
lines.forEach((l, i) => {
  if (l.includes('divya.shau@jigrotech.com')) {
    console.log('Found divya at line', i+1);
  }
});
