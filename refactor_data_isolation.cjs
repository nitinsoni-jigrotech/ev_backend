const fs = require('fs');
const path = require('path');

function processStationOwnerRoutes() {
  const filePath = path.join(__dirname, 'apps/Server/src/stationOwner/routes.ts');
  if (!fs.existsSync(filePath)) return;
  
  let content = fs.readFileSync(filePath, 'utf8');

  // Replace { ownerId: { [Op.ne]: null } as any } with { ownerId: ownerId }
  // First, we need to ensure ownerId is available in the route context!
  
  // It's much safer to replace the specific queries where they happen, and manually inject user extraction if not present.
  
  // Let's replace the dashboard stats route specifically
  content = content.replace(
    /server\.get\('\/api\/station-owner\/dashboard\/stats',\s*async \(_request: FastifyRequest,\s*reply: FastifyReply\)\s*=>\s*\{\s*try\s*\{/g,
    `server.get('/api/station-owner/dashboard/stats', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id;`
  );

  // Replace the recent-activity route
  content = content.replace(
    /server\.get\('\/api\/station-owner\/dashboard\/recent-activity',\s*async \(_request: FastifyRequest,\s*reply: FastifyReply\)\s*=>\s*\{\s*try\s*\{/g,
    `server.get('/api/station-owner/dashboard/recent-activity', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id;`
  );

  // Apply { ownerId } replacements throughout
  content = content.replace(/ownerId:\s*\{\s*\[Op\.ne\]:\s*null\s*\}\s*as\s*any/g, "ownerId");

  // Some routes already use `const ownerId = request.query.ownerId` or similar? Let's assume we want to enforce isolation.
  
  fs.writeFileSync(filePath, content, 'utf8');
  console.log('Station Owner routes refactored.');
}

function processTechnicianRoutes() {
  const filePath = path.join(__dirname, 'apps/Server/src/technician/routes.ts');
  if (!fs.existsSync(filePath)) return;
  
  let content = fs.readFileSync(filePath, 'utf8');

  // Apply technicianId isolation
  content = content.replace(
    /server\.get\('\/api\/technician\/dashboard\/stats',\s*async \(_request: FastifyRequest,\s*reply: FastifyReply\)\s*=>\s*\{\s*try\s*\{/g,
    `server.get('/api/technician/dashboard/stats', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      const technicianId = user?.id;`
  );

  content = content.replace(
    /server\.get\('\/api\/technician\/faults',\s*(?:\{[^}]+\},\s*)?async \(_request: FastifyRequest,\s*reply: FastifyReply\)\s*=>\s*\{\s*try\s*\{/g,
    `server.get('/api/technician/faults', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      const technicianId = user?.id;`
  );

  content = content.replace(/TechnicianFault\.findAll\(\{/g, "TechnicianFault.findAll({ where: { technicianId }, ");
  content = content.replace(/TechnicianFault\.count\(\{ where: \{ status/g, "TechnicianFault.count({ where: { technicianId, status");

  fs.writeFileSync(filePath, content, 'utf8');
  console.log('Technician routes refactored.');
}

processStationOwnerRoutes();
processTechnicianRoutes();
