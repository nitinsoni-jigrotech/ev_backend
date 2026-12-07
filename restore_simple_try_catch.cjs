const fs = require('fs');
const path = require('path');
const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

files.forEach(f => {
  let content = fs.readFileSync(path.join(dir, f), 'utf8');
  if (content.includes('const _safeAdd = async')) {
    // Skip the one that actually uses transactions
    if (f === '20260330100000-add-charging-station-pk-id.ts') return;
    
    // Replace with simple try-catch, properly typed
    content = content.replace(/const _safeAdd = async.*/g, "const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };");
    content = content.replace(/const _safeRemove = async.*/g, "const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };");
    content = content.replace(/const _safeCreate = async.*/g, "const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };");
    content = content.replace(/const _safeRename = async.*/g, "const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };");
    
    fs.writeFileSync(path.join(dir, f), content);
    console.log('Restored simple try-catch for ' + f);
  }
});
