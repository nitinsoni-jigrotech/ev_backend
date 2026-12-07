const fs = require('fs');
const path = require('path');

const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

const injection = `
// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };
`;

files.forEach(file => {
  if (file === '20250821103100-schema-fix.ts') return;
  
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  if (content.includes('const _safeAdd = async')) return;
  
  if (content.includes('queryInterface.addColumn') || content.includes('queryInterface.removeColumn') || content.includes('queryInterface.createTable') || content.includes('queryInterface.renameColumn')) {
    
    // Inject at the very bottom of imports but before export default or module.exports
    let lines = content.split('\n');
    let injectIdx = 0;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes('import ') || lines[i].includes('require(')) {
            injectIdx = i + 1;
        }
    }
    lines.splice(injectIdx, 0, injection);
    content = lines.join('\n');
    
    content = content.replace(/queryInterface\.addColumn\(/g, '_safeAdd(queryInterface, ');
    content = content.replace(/queryInterface\.removeColumn\(/g, '_safeRemove(queryInterface, ');
    content = content.replace(/queryInterface\.createTable\(/g, '_safeCreate(queryInterface, ');
    content = content.replace(/queryInterface\.renameColumn\(/g, '_safeRename(queryInterface, ');
    
    fs.writeFileSync(filePath, content);
    console.log('Refactored', file);
  }
});
