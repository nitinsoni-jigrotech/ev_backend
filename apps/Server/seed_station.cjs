require('dotenv').config();
const { Sequelize } = require('sequelize');

/**
 * Script to seed 10 diverse EV Charging Stations into Database
 * for testing APIs (distance filtering, power sorting, price sorting, pagination).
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

// 10 Stations with varied locations, power ratings, prices, and fast charging flags
const STATIONS_DATA = [
  {
    stationId: 'STN-200FT-BYPASS',
    ocppConnectionName: 'CP001',
    locName: '200 Feet Bypass EV Charging Hub',
    address: '200 Feet Bypass, Ajmer Road Crossing, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.8833,
    lng: 75.7410,
    maxPower: 60.0,
    pricePerUnit: 18.0,
    priceDC: 18.0,
    priceAC: 12.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.8,
    reviewCount: 25,
  },
  {
    stationId: 'STN-MALVIYA-NGR',
    ocppConnectionName: 'CP002',
    locName: 'Malviya Nagar Super Fast Charger',
    address: 'Gaurav Tower Road, Malviya Nagar, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.8530,
    lng: 75.8050,
    maxPower: 120.0,
    pricePerUnit: 22.0,
    priceDC: 22.0,
    priceAC: 15.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.9,
    reviewCount: 42,
  },
  {
    stationId: 'STN-VAISHALI-NGR',
    ocppConnectionName: 'CP003',
    locName: 'Vaishali Eco Charge Hub',
    address: 'Amrapali Circle, Vaishali Nagar, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.9080,
    lng: 75.7480,
    maxPower: 30.0,
    pricePerUnit: 14.0,
    priceDC: 14.0,
    priceAC: 10.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.5,
    reviewCount: 18,
  },
  {
    stationId: 'STN-C-SCHEME',
    ocppConnectionName: 'CP004',
    locName: 'C-Scheme Central EV Hub',
    address: 'Ashok Nagar, C-Scheme, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.9120,
    lng: 75.8010,
    maxPower: 150.0,
    pricePerUnit: 24.0,
    priceDC: 24.0,
    priceAC: 16.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.7,
    reviewCount: 30,
  },
  {
    stationId: 'STN-MANSAROVAR',
    ocppConnectionName: 'CP005',
    locName: 'Mansarovar City AC Charger',
    address: 'VT Road, Mansarovar, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.8620,
    lng: 75.7650,
    maxPower: 22.0,
    pricePerUnit: 12.0,
    priceDC: 12.0,
    priceAC: 12.0,
    isFastCharging: false,
    connectorType: 'Type2',
    rating: 4.2,
    reviewCount: 12,
  },
  {
    stationId: 'STN-TONK-ROAD',
    ocppConnectionName: 'CP006',
    locName: 'Tonk Road Hyper Fast EV Station',
    address: 'Sitapura Industrial Area, Tonk Road, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.7820,
    lng: 75.8230,
    maxPower: 240.0,
    pricePerUnit: 20.0,
    priceDC: 20.0,
    priceAC: 14.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.9,
    reviewCount: 56,
  },
  {
    stationId: 'STN-RAJA-PARK',
    ocppConnectionName: 'CP007',
    locName: 'Raja Park Quick EV Station',
    address: 'Govind Marg, Raja Park, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.8950,
    lng: 75.8280,
    maxPower: 50.0,
    pricePerUnit: 16.5,
    priceDC: 16.5,
    priceAC: 12.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.6,
    reviewCount: 22,
  },
  {
    stationId: 'STN-AMER-RD',
    ocppConnectionName: 'CP008',
    locName: 'Amer Fort View AC EV Charger',
    address: 'Jal Mahal, Amer Road, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.9530,
    lng: 75.8450,
    maxPower: 7.4,
    pricePerUnit: 10.0,
    priceDC: 10.0,
    priceAC: 10.0,
    isFastCharging: false,
    connectorType: 'Type2',
    rating: 4.1,
    reviewCount: 8,
  },
  {
    stationId: 'STN-AJMER-HWY',
    ocppConnectionName: 'CP009',
    locName: 'Ajmer Highway EV Express Station',
    address: 'NH-48 Ajmer Expressway, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.8120,
    lng: 75.6420,
    maxPower: 180.0,
    pricePerUnit: 21.0,
    priceDC: 21.0,
    priceAC: 15.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.8,
    reviewCount: 38,
  },
  {
    stationId: 'STN-SINDHI-CAMP',
    ocppConnectionName: 'CP010',
    locName: 'Sindhi Camp Central EV Station',
    address: 'Station Road, Sindhi Camp, Jaipur, Rajasthan',
    city: 'Jaipur',
    state: 'Rajasthan',
    lat: 26.9230,
    lng: 75.7980,
    maxPower: 45.0,
    pricePerUnit: 15.0,
    priceDC: 15.0,
    priceAC: 11.0,
    isFastCharging: true,
    connectorType: 'CCS2',
    rating: 4.4,
    reviewCount: 15,
  },
];

async function seedStation(sequelize, item, tenantId = 1) {
  const {
    stationId,
    ocppConnectionName,
    locName,
    address,
    city,
    state,
    lat,
    lng,
    maxPower,
    pricePerUnit,
    priceDC,
    priceAC,
    isFastCharging,
    connectorType,
    rating,
    reviewCount,
  } = item;

  console.log(`\n--------------------------------------------------`);
  console.log(`📍 Seeding Station: ${locName} [ID: ${stationId}]`);
  console.log(`OCPP ID: ${ocppConnectionName} | Lat/Lng: ${lat}, ${lng} | Power: ${maxPower}kW | Price: ₹${pricePerUnit}/unit`);

  // 1. Check/Insert Location (CitrineOS Core)
  let locationId;
  const [locations] = await sequelize.query(
    `SELECT id FROM "Locations" WHERE name = :locName AND "tenantId" = :tenantId LIMIT 1`,
    { replacements: { locName, tenantId } }
  );
  if (locations && locations.length > 0) {
    locationId = locations[0].id;
  } else {
    const [insertedLoc] = await sequelize.query(
      `INSERT INTO "Locations" ("name", "address", "city", "country", "tenantId", "createdAt", "updatedAt")
       VALUES (:locName, :address, :city, 'IN', :tenantId, NOW(), NOW())
       RETURNING id`,
      { replacements: { locName, address, city, tenantId } }
    );
    locationId = insertedLoc[0].id;
  }

  // 2. Check/Insert ChargingStation (CitrineOS Core)
  let ocppStationId;
  const [csList] = await sequelize.query(
    `SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = :ocppConnectionName AND "tenantId" = :tenantId LIMIT 1`,
    { replacements: { ocppConnectionName, tenantId } }
  );
  if (csList && csList.length > 0) {
    ocppStationId = csList[0].id;
    await sequelize.query(
      `UPDATE "ChargingStations" SET "locationId" = :locationId, "isOnline" = true, "protocol" = 'ocpp1.6', "updatedAt" = NOW() WHERE id = :ocppStationId`,
      { replacements: { locationId, ocppStationId } }
    );
  } else {
    const [insertedCS] = await sequelize.query(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "tenantId", "createdAt", "updatedAt")
       VALUES (:ocppConnectionName, :locationId, true, 'ocpp1.6', :tenantId, NOW(), NOW())
       RETURNING id`,
      { replacements: { ocppConnectionName, locationId, tenantId } }
    );
    ocppStationId = insertedCS[0].id;
  }

  // 3. Check/Insert EVSE (CitrineOS Core)
  let evseDbId;
  const [evseList] = await sequelize.query(
    `SELECT id FROM "Evses" WHERE "stationId" = :ocppStationId AND "evseId" = '1' LIMIT 1`,
    { replacements: { ocppStationId } }
  );
  if (evseList && evseList.length > 0) {
    evseDbId = evseList[0].id;
  } else {
    const [insertedEvse] = await sequelize.query(
      `INSERT INTO "Evses" ("tenantId", "stationId", "ocppConnectionName", "evseId", "evseTypeId", "createdAt", "updatedAt")
       VALUES (:tenantId, :ocppStationId, :ocppConnectionName, '1', 1, NOW(), NOW())
       RETURNING id`,
      { replacements: { tenantId, ocppStationId, ocppConnectionName } }
    );
    evseDbId = insertedEvse[0].id;
  }

  // 4. Check/Insert Connectors (CitrineOS Core: Connector 0, 1, 2)
  for (let cId = 0; cId <= 2; cId++) {
    const [connList] = await sequelize.query(
      `SELECT id FROM "Connectors" WHERE "stationId" = :ocppStationId AND "evseId" = :evseDbId AND "connectorId" = :cId LIMIT 1`,
      { replacements: { ocppStationId, evseDbId, cId } }
    );
    if (connList && connList.length > 0) {
      await sequelize.query(
        `UPDATE "Connectors" SET "status" = 'Available', "ocppConnectionName" = :ocppConnectionName, "updatedAt" = NOW() WHERE id = :connDbId`,
        { replacements: { ocppConnectionName, connDbId: connList[0].id } }
      );
    } else {
      await sequelize.query(
        `INSERT INTO "Connectors" ("tenantId", "ocppConnectionName", "connectorId", "evseTypeConnectorId", "evseId", "stationId", "format", "type", "status", "createdAt", "updatedAt")
         VALUES (:tenantId, :ocppConnectionName, :cId, :cId, :evseDbId, :ocppStationId, 'Cable', :connectorType, 'Available', NOW(), NOW())`,
        { replacements: { tenantId, ocppConnectionName, cId, evseDbId, ocppStationId, connectorType } }
      );
    }
  }

  // 5. Check if Stations table uses JSON for connectorTypes
  const [jsonCheckStn] = await sequelize.query(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Stations' AND column_name = 'connectorTypes' AND data_type LIKE '%json%') as is_json`
  );
  const isStnJson = jsonCheckStn[0]?.is_json;

  const connTypesVal = JSON.stringify(connectorType);
  const sampleImage = item.image || 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80';

  if (isStnJson) {
    await sequelize.query(`
      INSERT INTO "Stations" (
        "id", "name", "address", "city", "state", "lat", "lng",
        "maxPower", "pricePerUnit", "priceDC", "priceAC", "status", "image",
        "rating", "reviewCount", "connectorTypes", "isFastCharging", "sessionFee", "convenienceFee", "gstPercent",
        "isOpen", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt"
      ) VALUES (
        :stationId, :locName, :address, :city, :state, :lat, :lng,
        :maxPower, :pricePerUnit, :priceDC, :priceAC, 'approved', :sampleImage,
        :rating, :reviewCount, :connTypesVal::jsonb, :isFastCharging, 20.0, 15.0, 18,
        true, 10, 8, '1', NOW(), NOW()
      ) ON CONFLICT ("id") DO UPDATE SET
        "name" = EXCLUDED."name",
        "address" = EXCLUDED."address",
        "lat" = EXCLUDED."lat",
        "lng" = EXCLUDED."lng",
        "maxPower" = EXCLUDED."maxPower",
        "pricePerUnit" = EXCLUDED."pricePerUnit",
        "priceDC" = EXCLUDED."priceDC",
        "priceAC" = EXCLUDED."priceAC",
        "status" = 'approved',
        "image" = EXCLUDED."image",
        "isFastCharging" = EXCLUDED."isFastCharging",
        "connectorTypes" = EXCLUDED."connectorTypes",
        "isOpen" = true,
        "updatedAt" = NOW();
    `, {
      replacements: {
        stationId, locName, address, city, state, lat, lng,
        maxPower, pricePerUnit, priceDC, priceAC, rating, reviewCount,
        connTypesVal, isFastCharging, sampleImage
      }
    });
  } else {
    await sequelize.query(`
      INSERT INTO "Stations" (
        "id", "name", "address", "city", "state", "lat", "lng",
        "maxPower", "pricePerUnit", "priceDC", "priceAC", "status", "image",
        "rating", "reviewCount", "connectorTypes", "isFastCharging", "sessionFee", "convenienceFee", "gstPercent",
        "isOpen", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt"
      ) VALUES (
        :stationId, :locName, :address, :city, :state, :lat, :lng,
        :maxPower, :pricePerUnit, :priceDC, :priceAC, 'approved', :sampleImage,
        :rating, :reviewCount, :connectorType, :isFastCharging, 20.0, 15.0, 18,
        true, 10, 8, '1', NOW(), NOW()
      ) ON CONFLICT ("id") DO UPDATE SET
        "name" = EXCLUDED."name",
        "address" = EXCLUDED."address",
        "lat" = EXCLUDED."lat",
        "lng" = EXCLUDED."lng",
        "maxPower" = EXCLUDED."maxPower",
        "pricePerUnit" = EXCLUDED."pricePerUnit",
        "priceDC" = EXCLUDED."priceDC",
        "priceAC" = EXCLUDED."priceAC",
        "status" = 'approved',
        "image" = EXCLUDED."image",
        "isFastCharging" = EXCLUDED."isFastCharging",
        "connectorTypes" = EXCLUDED."connectorTypes",
        "isOpen" = true,
        "updatedAt" = NOW();
    `, {
      replacements: {
        stationId, locName, address, city, state, lat, lng,
        maxPower, pricePerUnit, priceDC, priceAC, rating, reviewCount,
        connectorType, isFastCharging, sampleImage
      }
    });
  }

  // 6. Check if Chargers table uses JSON for connectorType
  const [jsonCheckChg] = await sequelize.query(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Chargers' AND column_name = 'connectorType' AND data_type LIKE '%json%') as is_json`
  );
  const isChgJson = jsonCheckChg[0]?.is_json;

  const chargerName = `Dual Gun ${maxPower}kW ${isFastCharging ? 'DC Fast' : 'AC'} Charger`;
  const powerLabel = `${maxPower} kW`;

  if (isChgJson) {
    await sequelize.query(`
      INSERT INTO "Chargers" (
        "id", "stationId", "ocppId", "name", "power", "powerLabel", "status", "connectorType", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt"
      ) VALUES (
        :ocppConnectionName, :stationId, :ocppConnectionName, :chargerName, :maxPower, :powerLabel, 'active', :connTypesVal::jsonb, 2, 2, '1', NOW(), NOW()
      ) ON CONFLICT ("id") DO UPDATE SET
        "stationId" = EXCLUDED."stationId",
        "ocppId" = EXCLUDED."ocppId",
        "name" = EXCLUDED."name",
        "power" = EXCLUDED."power",
        "powerLabel" = EXCLUDED."powerLabel",
        "status" = 'active',
        "connectorType" = EXCLUDED."connectorType",
        "updatedAt" = NOW();
    `, { replacements: { stationId, ocppConnectionName, chargerName, maxPower, powerLabel, connTypesVal } });
  } else {
    await sequelize.query(`
      INSERT INTO "Chargers" (
        "id", "stationId", "ocppId", "name", "power", "powerLabel", "status", "connectorType", "totalSlots", "availableSlots", "tenantId", "createdAt", "updatedAt"
      ) VALUES (
        :ocppConnectionName, :stationId, :ocppConnectionName, :chargerName, :maxPower, :powerLabel, 'active', :connectorType, 2, 2, '1', NOW(), NOW()
      ) ON CONFLICT ("id") DO UPDATE SET
        "stationId" = EXCLUDED."stationId",
        "ocppId" = EXCLUDED."ocppId",
        "name" = EXCLUDED."name",
        "power" = EXCLUDED."power",
        "powerLabel" = EXCLUDED."powerLabel",
        "status" = 'active',
        "connectorType" = EXCLUDED."connectorType",
        "updatedAt" = NOW();
    `, { replacements: { stationId, ocppConnectionName, chargerName, maxPower, powerLabel, connectorType } });
  }

  // 7. ChargerTypes & ConnectorTypes Mappings
  await sequelize.query(`
    INSERT INTO "ChargerTypes" ("id", "stationId", "chargerId", "chargerType", "status", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), :stationId, :ocppConnectionName, :connectorType, 'active', NOW(), NOW())
    ON CONFLICT DO NOTHING;
  `, { replacements: { stationId, ocppConnectionName, connectorType } }).catch(() => {});

  await sequelize.query(`
    INSERT INTO "ConnectorTypes" ("id", "stationId", "chargerId", "connectorType", "status", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), :stationId, :ocppConnectionName, :connectorType, 'active', NOW(), NOW())
    ON CONFLICT DO NOTHING;
  `, { replacements: { stationId, ocppConnectionName, connectorType } }).catch(() => {});

  console.log(`✅ Station Successfully Seeded: ${locName}`);
}

async function run() {
  const sequelize = await getSequelizeInstance();

  try {
    console.log(`\n=================================================`);
    console.log(`🚀 Starting Database Seeding for 10 EV Stations...`);
    console.log(`=================================================`);

    for (const item of STATIONS_DATA) {
      await seedStation(sequelize, item);
    }

    // 8. Seed Default Authorizations into Authorizations table
    console.log(`\n🔑 Seeding Default Authorization Tokens...`);
    const defaultTokens = ['AABBCCDD', '12345', 'CP001_TAG', 'TAG001', '04A1B2C3', 'TEST_TAG', 'DEFAULT_TAG', '1', '1001'];
    for (const token of defaultTokens) {
      await sequelize.query(`
        INSERT INTO "Authorizations" ("idToken", "status", "tenantId", "createdAt", "updatedAt")
        VALUES (:token, 'Accepted', 1, NOW(), NOW())
        ON CONFLICT DO NOTHING;
      `, { replacements: { token } }).catch(() => {});
    }
    console.log(`✅ Authorization Tokens Seeded Successfully!`);

    console.log(`\n=================================================`);
    console.log(`🎉 ALL 10 EV CHARGING STATIONS & AUTHORIZATIONS SEEDED SUCCESSFULLY!`);
    console.log(`=================================================\n`);
  } catch (err) {
    console.error(`❌ DB Insert Error:`, err);
  } finally {
    await sequelize.close();
  }
}

run();
