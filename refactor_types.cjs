const fs = require('fs');
const path = require('path');

const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

const oldInjection = `
    const _safeAdd = async (t, c, o) => { try { await queryInterface.addColumn(t, c, o); } catch(e) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRemove = async (t, c) => { try { await queryInterface.removeColumn(t, c); } catch(e) { if(!e.message.includes('does not exist')) throw e; } };
    const _safeCreate = async (t, o) => { try { await queryInterface.createTable(t, o); } catch(e) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRename = async (t, o, n) => { try { await queryInterface.renameColumn(t, o, n); } catch(e) { console.log(e.message); } };
      `;

const newInjection = `
    const _safeAdd = async (t: string, c: string, o: any) => { try { await queryInterface.addColumn(t, c, o); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRemove = async (t: string, c: string) => { try { await queryInterface.removeColumn(t, c); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
    const _safeCreate = async (t: string, o: any) => { try { await queryInterface.createTable(t, o); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
    const _safeRename = async (t: string, o: string, n: string) => { try { await queryInterface.renameColumn(t, o, n); } catch(e: any) { console.log(e.message); } };
      `;

files.forEach(file => {
  const filePath = path.join(dir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  if (content.includes('const _safeAdd = async (t, c, o) =>')) {
    content = content.replace(oldInjection, newInjection);
    content = content.replace(oldInjection, newInjection); // Do it twice for up and down
    fs.writeFileSync(filePath, content);
    console.log('Fixed types in', file);
  }
});
