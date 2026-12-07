const fs = require('fs');
const files = [
  '20260122000000-add-authorization-unique-index.ts',
  '20260205150000-add-latest-ocpp-message-timestamp.ts',
  '20260210120000-add-request-message-id-to-ocpp-messages.ts',
  '20260413000000-fix-authorization-unique-index-add-tenant.ts',
  '20260623200000-create-ev-notifications.ts',
  '20260626000000-add-unique-index-to-users-mobile.ts'
];
const inject = `
const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
`;
files.forEach(f => {
  let c = fs.readFileSync('apps/Server/migrations/' + f, 'utf8');
  if(!c.includes('const _safeAddIndex = async')) {
    let lines = c.split('\n');
    let injectIdx = 0;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes('import ') || lines[i].includes('require(')) {
            injectIdx = i + 1;
        }
    }
    lines.splice(injectIdx, 0, inject);
    c = lines.join('\n');
    fs.writeFileSync('apps/Server/migrations/' + f, c);
  }
});
