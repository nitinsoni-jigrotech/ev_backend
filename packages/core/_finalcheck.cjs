const { execSync } = require('child_process');
const fs = require('fs');
let out = '';
try {
  out = execSync('npx tsc -b tsconfig.json', { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  out = (out || '') + '\n__TSC_EXIT__=0\n';
} catch (e) {
  out = (e.stdout || '') + '\n' + (e.stderr || '') + '\n__TSC_EXIT__=' + (e.status == null ? 'null' : e.status) + '\n';
}
fs.writeFileSync(__dirname + '/_final_out.txt', out, 'utf8');
process.stdout.write('FINALDONE len=' + out.length + '\n');
