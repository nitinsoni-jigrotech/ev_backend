const fs = require('fs');
const path = require('path');
const dir = 'apps/Server/migrations';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.ts'));

files.forEach(f => {
  let content = fs.readFileSync(path.join(dir, f), 'utf8');
  if (content.includes('const _safeAdd = async')) {
    content = content.replace(/const _safeAdd = async.*/g, 'const _safeAdd = async (q, t, c, o, ...args) => { const sp = `sp_${Math.random().toString(36).substring(2, 10)}`; try { await q.sequelize.query(`SAVEPOINT ${sp}`); await q.addColumn(t, c, o, ...args); await q.sequelize.query(`RELEASE SAVEPOINT ${sp}`); } catch(e) { await q.sequelize.query(`ROLLBACK TO SAVEPOINT ${sp}`); if(!e.message.includes(\'already exists\')) throw e; } };');
    content = content.replace(/const _safeRemove = async.*/g, 'const _safeRemove = async (q, t, c, ...args) => { const sp = `sp_${Math.random().toString(36).substring(2, 10)}`; try { await q.sequelize.query(`SAVEPOINT ${sp}`); await q.removeColumn(t, c, ...args); await q.sequelize.query(`RELEASE SAVEPOINT ${sp}`); } catch(e) { await q.sequelize.query(`ROLLBACK TO SAVEPOINT ${sp}`); if(!e.message.includes(\'does not exist\')) throw e; } };');
    content = content.replace(/const _safeCreate = async.*/g, 'const _safeCreate = async (q, t, o, ...args) => { const sp = `sp_${Math.random().toString(36).substring(2, 10)}`; try { await q.sequelize.query(`SAVEPOINT ${sp}`); await q.createTable(t, o, ...args); await q.sequelize.query(`RELEASE SAVEPOINT ${sp}`); } catch(e) { await q.sequelize.query(`ROLLBACK TO SAVEPOINT ${sp}`); if(!e.message.includes(\'already exists\')) throw e; } };');
    content = content.replace(/const _safeRename = async.*/g, 'const _safeRename = async (q, t, o, n, ...args) => { const sp = `sp_${Math.random().toString(36).substring(2, 10)}`; try { await q.sequelize.query(`SAVEPOINT ${sp}`); await q.renameColumn(t, o, n, ...args); await q.sequelize.query(`RELEASE SAVEPOINT ${sp}`); } catch(e) { await q.sequelize.query(`ROLLBACK TO SAVEPOINT ${sp}`); console.log(e.message); } };');
    fs.writeFileSync(path.join(dir, f), content);
    console.log('Updated ' + f);
  }
});
