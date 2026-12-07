const fs = require('fs');
const path = require('path');

const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

files.forEach(file => {
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  // Replace untyped wrappers with typed ones globally
  content = content.replace(/const _safeAdd = async \(t, c, o\) => \{/g, 'const _safeAdd = async (t: string, c: string, o: any) => {');
  content = content.replace(/const _safeRemove = async \(t, c\) => \{/g, 'const _safeRemove = async (t: string, c: string) => {');
  content = content.replace(/const _safeCreate = async \(t, o\) => \{/g, 'const _safeCreate = async (t: string, o: any) => {');
  content = content.replace(/const _safeRename = async \(t, o, n\) => \{/g, 'const _safeRename = async (t: string, o: string, n: string) => {');

  content = content.replace(/catch\(e\)/g, 'catch(e: any)');
  content = content.replace(/catch\(e: any: any\)/g, 'catch(e: any)'); // Fix double any if accidentally applied

  fs.writeFileSync(filePath, content);
  console.log('Fixed types with global regex in', file);
});
