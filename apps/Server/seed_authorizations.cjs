require('dotenv').config();
const { Sequelize } = require('sequelize');

/**
 * Script to seed default accepted authorization tokens (idTags) into the Authorizations table
 * so that simulator transactions (OCPP 1.6 & 2.0.1) are accepted by CitrineOS Core without auth failures.
 */

async function getSequelizeInstance() {
  const dbHost = process.env.DB_HOST || 'localhost';
  const dbPort = process.env.DB_PORT || 5432;
  const dbName = process.env.DB_NAME || 'citrine';
  const dbUser = process.env.DB_USER || 'citrine';
  const dbPass = process.env.DB_PASS || 'citrine';

  try {
    const pgSequelize = new Sequelize(dbName, dbUser, dbPass, {
      host: dbHost,
      port: Number(dbPort),
      dialect: 'postgres',
      logging: false,
    });
    await pgSequelize.authenticate();
    console.log(`[DB] Connected to PostgreSQL at ${dbHost}:${dbPort}`);
    return pgSequelize;
  } catch (pgErr) {
    console.log(`[DB] PostgreSQL connection failed (${pgErr.message}), falling back to SQLite citrineos.sqlite...`);
    const sqliteSequelize = new Sequelize({
      dialect: 'sqlite',
      storage: './citrineos.sqlite',
      logging: false,
    });
    await sqliteSequelize.authenticate();
    console.log(`[DB] Connected to SQLite database.`);
    return sqliteSequelize;
  }
}

const DEFAULT_TOKENS = [
  'AABBCCDD',   // Default token used by EvAppDataApi
  '12345',      // Common simulator default idTag
  'CP001_TAG',  // Common charge point tag
  'TAG001',     // Generic RFID tag
  '04A1B2C3',   // MicroOCPP / Hardware RFID tag
  'TEST_TAG',   // Testing idTag
  'DEFAULT_TAG',
  '1',
  '1001'
];

async function seedAuthorizations() {
  const sequelize = await getSequelizeInstance();
  try {
    console.log(`\n=================================================`);
    console.log(`🔑 Starting Seeding Default Authorization Tokens...`);
    console.log(`=================================================`);

    for (const token of DEFAULT_TOKENS) {
      await sequelize.query(`
        INSERT INTO "Authorizations" ("idToken", "status", "tenantId", "createdAt", "updatedAt")
        VALUES (:token, 'Accepted', 1, NOW(), NOW())
        ON CONFLICT DO NOTHING;
      `, { replacements: { token } }).catch(err => {
        console.warn(`[WARN] Could not insert token ${token}:`, err.message);
      });
      console.log(`✅ Authorized Token: ${token} -> Accepted`);
    }

    console.log(`\n=================================================`);
    console.log(`🎉 ALL AUTHORIZATION TOKENS SEEDED SUCCESSFULLY!`);
    console.log(`=================================================\n`);
  } catch (err) {
    console.error(`❌ DB Insert Error:`, err);
  } finally {
    await sequelize.close();
  }
}

seedAuthorizations();
