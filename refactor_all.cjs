const fs = require('fs');
const path = require('path');

const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

files.forEach(file => {
  if (file === '20250821103100-schema-fix.ts') return; // already perfectly robust

  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  let modified = false;

  // We want to replace await queryInterface.addColumn(...) with a safe wrapper.
  // The easiest way is to inject a small helper at the top of the up function,
  // and replace the calls.
  if (content.includes('queryInterface.addColumn') || content.includes('queryInterface.removeColumn') || content.includes('queryInterface.createTable') || content.includes('queryInterface.renameColumn')) {
    
    // Check if we already injected
    if (!content.includes('const _safeAdd = async')) {
      const injection = `
    const _safeAdd = async (t, c, o) => { try { await queryInterface.addColumn(t, c, o); } catch(e) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRemove = async (t, c) => { try { await queryInterface.removeColumn(t, c); } catch(e) { if(!e.message.includes('does not exist')) throw e; } };
    const _safeCreate = async (t, o) => { try { await queryInterface.createTable(t, o); } catch(e) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRename = async (t, o, n) => { try { await queryInterface.renameColumn(t, o, n); } catch(e) { console.log(e.message); } };
      `;
      
      content = content.replace(/(up:\s*async\s*\(\s*queryInterface:\s*QueryInterface\s*\)\s*=>\s*\{)/, `$1${injection}`);
      content = content.replace(/(down:\s*async\s*\(\s*queryInterface:\s*QueryInterface\s*\)\s*=>\s*\{)/, `$1${injection}`);
      
      content = content.replace(/queryInterface\.addColumn/g, '_safeAdd');
      content = content.replace(/queryInterface\.removeColumn/g, '_safeRemove');
      content = content.replace(/queryInterface\.createTable/g, '_safeCreate');
      content = content.replace(/queryInterface\.renameColumn/g, '_safeRename');
      
      modified = true;
    }
  }

  if (modified) {
    fs.writeFileSync(filePath, content);
    console.log('Refactored', file);
  }
});
