const { Client } = require('pg');

async function createRoleConfigTable() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected to database to create RoleConfigs table');

    const query = `
      CREATE TABLE IF NOT EXISTS "RoleConfigs" (
        "roleName" VARCHAR(255) PRIMARY KEY,
        "is2FAEnabled" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );
    `;

    console.log(`Running query: \n${query}`);
    await client.query(query);

    console.log('RoleConfigs table created successfully!');
  } catch (err) {
    console.error('Error creating table schemas:', err);
  } finally {
    await client.end();
  }
}

createRoleConfigTable();
