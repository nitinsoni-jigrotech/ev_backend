const fs = require('fs');
let content = fs.readFileSync('apps/Server/src/stationOwner/routes.ts', 'utf8');

if (!content.includes("subject: String(subject || 'Support Request')")) {
  content = content.replace(
    'userId: ownerId,',
    \userId: String(ownerId),
        subject: String(subject || 'Support Request'),\
  );
  fs.writeFileSync('apps/Server/src/stationOwner/routes.ts', content, 'utf8');
  console.log('Restored subject in routes.ts');
} else {
  console.log('Subject is already in routes.ts');
}
