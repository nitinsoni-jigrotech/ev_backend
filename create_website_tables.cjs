const { Client } = require('pg');

async function createWebsiteTables() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected to database to create missing tables');

    const queries = [
      `CREATE TABLE IF NOT EXISTS "WebsiteContactInfo" (
        "id" VARCHAR(255) PRIMARY KEY,
        "phone" VARCHAR(255),
        "email" VARCHAR(255),
        "location" VARCHAR(255),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );`,
      `CREATE TABLE IF NOT EXISTS "WebsiteQueries" (
        "id" UUID PRIMARY KEY,
        "name" VARCHAR(255) NOT NULL,
        "email" VARCHAR(255) NOT NULL,
        "subject" VARCHAR(255) NOT NULL,
        "message" TEXT NOT NULL,
        "status" VARCHAR(255) NOT NULL DEFAULT 'open',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );`
    ];

    for (const query of queries) {
      console.log(`Running query: \n${query}`);
      await client.query(query);
    }

    console.log('Website tables created successfully!');
  } catch (err) {
    console.error('Error creating table schemas:', err);
  } finally {
    await client.end();
  }
}

createWebsiteTables();
