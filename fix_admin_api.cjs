const fs = require('fs');
const file = 'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts';
let lines = fs.readFileSync(file, 'utf8').split('\n');

// 1. Fix evUserIds redeclaration
let foundEvUserIds = false;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('const evUserIds =')) {
    if (!foundEvUserIds) {
      lines[i] = lines[i].replace('const evUserIds =', 'let evUserIds =');
      foundEvUserIds = true;
    } else {
      lines[i] = lines[i].replace('const evUserIds =', 'evUserIds =');
    }
  }
}

// 2. Fix rawUserData -> userData
for (let i = 1460; i < 1490; i++) {
  if (lines[i] && lines[i].includes('rawUserData')) {
    lines[i] = lines[i].replace(/rawUserData/g, 'userData');
  }
}

// 3. Fix updateAdminSupportTicketStatus missing method
let missingMethod = false;
for (let i = 2120; i < 2135; i++) {
  if (lines[i] && lines[i].includes('this.updateAdminSupportTicketStatus')) {
    lines[i] = lines[i].replace('this.updateAdminSupportTicketStatus', 'this.updateSupportTicketStatus');
    missingMethod = true;
  }
}

fs.writeFileSync(file, lines.join('\n'));
