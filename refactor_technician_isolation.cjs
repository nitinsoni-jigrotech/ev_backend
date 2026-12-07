const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'apps/Server/src/technician/routes.ts');
if (!fs.existsSync(filePath)) {
  console.log('File not found');
  process.exit(1);
}

let content = fs.readFileSync(filePath, 'utf8');

// Helper to inject user fetching code right after the try block in a route
function injectUserFetch(routePattern, contentStr) {
  const regex = new RegExp(`(server\\.(?:get|post|put|delete)\\('${routePattern}',\\s*(?:\\{[^}]+\\},\\s*)?async \\((?:_)?request: FastifyRequest,\\s*reply: FastifyReply\\)\\s*=>\\s*\\{\\s*try\\s*\\{)`, 'g');
  return contentStr.replace(regex, (match) => {
    // Convert `_request` to `request` if present in the match string
    let newMatch = match.replace(/_request: FastifyRequest/, 'request: FastifyRequest');
    return `${newMatch}\n      const user = await getTechnician(request);\n      const technicianId = user?.id;\n      if (!technicianId) return reply.code(401).send({ message: 'Unauthorized' });\n`;
  });
}

// 1. Inject the variables into the required endpoints
const routesToIsolate = [
  '/api/technician/settings/profile',
  '/api/technician/stations',
  '/api/technician/dashboard-stats',
  '/api/technician/faults',
  '/api/technician/inventory',
  '/api/technician/history',
  '/api/technician/notifications'
];

for (const route of routesToIsolate) {
  content = injectUserFetch(route, content);
}

// 2. Fix the specific unrestrained queries by injecting where: { technicianId }

// 2.1 Profile stats (Line 129 originally)
// openTickets: await TechnicianFault.count({ where: { status: ['Open', 'In Progress'] } })
content = content.replace(
  /openTickets:\s*await TechnicianFault\.count\(\{\s*where:\s*\{\s*status:\s*\['Open',\s*'In Progress'\]\s*\}\s*\}\)/g,
  "openTickets: await TechnicianFault.count({ where: { technicianId, status: ['Open', 'In Progress'] } })"
);

// 2.2 Stations fault count mapping (Line 290 originally)
// const faults = await TechnicianFault.findAll({ where: { locationId: loc.id } });
content = content.replace(
  /const faults = await TechnicianFault\.findAll\(\{\s*where:\s*\{\s*locationId:\s*loc\.id\s*\}\s*\}\);/g,
  "const faults = await TechnicianFault.findAll({ where: { technicianId, locationId: loc.id } });"
);

// 2.3 Dashboard stats (Line 367 originally)
// const faults = await TechnicianFault.findAll({ order: [['createdAt', 'DESC']], limit: 5 });
content = content.replace(
  /const faults = await TechnicianFault\.findAll\(\{\s*order:\s*\[\['createdAt',\s*'DESC'\]\],\s*limit:\s*5\s*\}\);/g,
  "const faults = await TechnicianFault.findAll({ where: { technicianId }, order: [['createdAt', 'DESC']], limit: 5 });"
);

// 2.4 /api/technician/faults (Line 465 originally)
// const faults = await TechnicianFault.findAll({ order: [['createdAt', 'DESC']] });
content = content.replace(
  /const faults = await TechnicianFault\.findAll\(\{\s*order:\s*\[\['createdAt',\s*'DESC'\]\]\s*\}\);/g,
  "const faults = await TechnicianFault.findAll({ where: { technicianId }, order: [['createdAt', 'DESC']] });"
);

// 2.5 /api/technician/inventory (Line 771 originally)
// const requests = await TechnicianInventoryRequest.findAll({ order: [['createdAt', 'DESC']] });
content = content.replace(
  /const requests = await TechnicianInventoryRequest\.findAll\(\{\s*order:\s*\[\['createdAt',\s*'DESC'\]\]\s*\}\);/g,
  "const requests = await TechnicianInventoryRequest.findAll({ where: { technicianId }, order: [['createdAt', 'DESC']] });"
);

// 2.6 /api/technician/history (Line 871 originally)
// const reports = await TechnicianServiceReport.findAll({ order: [['date', 'DESC']] });
content = content.replace(
  /const reports = await TechnicianServiceReport\.findAll\(\{\s*order:\s*\[\['date',\s*'DESC'\]\]\s*\}\);/g,
  "const reports = await TechnicianServiceReport.findAll({ where: { technicianId }, order: [['date', 'DESC']] });"
);

// 2.7 /api/technician/notifications (Line 964 originally)
// const alerts = await TechnicianNotification.findAll({ order: [['createdAt', 'DESC']] });
content = content.replace(
  /const alerts = await TechnicianNotification\.findAll\(\{\s*order:\s*\[\['createdAt',\s*'DESC'\]\]\s*\}\);/g,
  "const alerts = await TechnicianNotification.findAll({ where: { technicianId }, order: [['createdAt', 'DESC']] });"
);

fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully refactored Technician routes safely!');
