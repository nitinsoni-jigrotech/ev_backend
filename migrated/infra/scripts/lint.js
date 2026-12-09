import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && /\.(m?js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const files = [
  ...collectJsFiles(path.join(rootDir, 'src')),
  ...collectJsFiles(path.join(rootDir, 'infra', 'scripts')),
  ...collectJsFiles(path.join(rootDir, 'tests')),
];

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(`[lint] Syntax OK across ${files.length} JS files.`);
