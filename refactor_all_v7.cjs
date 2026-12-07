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
const _safeAddConstraint = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.addConstraint(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveConstraint = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeConstraint(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
`;

files.forEach(file => {
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  // Skip schema-fix because it has its own methods now and we already cleaned it
  if (file === '20250821103100-schema-fix.ts') return;

  // We check if it uses addIndex or removeIndex
  const needsRefactor = content.includes('queryInterface.addIndex') || content.includes('queryInterface.removeIndex');

  if (content.includes('const _safeAdd = async')) {
      // If it already has the injection, we need to update the injection block
      if (needsRefactor && !content.includes('const _safeAddIndex')) {
          // Replace old injection with new injection
          content = content.replace(/\/\/ Inject safe operations globally[\s\S]*?const _safeRemoveConstraint =.*?\n/g, injection);
      }
  } else if (needsRefactor || content.includes('queryInterface.addColumn') || content.includes('queryInterface.createTable') || content.includes('queryInterface.renameColumn') || content.includes('queryInterface.addConstraint')) {
        let lines = content.split('\n');
        let injectIdx = 0;
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes('import ') || lines[i].includes('require(')) {
                injectIdx = i + 1;
            }
        }
        lines.splice(injectIdx, 0, injection);
        content = lines.join('\n');
  }
  
  if (needsRefactor) {
    content = content.replace(/queryInterface\.addIndex\(/g, '_safeAddIndex(queryInterface, ');
    content = content.replace(/queryInterface\.removeIndex\(/g, '_safeRemoveIndex(queryInterface, ');
    fs.writeFileSync(filePath, content);
    console.log('Refactored Index methods:', file);
  }
});
