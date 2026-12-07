const fs = require('fs');

const content = fs.readFileSync('packages/core/src/modules/Transactions/src/module/module.ts', 'utf8');
const lines = content.split('\n');

let depth = 0;
for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let stripped = line.replace(/\/\/.*$/, ''); // basic comment stripping
    
    // Very basic parsing for { and }
    const opens = (stripped.match(/\{/g) || []).length;
    const closes = (stripped.match(/\}/g) || []).length;
    
    depth += (opens - closes);
    
    if (i >= 1740 && i <= 1765) {
        console.log(`Line ${i + 1} | Depth: ${depth} | ${line.trim()}`);
    }
}
