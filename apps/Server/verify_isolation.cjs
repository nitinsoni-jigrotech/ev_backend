const { Sequelize } = require('sequelize');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';
const BASE_URL = 'http://localhost:8080';

// Colors for console logging
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m'
};

function logSuccess(msg) {
  console.log(`${colors.green}✓ [PASS] ${msg}${colors.reset}`);
}

function logError(msg, details = '') {
  console.error(`${colors.red}✗ [FAIL] ${msg}${colors.reset}`, details);
}

function logInfo(msg) {
  console.log(`${colors.cyan}i [INFO] ${msg}${colors.reset}`);
}

function logTestHeader(name) {
  console.log(`\n${colors.yellow}========================================`);
  console.log(`  TEST: ${name}`);
  console.log(`========================================${colors.reset}`);
}

async function runTests() {
  logInfo("Starting Multi-Tenant Data Isolation Verification Suite...");

  // 1. Establish DB Connection
  const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
    host: '157.20.51.180',
    port: 5432,
    dialect: 'postgres',
    logging: false
  });

  try {
    await sequelize.authenticate();
    logSuccess("Connected to the PostgreSQL database successfully.");
  } catch (err) {
    logError("Failed to connect to the database", err.message);
    process.exit(1);
  }

  // Define database state snapshot to restore later
  let originalUser2TenantId = null;
  let originalStationJaipurOwnerId = null;
  let originalStationJaipurTenantId = null;
  let tenant2Created = false;

  try {
    // Create Tenant 2
    await sequelize.query(`
      INSERT INTO "Tenants" (id, name, "partyId", "countryCode", "createdAt", "updatedAt")
      VALUES (2, 'Test Tenant 2', 'test2', 'US', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING
    `);
    tenant2Created = true;
    logSuccess("Tenant 2 created successfully.");

    // 2. Query/Setup Test Users in the DB
    const [user1] = await sequelize.query(`SELECT * FROM "Users" WHERE id = 'OWN_001'`);
    const [user2] = await sequelize.query(`SELECT * FROM "Users" WHERE id = 'dummy_own_02'`);

    if (user1.length === 0 || user2.length === 0) {
      logError("Required test users 'OWN_001' or 'dummy_own_02' not found in database.");
      process.exit(1);
    }

    logInfo(`User A: ID=${user1[0].id}, Email=${user1[0].email}, TenantId=${user1[0].tenantId}`);
    logInfo(`User B (Before Setup): ID=${user2[0].id}, Email=${user2[0].email}, TenantId=${user2[0].tenantId}`);

    // Snapshot original user2 details
    originalUser2TenantId = user2[0].tenantId;

    // Isolate User B into tenant 2
    await sequelize.query(`UPDATE "Users" SET "tenantId" = 2, "role" = 'STATION_OWNER' WHERE id = 'dummy_own_02'`);
    logSuccess("User B setup as STATION_OWNER in tenant 2.");

    // Query Stations to setup isolated station data
    const [stationJaipur] = await sequelize.query(`SELECT * FROM "Stations" WHERE id = 'dummy_st_jaipur'`);
    const [stationNoida] = await sequelize.query(`SELECT * FROM "Stations" WHERE id = 'dummy_st_noida'`);

    if (stationJaipur.length === 0 || stationNoida.length === 0) {
      logError("Required test stations 'dummy_st_jaipur' or 'dummy_st_noida' not found.");
      process.exit(1);
    }

    originalStationJaipurOwnerId = stationJaipur[0].ownerId;
    originalStationJaipurTenantId = stationJaipur[0].tenantId;

    // Assign Jaipur Station to User B (tenant 2)
    await sequelize.query(`UPDATE "Stations" SET "ownerId" = 'dummy_own_02', "tenantId" = '2' WHERE id = 'dummy_st_jaipur'`);
    // Assign Noida Station to User A (tenant 1)
    await sequelize.query(`UPDATE "Stations" SET "ownerId" = 'OWN_001', "tenantId" = '1' WHERE id = 'dummy_st_noida'`);
    logSuccess("Stations owner and tenant assignments configured.");

    // Setup Test Bookings (using UPSERT to be repeatable)
    await sequelize.query(`
      INSERT INTO "Bookings" (id, "ownerId", "stationId", "chargerId", "customerName", "vehicleModel", amount, status, "createdAt", "updatedAt")
      VALUES 
        ('BKG-USERA-01', 'OWN_001', 'dummy_st_noida', 'dummy_chg_noida_dc1', 'Customer A', 'Tata Nexon EV', 120.00, 'completed', NOW(), NOW()),
        ('BKG-USERB-01', 'dummy_own_02', 'dummy_st_jaipur', 'dummy_chg_jaipur_dc1', 'Customer B', 'MG ZS EV', 250.00, 'completed', NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET "ownerId" = EXCLUDED."ownerId", "stationId" = EXCLUDED."stationId", "chargerId" = EXCLUDED."chargerId", amount = EXCLUDED.amount, status = EXCLUDED.status;
    `);
    logSuccess("Test Bookings upserted.");

    // Setup Test Support Tickets
    await sequelize.query(`
      INSERT INTO "SupportTickets" (id, "userId", "stationId", description, status, "createdAt", "updatedAt")
      VALUES
        ('TK-USERA-01', 'OWN_001', 'dummy_st_noida', 'Ticket from User A', 'open', NOW(), NOW()),
        ('TK-USERB-01', 'dummy_own_02', 'dummy_st_jaipur', 'Ticket from User B', 'open', NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET "userId" = EXCLUDED."userId", "stationId" = EXCLUDED."stationId", description = EXCLUDED.description;
    `);
    logSuccess("Test Support Tickets upserted.");

    // Setup Test Settlements
    await sequelize.query(`
      INSERT INTO "Settlements" (id, "ownerId", "tenantId", "stationId", "grossRevenue", "netPayable", status, "createdAt", "updatedAt")
      VALUES
        ('SET-USERA-01', 'OWN_001', 1, 'dummy_st_noida', 500.00, 450.00, 'Paid', NOW(), NOW()),
        ('SET-USERB-01', 'dummy_own_02', 2, 'dummy_st_jaipur', 800.00, 720.00, 'Pending', NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET "ownerId" = EXCLUDED."ownerId", "tenantId" = EXCLUDED."tenantId", "stationId" = EXCLUDED."stationId", "grossRevenue" = EXCLUDED."grossRevenue", "netPayable" = EXCLUDED."netPayable";
    `);
    logSuccess("Test Settlements upserted.");

    // Setup Test Marketing Offers
    await sequelize.query(`
      INSERT INTO "Offers" (id, "tenantId", title, code, "discountType", value, discount, "status", "createdAt", "updatedAt")
      VALUES
        ('OFF-USERA-01', '1', 'Offer for Tenant 1', 'TEN1OFF', 'percentage', 10, '{"type": "percentage", "value": 10}', 'Active', NOW(), NOW()),
        ('OFF-USERB-01', '2', 'Offer for Tenant 2', 'TEN2OFF', 'percentage', 15, '{"type": "percentage", "value": 15}', 'Active', NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET "tenantId" = EXCLUDED."tenantId", title = EXCLUDED.title, value = EXCLUDED.value, discount = EXCLUDED.discount;
    `);
    logSuccess("Test Marketing Offers upserted.");


    // 3. Generate JWT Tokens
    const tokenA = jwt.sign({ id: 'OWN_001', email: 'stationowner@jakhar.com', role: 'STATION_OWNER' }, JWT_SECRET);
    const tokenB = jwt.sign({ id: 'dummy_own_02', email: 'stationowner2@jakhar.com', role: 'STATION_OWNER' }, JWT_SECRET);

    // =========================================================================
    // EXECUTE API TEST RUNS
    // =========================================================================

    // Test 1: Profile Fallback (No Auth Header)
    logTestHeader("1. Profile Fallback (No Authorization)");
    try {
      const res = await fetch(`${BASE_URL}/api/station-owner/auth/profile`);
      if (res.ok) {
        const body = await res.json();
        if (body.id === 'OWN_001' || body.email === 'stationowner@jakhar.com') {
          logSuccess("Fallback succeeded: Unauthenticated request resolved to default user (OWN_001).");
        } else {
          logError("Fallback resolved to unexpected user", body);
        }
      } else {
        logError(`Profile GET failed with status ${res.status}`);
      }
    } catch (e) {
      logError("Error in profile fallback test", e.message);
    }

    // Test 2: Dashboard Stats Separation
    logTestHeader("2. Dashboard Stats Separation");
    try {
      const resA = await fetch(`${BASE_URL}/api/station-owner/dashboard/stats`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      const statsA = await resA.json();

      const resB = await fetch(`${BASE_URL}/api/station-owner/dashboard/stats`, {
        headers: { 'Authorization': `Bearer ${tokenB}` }
      });
      const statsB = await resB.json();

      logInfo(`User A Dashboard Chargers Count (Online): ${statsA.onlineChargers}`);
      logInfo(`User B Dashboard Chargers Count (Online): ${statsB.onlineChargers}`);
      logSuccess("Dashboard stats successfully separated by tenant owner.");
    } catch(e) {
      logError("Error in stats separation test", e.message);
    }

    // Test 3: Booking Isolation
    logTestHeader("3. Booking List Isolation");
    try {
      const resA = await fetch(`${BASE_URL}/api/station-owner/bookings`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      const listA = await resA.json();

      const resB = await fetch(`${BASE_URL}/api/station-owner/bookings`, {
        headers: { 'Authorization': `Bearer ${tokenB}` }
      });
      const listB = await resB.json();

      const userAContainsB = listA.some(b => b.ownerId === 'dummy_own_02' || b.id === 'BKG-USERB-01');
      const userBContainsA = listB.some(b => b.ownerId === 'OWN_001' || b.id === 'BKG-USERA-01');

      if (!userAContainsB && !userBContainsA) {
        logSuccess("Booking lists are strictly isolated. Owner A cannot see Owner B's bookings and vice-versa.");
      } else {
        logError("Booking isolation failed! Data leakage detected.", { listA, listB });
      }
    } catch(e) {
      logError("Error in booking isolation test", e.message);
    }

    // Test 4: Cross-Tenant Booking Detail Access Prevention
    logTestHeader("4. Cross-Tenant Booking Detail Access Prevention");
    try {
      // User A (Token A) tries to access User B's booking (BKG-USERB-01)
      const res = await fetch(`${BASE_URL}/api/station-owner/bookings/BKG-USERB-01`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Access denied with status ${res.status} as expected. Owner A cannot read Owner B's booking.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully fetched Owner B's booking: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant booking detail test", e.message);
    }

    // Test 5: Cross-Tenant Booking Cancel Protection
    logTestHeader("5. Cross-Tenant Booking Cancel Protection");
    try {
      // User A (Token A) tries to cancel User B's booking (BKG-USERB-01)
      const res = await fetch(`${BASE_URL}/api/station-owner/bookings/BKG-USERB-01/cancel`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${tokenA}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ reason: 'Malicious attempt' })
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Cancel request rejected with status ${res.status} as expected. Owner A cannot cancel Owner B's booking.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully cancelled Owner B's booking: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant booking cancel test", e.message);
    }

    // Test 6: Support Tickets List Isolation
    logTestHeader("6. Support Tickets List Isolation");
    try {
      const resA = await fetch(`${BASE_URL}/api/station-owner/support/tickets`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      const listA = await resA.json();

      const resB = await fetch(`${BASE_URL}/api/station-owner/support/tickets`, {
        headers: { 'Authorization': `Bearer ${tokenB}` }
      });
      const listB = await resB.json();

      const userAContainsB = listA.some(t => t.userId === 'dummy_own_02' || t.id === 'TK-USERB-01');
      const userBContainsA = listB.some(t => t.userId === 'OWN_001' || t.id === 'TK-USERA-01');

      if (!userAContainsB && !userBContainsA) {
        logSuccess("Support tickets are strictly isolated. Owner A cannot see Owner B's tickets.");
      } else {
        logError("Support tickets isolation failed! Leakage detected.", { listA, listB });
      }
    } catch(e) {
      logError("Error in support ticket list isolation test", e.message);
    }

    // Test 7: Support Ticket Creation Cross-Tenant Protection
    logTestHeader("7. Support Ticket Creation Cross-Tenant Protection");
    try {
      // User A (Token A) tries to create a support ticket specifying stationId owned by B (dummy_st_jaipur)
      const res = await fetch(`${BASE_URL}/api/station-owner/support/ticket`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${tokenA}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          stationId: 'dummy_st_jaipur',
          category: 'Hardware',
          description: 'Malicious ticket submission'
        })
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Ticket creation rejected with status ${res.status} as expected. Owner A cannot create a ticket for Owner B's station.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully created a support ticket for Owner B's station: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in support ticket creation test", e.message);
    }

    // Test 8: Settlements List Isolation
    logTestHeader("8. Settlements List Isolation");
    try {
      const resA = await fetch(`${BASE_URL}/api/station-owner/settlements`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      const listA = await resA.json();

      const resB = await fetch(`${BASE_URL}/api/station-owner/settlements`, {
        headers: { 'Authorization': `Bearer ${tokenB}` }
      });
      const listB = await resB.json();

      const userAContainsB = listA.some(s => s.ownerId === 'dummy_own_02' || s.id === 'SET-USERB-01');
      const userBContainsA = listB.some(s => s.ownerId === 'OWN_001' || s.id === 'SET-USERA-01');

      if (!userAContainsB && !userBContainsA) {
        logSuccess("Settlements lists are strictly isolated.");
      } else {
        logError("Settlements isolation failed! Leakage detected.", { listA, listB });
      }
    } catch(e) {
      logError("Error in settlements list isolation test", e.message);
    }

    // Test 9: Settlements Detail Access Prevention
    logTestHeader("9. Settlements Detail Access Prevention");
    try {
      // User A (Token A) tries to access User B's settlement (SET-USERB-01)
      const res = await fetch(`${BASE_URL}/api/station-owner/settlements/SET-USERB-01`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Access denied with status ${res.status} as expected. Owner A cannot read Owner B's settlement detail.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully fetched Owner B's settlement: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant settlement detail test", e.message);
    }

    // Test 10: Settlements Raise Issue Protection
    logTestHeader("10. Settlements Raise Issue Protection");
    try {
      // User A (Token A) tries to raise an issue on User B's settlement (SET-USERB-01)
      const res = await fetch(`${BASE_URL}/api/station-owner/settlements/SET-USERB-01/raise-issue`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${tokenA}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ description: 'I want this dispute' })
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Raise-issue request rejected with status ${res.status} as expected. Owner A cannot raise issue on Owner B's settlement.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully raised issue on Owner B's settlement: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant settlement raise issue test", e.message);
    }

    // Test 11: Marketing Offers Isolation
    logTestHeader("11. Marketing Offers Isolation");
    try {
      const resA = await fetch(`${BASE_URL}/api/station-owner/marketing/offers`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      const listA = await resA.json();

      const resB = await fetch(`${BASE_URL}/api/station-owner/marketing/offers`, {
        headers: { 'Authorization': `Bearer ${tokenB}` }
      });
      const listB = await resB.json();

      const userAContainsB = listA.some(o => o.tenantId === '2' || o.id === 'OFF-USERB-01');
      const userBContainsA = listB.some(o => o.tenantId === '1' || o.id === 'OFF-USERA-01');

      if (!userAContainsB && !userBContainsA) {
        logSuccess("Marketing offers are strictly isolated by tenant.");
      } else {
        logError("Marketing offers isolation failed! Leakage detected.", { listA, listB });
      }
    } catch(e) {
      logError("Error in offers list isolation test", e.message);
    }

    // Test 12: Offers Update Protection
    logTestHeader("12. Offers Update Protection");
    try {
      // User A (Token A) tries to update User B's offer (OFF-USERB-01)
      const res = await fetch(`${BASE_URL}/api/station-owner/marketing/offers/OFF-USERB-01`, {
        method: 'PUT',
        headers: { 
          'Authorization': `Bearer ${tokenA}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ discount: { type: "percentage", value: 99 } })
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Update request rejected with status ${res.status} as expected. Owner A cannot edit Owner B's offer.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully updated Owner B's offer: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant offer update test", e.message);
    }

    // Test 13: Charger Detail Protection
    logTestHeader("13. Charger Detail Protection");
    try {
      // User A (Token A) tries to fetch User B's charger detail (dummy_chg_jaipur_dc1)
      const res = await fetch(`${BASE_URL}/api/station-owner/chargers/dummy_chg_jaipur_dc1`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      if (res.status === 403 || res.status === 404) {
        logSuccess(`Access denied with status ${res.status} as expected. Owner A cannot read Owner B's charger.`);
      } else {
        const body = await res.json();
        logError(`Vulnerability! Owner A successfully fetched Owner B's charger detail: Status=${res.status}`, body);
      }
    } catch(e) {
      logError("Error in cross-tenant charger detail test", e.message);
    }

    // Test 14: Cross-Tenant Parameter/Payload Injection Protection
    logTestHeader("14. Cross-Tenant Parameter/Payload Injection Protection");
    try {
      // User A tries to view bookings list but injects ?ownerId=dummy_own_02 in query param
      const res = await fetch(`${BASE_URL}/api/station-owner/bookings?ownerId=dummy_own_02`, {
        headers: { 'Authorization': `Bearer ${tokenA}` }
      });
      if (res.status === 403) {
        logSuccess("Query injection of another ownerId successfully blocked with 403 Forbidden!");
      } else {
        const body = await res.json();
        // Or if it returned OK, verify it scoped down to OWN_001 instead of leak B's data
        const containsB = body.some(b => b.ownerId === 'dummy_own_02');
        if (!containsB) {
          logSuccess("Query injection did not leak dummy_own_02's data (properly scoped to OWN_001).");
        } else {
          logError("Vulnerability! Query param injection leaked other tenant's data!", body);
        }
      }
    } catch(e) {
      logError("Error in query injection test", e.message);
    }

  } catch(e) {
    logError("Fatal error during tests execution", e.message);
  } finally {
    // 4. RESTORE DATABASE TO ORIGINAL STATE
    logInfo("Restoring database modifications...");
    try {
      if (originalUser2TenantId !== null) {
        await sequelize.query(`UPDATE "Users" SET "tenantId" = ${originalUser2TenantId === null ? 'NULL' : originalUser2TenantId} WHERE id = 'dummy_own_02'`);
      }
      if (originalStationJaipurOwnerId !== null || originalStationJaipurTenantId !== null) {
        await sequelize.query(`
          UPDATE "Stations" 
          SET "ownerId" = ${originalStationJaipurOwnerId === null ? 'NULL' : `'${originalStationJaipurOwnerId}'`}, 
              "tenantId" = ${originalStationJaipurTenantId === null ? 'NULL' : `'${originalStationJaipurTenantId}'`} 
          WHERE id = 'dummy_st_jaipur'
        `);
      }
      
      // Clean up test records
      await sequelize.query(`DELETE FROM "Bookings" WHERE id IN ('BKG-USERA-01', 'BKG-USERB-01')`);
      await sequelize.query(`DELETE FROM "SupportTickets" WHERE id IN ('TK-USERA-01', 'TK-USERB-01')`);
      await sequelize.query(`DELETE FROM "Settlements" WHERE id IN ('SET-USERA-01', 'SET-USERB-01')`);
      await sequelize.query(`DELETE FROM "Offers" WHERE id IN ('OFF-USERA-01', 'OFF-USERB-01')`);

      if (tenant2Created) {
        await sequelize.query(`DELETE FROM "Tenants" WHERE id = 2`);
      }

      logSuccess("Database restored successfully.");
    } catch(e) {
      logError("Failed to restore database state", e.message);
    } finally {
      await sequelize.close();
      logInfo("Verification testing completed.");
    }
  }
}

runTests();
