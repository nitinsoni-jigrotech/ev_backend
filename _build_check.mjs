import { execSync } from 'child_process';
import { writeFileSync } from 'fs';

const result = { ok: false, output: '' };
try {
  const out = execSync(
    'pnpm --filter @citrineos/base --filter @citrineos/core --filter @citrineos/server run build',
    { cwd: process.cwd(), encoding: 'utf8', stdio: 'pipe', timeout: 590000, maxBuffer: 50 * 1024 * 1024 },
  );
  result.ok = true;
  result.output = out;
} catch (e) {
  result.ok = false;
  result.output =
    'STDOUT:\n' + (e.stdout || '') + '\n\nSTDERR:\n' + (e.stderr || '') + '\n\nMESSAGE:\n' + (e.message || String(e));
}
writeFileSync('_build_check.json', JSON.stringify(result, null, 2));
console.log('BUILD_CHECK_DONE ok=' + result.ok);
