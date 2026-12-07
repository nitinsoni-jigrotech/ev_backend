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
`;

files.forEach(file => {
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  // Strip out any duplicate in-body injected helpers that might be causing TS2451 errors
  content = content.replace(/const addConstraintSafely = async[\s\S]*?catch\s*\(e: any\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const addColumnSafely = async[\s\S]*?catch\s*\(e: any\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const renameColumnSafely = async[\s\S]*?catch\s*\(e: any\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const removeColumnSafely = async[\s\S]*?catch\s*\(e: any\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const addConstraintSafely = async[\s\S]*?catch\s*\(e\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const addColumnSafely = async[\s\S]*?catch\s*\(e\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const renameColumnSafely = async[\s\S]*?catch\s*\(e\)\s*\{\s*\}\s*\};/g, '');
  content = content.replace(/const removeColumnSafely = async[\s\S]*?catch\s*\(e\)\s*\{\s*\}\s*\};/g, '');

  if (content.includes('const _safeAdd = async')) {
      // It's already injected by the previous v5 script. Just fix constraint things if it's schema-fix
      if (file === '20250821103100-schema-fix.ts') {
          // If we want to fix schema-fix.ts which wasn't injected by v5, we just do it below.
      } else {
          return;
      }
  }
  
  if (content.includes('queryInterface.addColumn') || content.includes('queryInterface.removeColumn') || content.includes('queryInterface.createTable') || content.includes('queryInterface.renameColumn') || content.includes('queryInterface.addConstraint') || content.includes('queryInterface.removeConstraint')) {
    
    // For schema-fix.ts, it might have been skipped previously. We inject if missing
    if (!content.includes('const _safeAdd = async')) {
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
    
    content = content.replace(/queryInterface\.addColumn\(/g, '_safeAdd(queryInterface, ');
    content = content.replace(/queryInterface\.removeColumn\(/g, '_safeRemove(queryInterface, ');
    content = content.replace(/queryInterface\.createTable\(/g, '_safeCreate(queryInterface, ');
    content = content.replace(/queryInterface\.renameColumn\(/g, '_safeRename(queryInterface, ');
    content = content.replace(/queryInterface\.addConstraint\(/g, '_safeAddConstraint(queryInterface, ');
    content = content.replace(/queryInterface\.removeConstraint\(/g, '_safeRemoveConstraint(queryInterface, ');
    
    // Fix any double injections caused by the old broken modifier script
    content = content.replace(/addColumnSafely\(/g, '_safeAdd(queryInterface, ');
    content = content.replace(/renameColumnSafely\(/g, '_safeRename(queryInterface, ');
    content = content.replace(/addConstraintSafely\(/g, '_safeAddConstraint(queryInterface, ');
    content = content.replace(/removeColumnSafely\(/g, '_safeRemove(queryInterface, ');
    
    fs.writeFileSync(filePath, content);
    console.log('Refactored completely:', file);
  }
});
