// seed_web_flow.cjs
// Comprehensive seed for the complete CitrineOS Web/EV-App flow.
// SPDX-License-Identifier: Apache-2.0

const { Client } = require('pg');
const crypto = require('crypto');

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

async function seed() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL database.');

    const now = new Date();
    const past1h = new Date(now.getTime() - 60 * 60 * 1000);
    const past2h = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const past4h = new Date(now.getTime() - 4 * 60 * 60 * 1000);
    const past24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const past2d = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const past5d = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
    const past30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    // ==========================================
    // HELPER FUNCTIONS FOR IDEMPOTENT INSERTS
    // ==========================================

    async function getOrCreateLocation(name, address, city, country, tenantId = 1) {
      const selectQuery = 'SELECT id FROM "Locations" WHERE name = $1';
      const selectRes = await client.query(selectQuery, [name]);
      if (selectRes.rows.length > 0) {
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "Locations" (name, address, city, country, "createdAt", "updatedAt", "tenantId")
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
      `;
      const insertRes = await client.query(insertQuery, [name, address, city, country, now, now, tenantId]);
      console.log(`[Locations] Created location: ${name} (ID: ${insertRes.rows[0].id})`);
      return insertRes.rows[0].id;
    }

    async function getOrCreateChargingStation(ocppConnectionName, locationId, isOnline, protocol = 'ocpp2.0.1', tenantId = 1) {
      const selectQuery = 'SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1';
      const selectRes = await client.query(selectQuery, [ocppConnectionName]);
      if (selectRes.rows.length > 0) {
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "ChargingStations" ("ocppConnectionName", "locationId", "isOnline", "protocol", "createdAt", "updatedAt", "tenantId")
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
      `;
      const insertRes = await client.query(insertQuery, [ocppConnectionName, locationId, isOnline, protocol, now, now, tenantId]);
      console.log(`[ChargingStations] Created charging station: ${ocppConnectionName} (ID: ${insertRes.rows[0].id})`);
      return insertRes.rows[0].id;
    }

    async function getOrCreateEvse(stationId, ocppConnectionName, evseId) {
      const selectQuery = 'SELECT id FROM "Evses" WHERE "stationId" = $1 AND "evseId" = $2';
      const selectRes = await client.query(selectQuery, [stationId, evseId]);
      if (selectRes.rows.length > 0) {
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "Evses" ("tenantId", "stationId", "ocppConnectionName", "evseId", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
      `;
      const insertRes = await client.query(insertQuery, [1, stationId, ocppConnectionName, evseId, now, now]);
      console.log(`[Evses] Created EVSE: ${evseId} for station: ${ocppConnectionName} (ID: ${insertRes.rows[0].id})`);
      return insertRes.rows[0].id;
    }

    async function getOrCreateConnector(stationId, evseId, ocppConnectionName, connectorId, format = 'Cable', type = 'CCS2') {
      const selectQuery = 'SELECT id FROM "Connectors" WHERE "stationId" = $1 AND "evseId" = $2 AND "connectorId" = $3';
      const selectRes = await client.query(selectQuery, [stationId, evseId, connectorId]);
      if (selectRes.rows.length > 0) {
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "Connectors" ("tenantId", "ocppConnectionName", "connectorId", "evseId", "stationId", "format", "type", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id
      `;
      const insertRes = await client.query(insertQuery, [1, ocppConnectionName, connectorId, evseId, stationId, format, type, now, now]);
      console.log(`[Connectors] Created Connector: ${connectorId} on EVSE: ${evseId} (ID: ${insertRes.rows[0].id})`);
      return insertRes.rows[0].id;
    }

    async function insertOrUpdateUser(user) {
      const selectQuery = 'SELECT id FROM "Users" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [user.id]);
      if (selectRes.rows.length > 0) {
        // Update user properties
        const updateQuery = `
          UPDATE "Users" SET
            "name" = $2, "email" = $3, "password" = $4, "role" = $5,
            "avatar" = $6, "status" = $7, "walletBalance" = $8, "city" = $9, "state" = $10,
            "businessName" = $11, "vehicles" = $12, "address" = $13, "updatedAt" = $14
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          user.id, user.name, user.email, user.password, user.role,
          user.avatar, user.status, user.walletBalance, user.city, user.state,
          user.businessName, user.vehicles, user.address, now
        ]);
        return user.id;
      }

      // Check if mobile already exists under another user to avoid unique key violation
      if (user.mobile) {
        const mobRes = await client.query('SELECT id FROM "Users" WHERE mobile = $1', [user.mobile]);
        if (mobRes.rows.length > 0) {
          user.mobile = null;
        }
      }

      const insertQuery = `
        INSERT INTO "Users" (
          "id", "name", "email", "mobile", "password", "role", "avatar", "status",
          "walletBalance", "city", "state", "businessName", "vehicles", "tenantId",
          "address", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      `;
      await client.query(insertQuery, [
        user.id, user.name, user.email, user.mobile, user.password, user.role,
        user.avatar, user.status, user.walletBalance, user.city, user.state,
        user.businessName, user.vehicles, 1, user.address, now, now
      ]);
      console.log(`[Users] Created user: ${user.email} (${user.role})`);
      return user.id;
    }

    async function insertOrUpdateStationOwnerUser(user) {
      const selectQuery = 'SELECT id FROM "Users" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [user.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Users" SET
            "email" = $2, "password" = $3, "name" = $4, "role" = $5, "avatar" = $6,
            "mobile" = $7, "company" = $8, "status" = $9, "updatedAt" = $10
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          user.id, user.email, user.password, user.name, user.role || 'STATION_OWNER', user.avatar,
          user.phone, user.company, user.status, now
        ]);
        return user.id;
      }
      const insertQuery = `
        INSERT INTO "Users" (
          "id", "email", "password", "name", "role", "avatar", "mobile", "company", "status", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `;
      await client.query(insertQuery, [
        user.id, user.email, user.password, user.name, user.role || 'STATION_OWNER', user.avatar,
        user.phone, user.company, user.status, 1, now, now
      ]);
      console.log(`[Users] Created station owner user: ${user.email}`);
      return user.id;
    }

    async function insertOrUpdateTechnicianUser(user) {
      const selectQuery = 'SELECT id FROM "Users" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [user.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Users" SET
            "email" = $2, "password" = $3, "name" = $4, "role" = $5, "avatar" = $6, "updatedAt" = $7
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          user.id, user.email, user.password, user.name, user.role || 'TECHNICIAN', user.avatar, now
        ]);
        return user.id;
      }
      const insertQuery = `
        INSERT INTO "Users" (
          "id", "email", "password", "name", "role", "avatar", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `;
      await client.query(insertQuery, [
        user.id, user.email, user.password, user.name, user.role || 'TECHNICIAN', user.avatar, 1, now, now
      ]);
      console.log(`[Users] Created technician user: ${user.email}`);
      return user.id;
    }

    async function insertOrUpdateStation(station) {
      const selectQuery = 'SELECT id FROM "Stations" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [station.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Stations" SET
            "name" = $2, "ownerId" = $3, "address" = $4, "city" = $5, "state" = $6,
            "lat" = $7, "lng" = $8, "status" = $9, "facilities" = $10,
            "totalChargers" = $11, "uptime" = $12, "revenue" = $13, "updatedAt" = $14
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          station.id, station.name, station.ownerId, station.address, station.city, station.state,
          station.lat, station.lng, station.status, station.facilities,
          station.totalChargers, station.uptime, station.revenue, now
        ]);
        return station.id;
      }
      const insertQuery = `
        INSERT INTO "Stations" (
          "id", "name", "ownerId", "address", "city", "state", "lat", "lng", "status",
          "facilities", "totalChargers", "uptime", "revenue", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      `;
      await client.query(insertQuery, [
        station.id, station.name, station.ownerId, station.address, station.city, station.state,
        station.lat, station.lng, station.status, station.facilities,
        station.totalChargers, station.uptime, station.revenue, '1', now, now
      ]);
      console.log(`[Stations] Created station: ${station.name}`);
      return station.id;
    }

    async function insertOrUpdateCharger(charger) {
      const selectQuery = 'SELECT id FROM "Chargers" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [charger.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Chargers" SET
            "stationId" = $2, "ocppId" = $3, "type" = $4, "status" = $5,
            "uptime" = $6, "power" = $7, "updatedAt" = $8
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          charger.id, charger.stationId, charger.ocppId, charger.type, charger.status,
          charger.uptime, charger.power, now
        ]);
        return charger.id;
      }
      const insertQuery = `
        INSERT INTO "Chargers" (
          "id", "stationId", "ocppId", "type", "status", "uptime", "power", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `;
      await client.query(insertQuery, [
        charger.id, charger.stationId, charger.ocppId, charger.type, charger.status,
        charger.uptime, charger.power, '1', now, now
      ]);
      console.log(`[Chargers] Created charger: ${charger.ocppId}`);
      return charger.id;
    }

    async function insertOrUpdateVehicle(veh) {
      const selectQuery = 'SELECT id FROM "Vehicles" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [veh.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Vehicles" SET
            "userId" = $2, "ownerName" = $3, "vehicleNumber" = $4, "brand" = $5,
            "vehicleType" = $6, "model" = $7, "chargingType" = $8, "batteryCapacity" = $9,
            "range" = $10, "description" = $11, "status" = $12, "updatedAt" = $13
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          veh.id, veh.userId, veh.ownerName, veh.vehicleNumber, veh.brand,
          veh.vehicleType, veh.model, veh.chargingType, veh.batteryCapacity,
          veh.range, veh.description, veh.status, now
        ]);
        return veh.id;
      }
      const insertQuery = `
        INSERT INTO "Vehicles" (
          "id", "userId", "ownerName", "vehicleNumber", "brand", "vehicleType", "model",
          "chargingType", "batteryCapacity", "range", "description", "status", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      `;
      await client.query(insertQuery, [
        veh.id, veh.userId, veh.ownerName, veh.vehicleNumber, veh.brand, veh.vehicleType, veh.model,
        veh.chargingType, veh.batteryCapacity, veh.range, veh.description, veh.status, '1', now, now
      ]);
      console.log(`[Vehicles] Created vehicle: ${veh.vehicleNumber}`);
      return veh.id;
    }

    async function insertOrUpdateBooking(bk) {
      const selectQuery = 'SELECT id FROM "Bookings" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [bk.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Bookings" SET
            "userId" = $2, "stationId" = $3, "chargerId" = $4, "startTime" = $5,
            "endTime" = $6, "status" = $7, "amount" = $8, "energy" = $9, "updatedAt" = $10
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          bk.id, bk.userId, bk.stationId, bk.chargerId, bk.startTime, bk.endTime,
          bk.status, bk.amount, bk.energy, now
        ]);
        return bk.id;
      }
      const insertQuery = `
        INSERT INTO "Bookings" (
          "id", "userId", "stationId", "chargerId", "startTime", "endTime", "status",
          "amount", "energy", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `;
      await client.query(insertQuery, [
        bk.id, bk.userId, bk.stationId, bk.chargerId, bk.startTime, bk.endTime, bk.status,
        bk.amount, bk.energy, '1', now, now
      ]);
      console.log(`[Bookings] Created booking: ${bk.id}`);
      return bk.id;
    }

    async function insertOrUpdateWalletTransaction(wt) {
      const selectQuery = 'SELECT id FROM "WalletTransactions" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [wt.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "WalletTransactions" SET
            "userId" = $2, "type" = $3, "amount" = $4, "description" = $5,
            "reference" = $6, "status" = $7, "title" = $8, "category" = $9, "updatedAt" = $10
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          wt.id, wt.userId, wt.type, wt.amount, wt.description, wt.reference,
          wt.status, wt.title, wt.category, now
        ]);
        return wt.id;
      }
      const insertQuery = `
        INSERT INTO "WalletTransactions" (
          "id", "userId", "type", "amount", "description", "reference", "status", "title", "category", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `;
      await client.query(insertQuery, [
        wt.id, wt.userId, wt.type, wt.amount, wt.description, wt.reference,
        wt.status, wt.title, wt.category, '1', now, now
      ]);
      console.log(`[WalletTransactions] Created transaction: ${wt.id}`);
      return wt.id;
    }

    async function insertOrUpdateSavedCard(card) {
      const selectQuery = 'SELECT id FROM "SavedCards" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [card.id]);
      if (selectRes.rows.length > 0) {
        return card.id;
      }
      const insertQuery = `
        INSERT INTO "SavedCards" (
          "id", "userId", "type", "brand", "last4", "bankName", "cardType",
          "holderName", "expiryMonth", "expiryYear", "token", "upiId", "isDefault",
          "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      `;
      await client.query(insertQuery, [
        card.id, card.userId, card.type, card.brand, card.last4, card.bankName, card.cardType,
        card.holderName, card.expiryMonth, card.expiryYear, card.token, card.upiId, card.isDefault,
        '1', now, now
      ]);
      console.log(`[SavedCards] Saved card: ${card.brand} •••• ${card.last4}`);
      return card.id;
    }

    async function insertOrUpdateWalletTopUp(tu) {
      const selectQuery = 'SELECT id FROM "WalletTopUps" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [tu.id]);
      if (selectRes.rows.length > 0) {
        return tu.id;
      }
      const insertQuery = `
        INSERT INTO "WalletTopUps" (
          "id", "userId", "amount", "status", "paymentMethod", "paymentMethodId",
          "paymentMethodLabel", "upiId", "gatewayRef", "failureReason",
          "walletTransactionId", "completedAt", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      `;
      await client.query(insertQuery, [
        tu.id, tu.userId, tu.amount, tu.status, tu.paymentMethod, tu.paymentMethodId,
        tu.paymentMethodLabel, tu.upiId, tu.gatewayRef, tu.failureReason,
        tu.walletTransactionId, tu.completedAt, '1', now, now
      ]);
      console.log(`[WalletTopUps] Created top-up record: ${tu.id} (${tu.status})`);
      return tu.id;
    }

    async function insertOrUpdateSupportTicket(ticket) {
      const selectQuery = 'SELECT id FROM "SupportTickets" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [ticket.id]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "SupportTickets" SET
            "userId" = $2, "subject" = $3, "category" = $4, "subCategory" = $5,
            "stationId" = $6, "chargerId" = $7, "transactionId" = $8, "description" = $9,
            "status" = $10, "priority" = $11, "assignedTo" = $12, "messages" = $13, "updatedAt" = $14
          WHERE id = $1
        `;
        await client.query(updateQuery, [
          ticket.id, ticket.userId, ticket.subject, ticket.category, ticket.subCategory,
          ticket.stationId, ticket.chargerId, ticket.transactionId, ticket.description,
          ticket.status, ticket.priority, ticket.assignedTo, JSON.stringify(ticket.messages || []), now
        ]);
        return ticket.id;
      }
      const insertQuery = `
        INSERT INTO "SupportTickets" (
          "id", "userId", "subject", "category", "subCategory", "stationId", "chargerId",
          "transactionId", "description", "status", "priority", "assignedTo", "messages",
          "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      `;
      await client.query(insertQuery, [
        ticket.id, ticket.userId, ticket.subject, ticket.category, ticket.subCategory,
        ticket.stationId, ticket.chargerId, ticket.transactionId, ticket.description,
        ticket.status, ticket.priority, ticket.assignedTo, JSON.stringify(ticket.messages || []),
        '1', now, now
      ]);
      console.log(`[SupportTickets] Created ticket: ${ticket.id}`);
      return ticket.id;
    }

    async function insertOrUpdateOffer(off) {
      const selectQuery = 'SELECT id FROM "Offers" WHERE code = $1';
      const selectRes = await client.query(selectQuery, [off.code]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Offers" SET
            "title" = $2, "discountType" = $3, "value" = $4, "maxUses" = $5, "usedCount" = $6,
            "validFrom" = $7, "validTo" = $8, "status" = $9, "updatedAt" = $10
          WHERE code = $1
        `;
        await client.query(updateQuery, [
          off.code, off.title, off.discountType, off.value, off.maxUses, off.usedCount,
          off.validFrom, off.validTo, off.status, now
        ]);
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "Offers" (
          "id", "code", "title", "discountType", "value", "maxUses", "usedCount",
          "validFrom", "validTo", "status", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `;
      await client.query(insertQuery, [
        off.id, off.code, off.title, off.discountType, off.value, off.maxUses, off.usedCount,
        off.validFrom, off.validTo, off.status, '1', now, now
      ]);
      console.log(`[Offers] Created Offer promo: ${off.code}`);
      return off.id;
    }

    async function insertOrUpdateSettlement(set) {
      const selectQuery = 'SELECT id FROM "Settlements" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [set.id]);
      if (selectRes.rows.length > 0) {
        return set.id;
      }
      const insertQuery = `
        INSERT INTO "Settlements" (
          "id", "ownerId", "amount", "status", "stationId", "period", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `;
      await client.query(insertQuery, [
        set.id, set.ownerId, set.amount, set.status, set.stationId, set.period, '1', now, now
      ]);
      console.log(`[Settlements] Created Settlement: ${set.id}`);
      return set.id;
    }

    async function insertOrUpdateRefund(ref) {
      const selectQuery = 'SELECT id FROM "Refunds" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [ref.id]);
      if (selectRes.rows.length > 0) {
        return ref.id;
      }
      const insertQuery = `
        INSERT INTO "Refunds" (
          "id", "userId", "bookingId", "amount", "status", "reason", "notes", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `;
      await client.query(insertQuery, [
        ref.id, ref.userId, ref.bookingId, ref.amount, ref.status, ref.reason, ref.notes, '1', now, now
      ]);
      console.log(`[Refunds] Created Refund record: ${ref.id}`);
      return ref.id;
    }

    async function insertOrUpdateNotification(notif) {
      const selectQuery = 'SELECT id FROM "Notifications" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [notif.id]);
      if (selectRes.rows.length > 0) {
        return notif.id;
      }
      const insertQuery = `
        INSERT INTO "Notifications" (
          "id", "type", "title", "message", "targetRole", "status", "sentAt", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `;
      await client.query(insertQuery, [
        notif.id, notif.type, notif.title, notif.message, notif.targetRole, notif.status, notif.sentAt, '1', now, now
      ]);
      console.log(`[Notifications] Sent admin notification: ${notif.title}`);
      return notif.id;
    }

    async function insertOrUpdateEvNotification(notif) {
      const selectQuery = 'SELECT id FROM "EvNotifications" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [notif.id]);
      if (selectRes.rows.length > 0) {
        return notif.id;
      }
      const insertQuery = `
        INSERT INTO "EvNotifications" (
          "id", "userId", "type", "title", "message", "isRead", "actionLabel", "actionRef", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `;
      await client.query(insertQuery, [
        notif.id, notif.userId, notif.type, notif.title, notif.message, notif.isRead, notif.actionLabel, notif.actionRef, '1', now, now
      ]);
      console.log(`[EvNotifications] Sent EV driver notification: ${notif.title}`);
      return notif.id;
    }

    async function insertOrUpdateRating(rt) {
      const selectQuery = 'SELECT id FROM "Ratings" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [rt.id]);
      if (selectRes.rows.length > 0) {
        return rt.id;
      }
      const insertQuery = `
        INSERT INTO "Ratings" (
          "id", "userId", "stationId", "bookingId", "rating", "comment", "userName",
          "userAvatar", "likes", "dislikes", "verified", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      `;
      await client.query(insertQuery, [
        rt.id, rt.userId, rt.stationId, rt.bookingId, rt.rating, rt.comment, rt.userName,
        rt.userAvatar, rt.likes, rt.dislikes, rt.verified, '1', now, now
      ]);
      console.log(`[Ratings] Created rating: ${rt.id}`);
      return rt.id;
    }

    async function insertOrUpdateFavourite(id, userId, stationId) {
      const selectQuery = 'SELECT id FROM "Favourites" WHERE id = $1';
      const selectRes = await client.query(selectQuery, [id]);
      if (selectRes.rows.length > 0) {
        return id;
      }
      const insertQuery = `
        INSERT INTO "Favourites" (
          "id", "userId", "stationId", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `;
      await client.query(insertQuery, [id, userId, stationId, '1', now, now]);
      console.log(`[Favourites] Saved favourite station: ${stationId} for user: ${userId}`);
      return id;
    }

    async function insertOrUpdateInvoice(inv) {
      const selectQuery = 'SELECT id FROM "Invoices" WHERE "invoiceNumber" = $1';
      const selectRes = await client.query(selectQuery, [inv.invoiceNumber]);
      if (selectRes.rows.length > 0) {
        const updateQuery = `
          UPDATE "Invoices" SET
            "bookingId" = $2, "userId" = $3, "stationId" = $4, "businessName" = $5,
            "clientName" = $6, "companyLogo" = $7, "items" = $8, "subTotal" = $9, "gstAmount" = $10,
            "gstPercent" = $11, "totalAmount" = $12, "currency" = $13, "status" = $14, "issuedAt" = $15,
            "updatedAt" = $16
          WHERE "invoiceNumber" = $1
        `;
        await client.query(updateQuery, [
          inv.invoiceNumber, inv.bookingId, inv.userId, inv.stationId, inv.businessName,
          inv.clientName, inv.companyLogo, JSON.stringify(inv.items || []), inv.subTotal, inv.gstAmount,
          inv.gstPercent, inv.totalAmount, inv.currency, inv.status, inv.issuedAt, now
        ]);
        return selectRes.rows[0].id;
      }
      const insertQuery = `
        INSERT INTO "Invoices" (
          "id", "invoiceNumber", "bookingId", "userId", "stationId", "businessName",
          "clientName", "companyLogo", "items", "subTotal", "gstAmount", "gstPercent",
          "totalAmount", "currency", "status", "issuedAt", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      `;
      await client.query(insertQuery, [
        inv.id, inv.invoiceNumber, inv.bookingId, inv.userId, inv.stationId, inv.businessName,
        inv.clientName, inv.companyLogo, JSON.stringify(inv.items || []), inv.subTotal, inv.gstAmount,
        inv.gstPercent, inv.totalAmount, inv.currency, inv.status, inv.issuedAt, '1', now, now
      ]);
      console.log(`[Invoices] Created invoice: ${inv.invoiceNumber}`);
      return inv.id;
    }

    // ==========================================
    // SEED STANDARD INFRASTRUCTURE
    // ==========================================

    console.log('Seeding locations and charging stations...');
    const jaipurLocId = await getOrCreateLocation('Jaipur Highway Oasis', 'NH-48 Highway, Mile 120', 'Jaipur', 'IN');
    const delhiLocId = await getOrCreateLocation('Delhi Connaught Place Plaza', 'Block A, Connaught Place', 'Delhi', 'IN');
    const blrLocId = await getOrCreateLocation('Bengaluru Tech Park Charging', 'Outer Ring Road, Kadubeesanahalli', 'Bengaluru', 'IN');
    const mumLocId = await getOrCreateLocation('Mumbai Expressway Point', 'Mumbai-Pune Expressway, Mile 45', 'Mumbai', 'IN');
    const noida62LocId = await getOrCreateLocation('Noida Sector 62 Hub', 'Sector 62, Near Fortis', 'Noida', 'IN');

    // Create OCPP Charging Stations
    const csJaipur1 = await getOrCreateChargingStation('CHG-JAIPUR-DC1', jaipurLocId, true);
    const csJaipur2 = await getOrCreateChargingStation('CHG-JAIPUR-DC2', jaipurLocId, false);
    const csDelhi1 = await getOrCreateChargingStation('CHG-DELHI-DC1', delhiLocId, true);
    const csDelhi2 = await getOrCreateChargingStation('CHG-DELHI-AC2', delhiLocId, true);
    const csBlr1 = await getOrCreateChargingStation('CHG-BLR-DC1', blrLocId, true);
    const csBlr2 = await getOrCreateChargingStation('CHG-BLR-AC2', blrLocId, true);
    const csMum1 = await getOrCreateChargingStation('CHG-MUM-DC1', mumLocId, true);
    const csMum2 = await getOrCreateChargingStation('CHG-MUM-AC2', mumLocId, false);
    const csNoida1 = await getOrCreateChargingStation('CHG-NOIDA-DC1', noida62LocId, true);
    const csNoida2 = await getOrCreateChargingStation('CHG-NOIDA-AC2', noida62LocId, true);

    // Create EVSEs
    const evseJaipur1 = await getOrCreateEvse(csJaipur1, 'CHG-JAIPUR-DC1', 1);
    const evseJaipur2 = await getOrCreateEvse(csJaipur2, 'CHG-JAIPUR-DC2', 1);
    const evseDelhi1 = await getOrCreateEvse(csDelhi1, 'CHG-DELHI-DC1', 1);
    const evseDelhi2 = await getOrCreateEvse(csDelhi2, 'CHG-DELHI-AC2', 1);
    const evseBlr1 = await getOrCreateEvse(csBlr1, 'CHG-BLR-DC1', 1);
    const evseBlr2 = await getOrCreateEvse(csBlr2, 'CHG-BLR-AC2', 1);
    const evseMum1 = await getOrCreateEvse(csMum1, 'CHG-MUM-DC1', 1);
    const evseMum2 = await getOrCreateEvse(csMum2, 'CHG-MUM-AC2', 1);
    const evseNoida1 = await getOrCreateEvse(csNoida1, 'CHG-NOIDA-DC1', 1);
    const evseNoida2 = await getOrCreateEvse(csNoida2, 'CHG-NOIDA-AC2', 1);

    // Create Connectors
    await getOrCreateConnector(csJaipur1, evseJaipur1, 'CHG-JAIPUR-DC1', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csJaipur2, evseJaipur2, 'CHG-JAIPUR-DC2', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csDelhi1, evseDelhi1, 'CHG-DELHI-DC1', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csDelhi2, evseDelhi2, 'CHG-DELHI-AC2', 1, 'Socket', 'sType2');
    await getOrCreateConnector(csBlr1, evseBlr1, 'CHG-BLR-DC1', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csBlr2, evseBlr2, 'CHG-BLR-AC2', 1, 'Socket', 'sType2');
    await getOrCreateConnector(csMum1, evseMum1, 'CHG-MUM-DC1', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csMum2, evseMum2, 'CHG-MUM-AC2', 1, 'Socket', 'sType2');
    await getOrCreateConnector(csNoida1, evseNoida1, 'CHG-NOIDA-DC1', 1, 'Cable', 'CCS2');
    await getOrCreateConnector(csNoida2, evseNoida2, 'CHG-NOIDA-AC2', 1, 'Socket', 'sType2');

    // ==========================================
    // SEED USERS, STATION OWNERS & TECHNICIANS
    // ==========================================

    console.log('Seeding users...');
    const passwordHashed = hashPassword('Password123!');
    const ownerHashed = hashPassword('owner123');
    const techHashed = hashPassword('tech123');

    // Users in general Users table
    await insertOrUpdateUser({
      id: 'dummy_sa_02',
      name: 'Rajesh Varma',
      email: 'rajesh.varma@jakhar.com',
      password: passwordHashed,
      role: 'SUPER_ADMIN',
      status: 'Active',
      city: 'Noida',
      state: 'Uttar Pradesh',
      avatar: 'RV',
      walletBalance: 0,
      vehicles: 0,
      address: '12-B, Sector 62, Noida, UP'
    });

    await insertOrUpdateUser({
      id: 'dummy_ad_02',
      name: 'Aditi Gupta',
      email: 'aditi.gupta@jakhar.com',
      password: passwordHashed,
      role: 'ADMIN',
      status: 'Active',
      city: 'Delhi',
      state: 'Delhi',
      avatar: 'AG',
      walletBalance: 0,
      vehicles: 0,
      address: 'A-4, Connaught Place, New Delhi'
    });

    await insertOrUpdateUser({
      id: 'dummy_op_01',
      name: 'Suresh Raina',
      email: 'operator1@jakhar.com',
      password: passwordHashed,
      role: 'OPERATOR',
      status: 'Active',
      city: 'Noida',
      state: 'Uttar Pradesh',
      avatar: 'SR',
      walletBalance: 0,
      vehicles: 0,
      address: 'Sector 50, Noida, UP'
    });

    await insertOrUpdateUser({
      id: 'dummy_op_02',
      name: 'Harbhajan Singh',
      email: 'operator2@jakhar.com',
      password: passwordHashed,
      role: 'OPERATOR',
      status: 'Active',
      city: 'Jaipur',
      state: 'Rajasthan',
      avatar: 'HS',
      walletBalance: 0,
      vehicles: 0,
      address: 'Vaishali Nagar, Jaipur'
    });

    await insertOrUpdateUser({
      id: 'dummy_sup_01',
      name: 'Priyanka Sen',
      email: 'support.agent1@jakhar.com',
      password: passwordHashed,
      role: 'SUPPORT_AGENT',
      status: 'Active',
      city: 'Gurugram',
      state: 'Haryana',
      avatar: 'PS',
      walletBalance: 0,
      vehicles: 0,
      address: 'DLF Phase 3, Gurugram'
    });

    await insertOrUpdateUser({
      id: 'dummy_drv_01',
      name: 'Amit Kumar',
      email: 'amit.kumar2@gmail.com',
      mobile: '9999911111',
      password: passwordHashed,
      role: 'EV_USER',
      status: 'Active',
      walletBalance: 2500.00,
      city: 'Gurugram',
      state: 'Haryana',
      avatar: 'AK',
      vehicles: 1,
      address: 'Sector 45, Gurugram'
    });

    await insertOrUpdateUser({
      id: 'dummy_drv_02',
      name: 'Priya Sharma',
      email: 'priya.sharma@gmail.com',
      mobile: '9999922222',
      password: passwordHashed,
      role: 'EV_USER',
      status: 'Active',
      walletBalance: 150.00,
      city: 'Delhi',
      state: 'Delhi',
      avatar: 'PS',
      vehicles: 1,
      address: 'Saket, New Delhi'
    });

    await insertOrUpdateUser({
      id: 'dummy_drv_03',
      name: 'Rohit Verma',
      email: 'rohit.verma@gmail.com',
      mobile: '9999933333',
      password: passwordHashed,
      role: 'EV_USER',
      status: 'Active',
      walletBalance: 0.00,
      city: 'Jaipur',
      state: 'Rajasthan',
      avatar: 'RV',
      vehicles: 1,
      address: 'Malviya Nagar, Jaipur'
    });

    // Station Owner Users
    await insertOrUpdateStationOwnerUser({
      id: 'dummy_own_02',
      email: 'stationowner2@jakhar.com',
      password: ownerHashed,
      name: 'Rajesh Patel',
      role: 'STATION_OWNER',
      avatar: 'RP',
      phone: '+91 98123 45678',
      company: 'Patel Charging Infrastructure',
      status: 'Active'
    });

    await insertOrUpdateStationOwnerUser({
      id: 'dummy_own_03',
      email: 'stationowner3@jakhar.com',
      password: ownerHashed,
      name: 'Karan Malhotra',
      role: 'STATION_OWNER',
      avatar: 'KM',
      phone: '+91 97123 45678',
      company: 'VoltCharge India',
      status: 'Active'
    });

    // Technician Users
    await insertOrUpdateTechnicianUser({
      id: 'dummy_tec_02',
      email: 'technician2@jakhar.com',
      password: techHashed,
      name: 'Vikram Singh',
      role: 'TECHNICIAN',
      avatar: 'VS'
    });

    // ==========================================
    // SEED CUSTOM EV APP INFRASTRUCTURE
    // ==========================================

    console.log('Seeding custom EV App Tables...');
    await insertOrUpdateStation({
      id: 'dummy_st_noida',
      name: 'Noida Sector 62 Hub',
      ownerId: 'OWN_001', // Aditya Jakhar
      address: 'Sector 62, Near Fortis',
      city: 'Noida',
      state: 'Uttar Pradesh',
      lat: 28.6273,
      lng: 77.3725,
      status: 'active',
      facilities: 'WiFi, Cafe, Lounge',
      totalChargers: 2,
      uptime: 98.5,
      revenue: 15400.00
    });

    await insertOrUpdateStation({
      id: 'dummy_st_jaipur',
      name: 'Jaipur Highway Oasis',
      ownerId: 'dummy_own_02', // Rajesh Patel
      address: 'NH-48 Highway, Mile 120',
      city: 'Jaipur',
      state: 'Rajasthan',
      lat: 26.9124,
      lng: 75.7873,
      status: 'active',
      facilities: 'Restroom, Food Court, Playground',
      totalChargers: 2,
      uptime: 95.0,
      revenue: 24350.00
    });

    await insertOrUpdateStation({
      id: 'dummy_st_delhi',
      name: 'Delhi Connaught Place Plaza',
      ownerId: 'OWN_001',
      address: 'Block A, Connaught Place',
      city: 'Delhi',
      state: 'Delhi',
      lat: 28.6139,
      lng: 77.209,
      status: 'active',
      facilities: 'Shopping Mall, Dining',
      totalChargers: 2,
      uptime: 99.1,
      revenue: 41200.00
    });

    await insertOrUpdateStation({
      id: 'dummy_st_blr',
      name: 'Bengaluru Tech Park Charging',
      ownerId: 'dummy_own_03', // Karan Malhotra
      address: 'Outer Ring Road, Kadubeesanahalli',
      city: 'Bengaluru',
      state: 'Karnataka',
      lat: 12.9716,
      lng: 77.5946,
      status: 'active',
      facilities: 'Cafe, Lounge',
      totalChargers: 2,
      uptime: 97.4,
      revenue: 18900.00
    });

    await insertOrUpdateStation({
      id: 'dummy_st_mum',
      name: 'Mumbai Expressway Point',
      ownerId: 'dummy_own_03',
      address: 'Mumbai-Pune Expressway, Mile 45',
      city: 'Mumbai',
      state: 'Maharashtra',
      lat: 19.076,
      lng: 72.8777,
      status: 'active',
      facilities: 'Restroom, Food Court',
      totalChargers: 2,
      uptime: 89.2,
      revenue: 32000.00
    });

    // Chargers
    await insertOrUpdateCharger({
      id: 'dummy_chg_noida_dc1',
      stationId: 'dummy_st_noida',
      ocppId: 'CHG-NOIDA-DC1',
      type: 'DC Fast CCS2',
      status: 'active',
      uptime: 99.2,
      power: 60.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_noida_ac2',
      stationId: 'dummy_st_noida',
      ocppId: 'CHG-NOIDA-AC2',
      type: 'AC Type 2',
      status: 'active',
      uptime: 97.8,
      power: 22.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_jaipur_dc1',
      stationId: 'dummy_st_jaipur',
      ocppId: 'CHG-JAIPUR-DC1',
      type: 'DC Fast CCS2',
      status: 'active',
      uptime: 98.0,
      power: 120.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_jaipur_dc2',
      stationId: 'dummy_st_jaipur',
      ocppId: 'CHG-JAIPUR-DC2',
      type: 'DC Fast CCS2',
      status: 'faulty',
      uptime: 92.0,
      power: 120.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_delhi_dc1',
      stationId: 'dummy_st_delhi',
      ocppId: 'CHG-DELHI-DC1',
      type: 'DC Fast CCS2',
      status: 'active',
      uptime: 99.5,
      power: 60.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_delhi_ac2',
      stationId: 'dummy_st_delhi',
      ocppId: 'CHG-DELHI-AC2',
      type: 'AC Type 2',
      status: 'active',
      uptime: 98.7,
      power: 11.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_blr_dc1',
      stationId: 'dummy_st_blr',
      ocppId: 'CHG-BLR-DC1',
      type: 'DC Fast CCS2',
      status: 'active',
      uptime: 98.1,
      power: 60.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_blr_ac2',
      stationId: 'dummy_st_blr',
      ocppId: 'CHG-BLR-AC2',
      type: 'AC Type 2',
      status: 'active',
      uptime: 96.7,
      power: 22.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_mum_dc1',
      stationId: 'dummy_st_mum',
      ocppId: 'CHG-MUM-DC1',
      type: 'DC Fast CCS2',
      status: 'active',
      uptime: 94.3,
      power: 120.0
    });

    await insertOrUpdateCharger({
      id: 'dummy_chg_mum_ac2',
      stationId: 'dummy_st_mum',
      ocppId: 'CHG-MUM-AC2',
      type: 'AC Type 2',
      status: 'offline',
      uptime: 84.1,
      power: 22.0
    });

    // Vehicles
    await insertOrUpdateVehicle({
      id: 'dummy_veh_01',
      userId: 'dummy_drv_01',
      ownerName: 'Amit Kumar',
      vehicleNumber: 'HR 26 EB 1111',
      brand: 'Tata',
      vehicleType: '4 Wheeler',
      model: 'Nexon EV',
      chargingType: 'CCS2',
      batteryCapacity: '30 kWh',
      range: 312,
      description: 'Primary commute vehicle',
      status: 'Active'
    });

    await insertOrUpdateVehicle({
      id: 'dummy_veh_02',
      userId: 'dummy_drv_02',
      ownerName: 'Priya Sharma',
      vehicleNumber: 'DL 3C AY 2222',
      brand: 'MG',
      vehicleType: '4 Wheeler',
      model: 'ZS EV',
      chargingType: 'CCS2',
      batteryCapacity: '50.3 kWh',
      range: 461,
      description: 'Family car',
      status: 'Active'
    });

    await insertOrUpdateVehicle({
      id: 'dummy_veh_03',
      userId: 'dummy_drv_03',
      ownerName: 'Rohit Verma',
      vehicleNumber: 'RJ 14 EV 3333',
      brand: 'BYD',
      vehicleType: '4 Wheeler',
      model: 'Atto 3',
      chargingType: 'CCS2',
      batteryCapacity: '60.48 kWh',
      range: 521,
      description: 'Long trip vehicle',
      status: 'Active'
    });

    // Bookings
    await insertOrUpdateBooking({
      id: 'dummy_bk_01',
      userId: 'dummy_drv_01',
      stationId: 'dummy_st_noida',
      chargerId: 'dummy_chg_noida_dc1',
      startTime: past4h,
      endTime: past2h,
      status: 'completed',
      amount: 850.00,
      energy: 34.2
    });

    await insertOrUpdateBooking({
      id: 'dummy_bk_02',
      userId: 'dummy_drv_01',
      stationId: 'dummy_st_blr',
      chargerId: 'dummy_chg_blr_dc1',
      startTime: tomorrow,
      endTime: new Date(tomorrow.getTime() + 3600000),
      status: 'upcoming',
      amount: 750.00,
      energy: 30.0
    });

    await insertOrUpdateBooking({
      id: 'dummy_bk_03',
      userId: 'dummy_drv_02',
      stationId: 'dummy_st_delhi',
      chargerId: 'dummy_chg_delhi_dc1',
      startTime: past1h,
      endTime: now,
      status: 'ongoing',
      amount: 450.00,
      energy: 18.5
    });

    await insertOrUpdateBooking({
      id: 'dummy_bk_04',
      userId: 'dummy_drv_03',
      stationId: 'dummy_st_jaipur',
      chargerId: 'dummy_chg_jaipur_dc1',
      startTime: past2d,
      endTime: new Date(past2d.getTime() + 3600000),
      status: 'cancelled',
      amount: 0.00,
      energy: 0.0
    });

    // Saved Cards
    await insertOrUpdateSavedCard({
      id: 'dummy_card_01',
      userId: 'dummy_drv_01',
      type: 'card',
      brand: 'Visa',
      last4: '1111',
      bankName: 'HDFC Bank',
      cardType: 'Credit',
      holderName: 'Amit Kumar',
      expiryMonth: 12,
      expiryYear: 2028,
      token: 'tok_hdfc_1234',
      upiId: null,
      isDefault: true
    });

    // Top-ups
    await insertOrUpdateWalletTopUp({
      id: 'dummy_tu_01',
      userId: 'dummy_drv_01',
      amount: 1000.00,
      status: 'success',
      paymentMethod: 'card',
      paymentMethodId: 'dummy_card_01',
      paymentMethodLabel: 'Visa •••• 1111',
      upiId: null,
      gatewayRef: 'ref_topup_98127391',
      failureReason: null,
      walletTransactionId: 'dummy_wt_01',
      completedAt: past24h
    });

    await insertOrUpdateWalletTopUp({
      id: 'dummy_tu_02',
      userId: 'dummy_drv_02',
      amount: 500.00,
      status: 'failed',
      paymentMethod: 'upi',
      paymentMethodId: null,
      paymentMethodLabel: null,
      upiId: 'priya@okaxis',
      gatewayRef: 'ref_topup_98127392',
      failureReason: 'User cancelled transaction',
      walletTransactionId: null,
      completedAt: past2h
    });

    // Wallet Transactions
    await insertOrUpdateWalletTransaction({
      id: 'dummy_wt_01',
      userId: 'dummy_drv_01',
      type: 'credit',
      amount: 1000.00,
      description: 'Wallet top-up via Visa •••• 1111',
      reference: 'dummy_tu_01',
      status: 'Success',
      title: 'Added Money',
      category: 'topup'
    });

    await insertOrUpdateWalletTransaction({
      id: 'dummy_wt_02',
      userId: 'dummy_drv_01',
      type: 'debit',
      amount: 850.00,
      description: 'Charging payment Noida Sector 62',
      reference: 'dummy_bk_01',
      status: 'Success',
      title: 'Charging Session',
      category: 'payment'
    });

    // Support Tickets
    await insertOrUpdateSupportTicket({
      id: 'dummy_tk_01',
      userId: 'dummy_drv_02',
      subject: 'Double charged for session',
      category: 'Payment Issue',
      subCategory: 'Double charged',
      stationId: 'dummy_st_delhi',
      chargerId: 'dummy_chg_delhi_dc1',
      transactionId: 'TXN-A1-1002',
      description: 'I was charged twice for my session yesterday. Please refund the extra amount.',
      status: 'open',
      priority: 'medium',
      assignedTo: 'dummy_sup_01',
      messages: [
        { sender: 'driver', message: 'I was charged twice for my session yesterday. Please refund.', timestamp: past24h.toISOString() }
      ]
    });

    await insertOrUpdateSupportTicket({
      id: 'dummy_tk_02',
      userId: 'dummy_drv_01',
      subject: 'Charger connector locked',
      category: 'Charging Issue',
      subCategory: 'Connector not working',
      stationId: 'dummy_st_noida',
      chargerId: 'dummy_chg_noida_dc1',
      transactionId: null,
      description: 'The charger connector is locked and won\'t release. Please help!',
      status: 'in_progress',
      priority: 'high',
      assignedTo: 'dummy_op_01',
      messages: [
        { sender: 'driver', message: 'The charger connector is locked and won\'t release. Please help!', timestamp: past1h.toISOString() },
        { sender: 'operator', message: 'We have initiated a remote command to release the connector. Please check in a minute.', timestamp: now.toISOString() }
      ]
    });

    await insertOrUpdateSupportTicket({
      id: 'dummy_tk_03',
      userId: 'dummy_drv_03',
      subject: 'Unable to book slot',
      category: 'Booking Issue',
      subCategory: 'Unable to book slot',
      stationId: 'dummy_st_jaipur',
      chargerId: null,
      transactionId: null,
      description: 'The app gives a timeout when I try to book Jaipur.',
      status: 'resolved',
      priority: 'low',
      assignedTo: 'dummy_sup_01',
      messages: [
        { sender: 'driver', message: 'The app gives a timeout when I try to book Jaipur.', timestamp: past2d.toISOString() },
        { sender: 'support', message: 'The booking gateway was undergoing maintenance. It is resolved now. Please try again.', timestamp: past24h.toISOString() }
      ]
    });

    // Offers
    await insertOrUpdateOffer({
      id: 'dummy_off_01',
      code: 'FIRST50',
      title: '50% off on your first session',
      discountType: 'percentage',
      value: 50.0,
      maxUses: 100,
      usedCount: 15,
      validFrom: past30d,
      validTo: nextMonth,
      status: 'active'
    });

    await insertOrUpdateOffer({
      id: 'dummy_off_02',
      code: 'HIGHWAY30',
      title: 'Flat ₹300 off on highway chargers',
      discountType: 'flat',
      value: 300.0,
      maxUses: 50,
      usedCount: 5,
      validFrom: past30d,
      validTo: nextMonth,
      status: 'active'
    });

    // Settlements
    await insertOrUpdateSettlement({
      id: 'dummy_set_01',
      ownerId: 'OWN_001',
      amount: 12500.00,
      status: 'paid',
      stationId: 'dummy_st_noida',
      period: '01 Jun - 07 Jun 2026'
    });

    await insertOrUpdateSettlement({
      id: 'dummy_set_02',
      ownerId: 'dummy_own_02',
      amount: 15400.00,
      status: 'pending',
      stationId: 'dummy_st_jaipur',
      period: '08 Jun - 14 Jun 2026'
    });

    // Refunds
    await insertOrUpdateRefund({
      id: 'dummy_rf_01',
      userId: 'dummy_drv_03',
      bookingId: 'dummy_bk_04',
      amount: 200.00,
      status: 'Approved',
      reason: 'Cancellation refund',
      notes: 'Refunded to user wallet because session cancelled before slot time.'
    });

    // Notifications
    await insertOrUpdateNotification({
      id: 'dummy_nt_01',
      type: 'promo',
      title: 'Monsoon Special Offer',
      message: 'Get 20% cashback on fast charging sessions along expressways this weekend!',
      targetRole: 'EV_USER',
      status: 'sent',
      sentAt: past4h
    });

    // EV Notifications
    await insertOrUpdateEvNotification({
      id: 'dummy_evn_01',
      userId: 'dummy_drv_01',
      type: 'booking_confirm',
      title: 'Booking Confirmed!',
      message: 'Your slot tomorrow 10:00 at Bengaluru Tech Park is confirmed.',
      isRead: false,
      actionLabel: 'View Booking',
      actionRef: 'dummy_bk_02'
    });

    // Ratings
    await insertOrUpdateRating({
      id: 'dummy_rt_01',
      userId: 'dummy_drv_01',
      stationId: 'dummy_st_noida',
      bookingId: 'dummy_bk_01',
      rating: 5,
      comment: 'Excellent speed, clean lounge and nice staff!',
      userName: 'Amit Kumar',
      userAvatar: 'AK',
      likes: 4,
      dislikes: 0,
      verified: true
    });

    // Favourites
    await insertOrUpdateFavourite('dummy_fav_01', 'dummy_drv_01', 'dummy_st_noida');

    // Invoices
    await insertOrUpdateInvoice({
      id: 'dummy_inv_01',
      invoiceNumber: 'INV-2026-0001',
      bookingId: 'dummy_bk_01',
      userId: 'dummy_drv_01',
      stationId: 'dummy_st_noida',
      businessName: 'Jakhar Powerpoint Corp',
      clientName: 'Amit Kumar',
      companyLogo: null,
      items: [
        { desc: 'Energy Drawn (34.2 kWh)', rate: 20.00, amount: 684.00 },
        { desc: 'Convenience Fee', rate: 36.34, amount: 36.34 }
      ],
      subTotal: 720.34,
      gstAmount: 129.66,
      gstPercent: 18,
      totalAmount: 850.00,
      currency: 'INR',
      status: 'issued',
      issuedAt: past2h
    });

    // ==========================================
    // SEED STATION OWNER SPECIFIC DASHBOARD
    // ==========================================

    console.log('Seeding station owner dashboard tables...');

    // 1. StationOwnerRequests
    const selectReqQuery = 'SELECT id FROM "StationOwnerRequests" WHERE "ownerId" = $1 AND "name" = $2';
    const reqRes = await client.query(selectReqQuery, ['dummy_own_02', 'Highway Oasis Phase 2']);
    if (reqRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "StationOwnerRequests" (
          "ownerId", "name", "stationType", "businessType", "ownershipType", "contactPersonName",
          "mobileNumber", "emailAddress", "addressLine1", "city", "state", "pinCode", "status", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      `, [
        'dummy_own_02', 'Highway Oasis Phase 2', 'Public', 'Retail', 'Owned', 'Rajesh Patel',
        '9812345678', 'stationowner2@jakhar.com', 'NH-48 Mile 122', 'Jaipur', 'Rajasthan', '302001', 'Pending', now, now
      ]);
    }

    // 2. StationOwnerChargerRequests
    const selectChgReqQuery = 'SELECT id FROM "StationOwnerChargerRequests" WHERE "ownerId" = $1 AND "serialNumber" = $2';
    const chgReqRes = await client.query(selectChgReqQuery, ['dummy_own_02', 'SN-DELTA-87612']);
    if (chgReqRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "StationOwnerChargerRequests" (
          "ownerId", "stationId", "chargerType", "connectorType", "manufacturer", "modelName",
          "serialNumber", "numGuns", "capacity", "maxCurrent", "connectivityType", "status", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      `, [
        'dummy_own_02', jaipurLocId, 'DC Fast', 'CCS2', 'Delta', 'Delta DC 120', 'SN-DELTA-87612', 2, '120kW', '200A', '4G', 'Pending', now, now
      ]);
    }

    // 3. Bookings
    const selectSoBkQuery = 'SELECT id FROM "Bookings" WHERE id = $1';
    const soBkRes = await client.query(selectSoBkQuery, ['BK-90220']);
    if (soBkRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "Bookings" (
          "id", "ownerId", "stationId", "customerName", "customerPhone", "customerEmail",
          "vehicleModel", "vehiclePlate", "slotDate", "slotTime",
          "chargingType", "amount", "status", "transactionId", "paymentMethod", "paymentStatus",
          "userId", "chargerId", "startTime", "endTime", "energy", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
      `, [
        'BK-90220', 'dummy_own_02', String(jaipurLocId), 'Rohit Verma', '+91 99999 33333', 'rohit.verma@gmail.com',
        'BYD Atto 3', 'RJ 14 EV 3333', '2026-06-20', '10:00 - 11:30',
        'DC Fast Charging', 1250.00, 'completed', 'TXN-9022001', 'Wallet', 'Paid',
        'dummy_drv_01', 'CHG-JAIPUR-DC2', new Date('2026-06-20T10:00:00Z'), new Date('2026-06-20T11:30:00Z'), 45.0, 1, now, now
      ]);
    }

    // 4. Settlements
    const selectSoSetQuery = 'SELECT id FROM "Settlements" WHERE id = $1';
    const soSetRes = await client.query(selectSoSetQuery, ['SET-003']);
    if (soSetRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "Settlements" (
          "id", "ownerId", "stationId", "period", "grossRevenue", "platformCommission", "netPayable",
          "commissionRate", "status", "amount", "tenantId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `, [
        'SET-003', 'dummy_own_02', String(jaipurLocId), '15 Jun - 21 Jun 2026', 154000.00, 15400.00, 138600.00, '10%', 'pending', 138600.00, 1, now, now
      ]);
    }

    // 5. SupportTickets (for Station Owner)
    const selectSoTkQuery = 'SELECT id FROM "SupportTickets" WHERE "userId" = $1 AND "description" = $2';
    const soTkRes = await client.query(selectSoTkQuery, ['dummy_own_02', 'Jaipur station DC charger handle damaged by user. Need urgent replacement.']);
    if (soTkRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "SupportTickets" (
          "id", "userId", "category", "priority", "stationId", "description", "status", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        'SO-TK-001', 'dummy_own_02', 'Infrastructure Issue', 'high', String(jaipurLocId), 'Jaipur station DC charger handle damaged by user. Need urgent replacement.', 'open', now, now
      ]);
    }

    // 6. EvNotifications (for Station Owner)
    const selectSoNfQuery = 'SELECT id FROM "EvNotifications" WHERE "userId" = $1 AND "title" = $2';
    const soNfRes = await client.query(selectSoNfQuery, ['dummy_own_02', 'Phase Voltage Alarm']);
    if (soNfRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "EvNotifications" (
          "id", "userId", "title", "message", "type", "isRead", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        'SO-NT-001', 'dummy_own_02', 'Phase Voltage Alarm', 'Grid voltage drop detected at Jaipur Highway Oasis. Charging speeds may be restricted.', 'warning', false, now, now
      ]);
    }

    // ==========================================
    // SEED TECHNICIAN SPECIFIC WORKFLOW
    // ==========================================

    console.log('Seeding technician workflow tables...');

    // 1. TechnicianFaults
    const selectTfQuery = 'SELECT id FROM "TechnicianFaults" WHERE id = $1';
    const tfRes = await client.query(selectTfQuery, ['FLT-8823']);
    if (tfRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "TechnicianFaults" (
          "id", "chargerId", "stationId", "technicianId", "errorCode", "priority", "status", "reportedAt", "description", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `, [
        'FLT-8823', 'CHG-JAIPUR-DC2', jaipurLocId, 'dummy_tec_02', 'E-205 UNDER_VOLTAGE', 'HIGH', 'In Progress', past24h,
        'Input line voltage below lower limit. Charger operating at reduced capacity.', now, now
      ]);
    }

    // 2. TechnicianInspectionChecklists
    const selectCheckQuery = 'SELECT id FROM "TechnicianInspectionChecklists" WHERE "faultId" = $1';
    const checkRes = await client.query(selectCheckQuery, ['FLT-8823']);
    if (checkRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "TechnicianInspectionChecklists" (
          "faultId", "technicianId", "items", "technicianRemarks", "photos", "completedAt", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        'FLT-8823', 'dummy_tec_02',
        JSON.stringify([
          { name: 'Check input voltage lines', checked: true },
          { name: 'Tighten busbar connections', checked: true },
          { name: 'Verify phase load limits', checked: false }
        ]),
        'Input voltage fluctuates between 360V and 390V. Grid transformer issue suspected.',
        JSON.stringify(['/images/check_volts.jpg']), past2h, now, now
      ]);
    }

    // 3. TechnicianServiceReports
    const selectTsrQuery = 'SELECT id FROM "TechnicianServiceReports" WHERE id = $1';
    const tsrRes = await client.query(selectTsrQuery, ['TSR-9081']);
    if (tsrRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "TechnicianServiceReports" (
          "id", "faultId", "stationId", "chargerId", "issue", "resolution", "partsReplaced", "notes",
          "beforePhotos", "afterPhotos", "responseTime", "repairTime", "downtime", "slaStatus", "jobRating", "customerFeedback", "timeline", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      `, [
        'TSR-9081', 'FLT-8823', jaipurLocId, 'CHG-JAIPUR-DC2',
        'Charger shutting down due to phase voltage imbalance.',
        'Balanced phase loads on the main distribution panel and replaced one slightly worn AC contactor.',
        '50A AC Contactor', 'Recommend installing a voltage stabilizer if fluctuations persist.',
        JSON.stringify(['/images/before_contactor.jpg']), JSON.stringify(['/images/after_contactor.jpg']),
        '2 hours', '45 minutes', '3 hours', 'Met', 5, 'Quick resolution, working fine now.',
        JSON.stringify([{ status: 'assigned', time: past24h.toISOString() }, { status: 'fixed', time: past2h.toISOString() }]),
        past2h, now
      ]);
    }

    // 4. TechnicianInventoryRequests
    const selectIrQuery = 'SELECT id FROM "TechnicianInventoryRequests" WHERE "technicianId" = $1 AND "reason" = $2';
    const irRes = await client.query(selectIrQuery, ['dummy_tec_02', 'Jaipur station DC charger handle damaged by user.']);
    if (irRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "TechnicianInventoryRequests" (
          "partName", "quantity", "priority", "reason", "technicianId", "status", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        'CCS2 Plug Handle', 2, 'HIGH', 'Jaipur station DC charger handle damaged by user.', 'dummy_tec_02', 'Approved', now, now
      ]);
    }

    // 5. TechnicianInventoryUsages
    const selectIuQuery = 'SELECT id FROM "TechnicianInventoryUsages" WHERE "ticketId" = $1 AND "partName" = $2';
    const iuRes = await client.query(selectIuQuery, ['TSR-9081', '50A AC Contactor']);
    if (iuRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "TechnicianInventoryUsages" (
          "partName", "quantityUsed", "ticketId", "notes", "technicianId", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        '50A AC Contactor', 1, 'TSR-9081', 'Used for contactor replacement in service report.', 'dummy_tec_02', now, now
      ]);
    }

    // 6. SupportTickets (for Technician)
    const selectTstQuery = 'SELECT id FROM "SupportTickets" WHERE "userId" = $1 AND "description" = $2';
    const tstRes = await client.query(selectTstQuery, ['dummy_tec_02', 'My insulation tester is showing error. Need a replacement calibration certificate or new tester.']);
    if (tstRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "SupportTickets" (
          "id", "userId", "category", "priority", "description", "status", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        'TECH-TK-001', 'dummy_tec_02', 'Tool replacement', 'medium', 'My insulation tester is showing error. Need a replacement calibration certificate or new tester.', 'open', now, now
      ]);
    }

    // 7. EvNotifications (for Technician)
    const selectTnQuery = 'SELECT id FROM "EvNotifications" WHERE "userId" = $1 AND "title" = $2';
    const tnRes = await client.query(selectTnQuery, ['dummy_tec_02', 'New Critical Fault Assigned']);
    if (tnRes.rows.length === 0) {
      await client.query(`
        INSERT INTO "EvNotifications" (
          "id", "userId", "title", "message", "type", "isRead", "createdAt", "updatedAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        'TECH-NT-001', 'dummy_tec_02', 'New Critical Fault Assigned', 'You have been assigned to critical fault FLT-8823 at Jaipur Highway Oasis.', 'alert', false, now, now
      ]);
    }

    console.log('SEED SCRIPT COMPLETED SUCCESSFULLY WITH NO CONSTRAINTS VIOLATED!');
  } catch (err) {
    console.error('Error during seeding:', err);
    throw err;
  } finally {
    await client.end();
  }
}

seed();
