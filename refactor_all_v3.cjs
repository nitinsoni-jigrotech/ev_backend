const fs = require('fs');
const path = require('path');

const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

const injection = `
    const _safeAdd = async (t: string, c: string, o: any) => { try { await queryInterface.addColumn(t, c, o); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRemove = async (t: string, c: string) => { try { await queryInterface.removeColumn(t, c); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
    const _safeCreate = async (t: string, o: any) => { try { await queryInterface.createTable(t, o); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRename = async (t: string, o: string, n: string) => { try { await queryInterface.renameColumn(t, o, n); } catch(e: any) { console.log(e.message); } };
`;

files.forEach(file => {
  if (file === '20250821103100-schema-fix.ts') return;
  
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  // Check if we already injected
  if (content.includes('const _safeAdd = async')) return;
  
  if (content.includes('queryInterface.addColumn') || content.includes('queryInterface.removeColumn') || content.includes('queryInterface.createTable') || content.includes('queryInterface.renameColumn')) {
    
    // Inject into up
    content = content.replace(/(up:\s*(?:async\s*)?\([\s\S]*?=>\s*\{)/, `$1${injection}`);
    
    // Inject into down
    content = content.replace(/(down:\s*(?:async\s*)?\([\s\S]*?=>\s*\{)/, `$1${injection}`);
    
    content = content.replace(/queryInterface\.addColumn/g, '_safeAdd');
    content = content.replace(/queryInterface\.removeColumn/g, '_safeRemove');
    content = content.replace(/queryInterface\.createTable/g, '_safeCreate');
    content = content.replace(/queryInterface\.renameColumn/g, '_safeRename');
    
    fs.writeFileSync(filePath, content);
    console.log('Refactored', file);
  }
});
