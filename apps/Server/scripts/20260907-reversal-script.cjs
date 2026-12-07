#!/usr/bin/env node
/**
 * REVERSAL SCRIPT — Bug#BOOKING-FIFO-2026-09
 * ===========================================
 * One-time, idempotent script that reverses the wrongful wallet debits caused
 * by the station-level FIFO booking lookup bug.
 *
 * What happened:
 *   5 short CHG-03 ad-hoc OCPP sessions (EmergencyStop / HardReset) hit the
 *   finalize path without a bound booking. The FIFO fallback picked the 5
 *   oldest "pending-final-reading" bookings from a different charger (CHG-04)
 *   that were already status=completed/paymentStatus=refunded from 14 days ago,
 *   and re-debited the wallet owners for energy they never consumed.
 *
 * Usage:
 *   node 20260907-reversal-script.cjs            # dry-run (default)
 *   node 20260907-reversal-script.cjs --apply    # actual reversal
 *   node 20260907-reversal-script.cjs --status   # show current state
 *
 * Safety:
 *   - checks `reversed=true` before every credit — idempotent, safe to re-run
 *   - wraps each booking in a DB transaction with ROLLBACK on error
 *   - does NOT touch any booking not explicitly in AFFECTED_BOOKINGS
 */

'use strict';

const { Sequelize, DataTypes, Op } = require('sequelize');
const crypto = require('crypto');

// ── Config ─────────────────────────────────────────────────────────────────
const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'citrine',
  username: process.env.DB_USER || 'citrine',
  password: process.env.DB_PASS || 'citrine',
  dialect: 'postgres',
  logging: false,
};

const DRY_RUN = !process.argv.includes('--apply');
const STATUS_ONLY = process.argv.includes('--status');
const BUG_ID = 'BOOKING-FIFO-2026-09';

// ── Affected bookings + expected reversal amounts ───────────────────────────
// These are the 5 CHG-04 bookings wrongly re-debited by CHG-03 sessions.
// Amounts are the EXACT wrong debits to credit back.
const AFFECTED_BOOKINGS = [
  {
    id: 'a48d57d3-d6ba-4700-8eab-31f5ea6266e4',
    wrongDebit: 80.17,
    originalEnergy: 0,   // No real usage — CHG-04 session was already settled 14d ago
    originalActualAmount: 0,
  },
  {
    id: 'ce15e3e7-cb71-4503-84fd-0b52a39f6a07',
    wrongDebit: 91.21,
    originalEnergy: 0,
    originalActualAmount: 0,
  },
  {
    id: 'd45e9a6a-1a6e-42f9-b33f-1fe829f6b6e8',
    wrongDebit: 116.28,
    originalEnergy: 0,
    originalActualAmount: 0,
  },
  {
    id: '1834cf43-b3e1-4d9e-8bb8-660589234bd6',
    wrongDebit: 45.12,
    originalEnergy: 0,
    originalActualAmount: 0,
  },
  {
    id: '87c58bd2-c747-4e5a-8ef6-af3cef8f442d',
    wrongDebit: 68.91,
    originalEnergy: 0,
    originalActualAmount: 0,
  },
];

const TOTAL_TO_CREDIT = AFFECTED_BOOKINGS.reduce((s, b) => s + b.wrongDebit, 0);

// ── CHG-03 orphaned transactions for manual review ──────────────────────────
// These never got billed correctly. Their idTags (owners) need to be manually
// identified and billed if applicable.
const ORPHANED_CHG03_SESSIONS = [
  { idTag: 'USR_45fbb62d4f914ab', note: 'EmergencyStop session on CHG-03 — never billed' },
  { idTag: 'USR_0d6635bb2920422', note: 'HardReset session on CHG-03 — never billed' },
];

// ── Main ────────────────────────────────────────────────────────────────────
async function main() {
  const sequelize = new Sequelize(
    DB_CONFIG.database,
    DB_CONFIG.username,
    DB_CONFIG.password,
    { host: DB_CONFIG.host, port: DB_CONFIG.port, dialect: DB_CONFIG.dialect, logging: DB_CONFIG.logging }
  );

  try {
    await sequelize.authenticate();
    console.log('✅ DB connected\n');
  } catch (err) {
    console.error('❌ DB connection failed:', err.message);
    process.exit(1);
  }

  if (STATUS_ONLY) {
    await printStatus(sequelize);
    await sequelize.close();
    return;
  }

  console.log('='.repeat(70));
  console.log(`REVERSAL SCRIPT — Bug#${BUG_ID}`);
  console.log(`Mode: ${DRY_RUN ? '⚠️  DRY RUN (no DB changes)' : '🔴 APPLY (real changes)'}`);
  console.log(`Total to credit: ₹${TOTAL_TO_CREDIT.toFixed(2)} across ${AFFECTED_BOOKINGS.length} bookings`);
  console.log('='.repeat(70) + '\n');

  let successCount = 0;
  let skipCount = 0;
  let errorCount = 0;

  for (const entry of AFFECTED_BOOKINGS) {
    console.log(`\n--- Booking: ${entry.id} ---`);

    // Fetch current booking state
    const [bookings] = await sequelize.query(
      `SELECT id, "userId", status, "paymentStatus", energy, "actualAmount",
              "refundedAmount", "reversed", "finalMeterReceived", "amountReserved"
       FROM "Bookings" WHERE id = :id LIMIT 1`,
      { replacements: { id: entry.id }, type: 'SELECT' }
    );

    if (!bookings || bookings.length === 0) {
      console.error(`  ❌ Booking not found in DB! Manual investigation needed.`);
      errorCount++;
      continue;
    }

    const booking = bookings[0];
    console.log(`  Current state: status=${booking.status}, paymentStatus=${booking.paymentStatus}`);
    console.log(`  energy=${booking.energy}, actualAmount=${booking.actualAmount}, refundedAmount=${booking.refundedAmount}`);
    console.log(`  reversed=${booking.reversed}, finalMeterReceived=${booking.finalMeterReceived}`);
    console.log(`  userId=${booking.userId}`);

    // Idempotency check
    if (booking.reversed === true) {
      console.log(`  ✅ SKIP: already reversed (reversed=true). No action needed.`);
      skipCount++;
      continue;
    }

    if (!booking.userId) {
      console.warn(`  ⚠️  No userId — cannot credit wallet. Flagging booking and skipping wallet credit.`);
      if (!DRY_RUN) {
        await sequelize.query(
          `UPDATE "Bookings" SET "reversed"=true, "finalMeterReceived"=true,
           "energy"=:energy, "actualAmount"=:amt, "updatedAt"=NOW()
           WHERE id=:id AND "reversed"=false`,
          { replacements: { id: entry.id, energy: entry.originalEnergy, amt: entry.originalActualAmount } }
        );
        console.log(`  ✅ Booking fields reset, reversed=true. No wallet credit (no userId).`);
      }
      successCount++;
      continue;
    }

    // Fetch user wallet
    const [users] = await sequelize.query(
      `SELECT id, "walletBalance" FROM "Users" WHERE id = :uid LIMIT 1`,
      { replacements: { uid: booking.userId }, type: 'SELECT' }
    );

    if (!users || users.length === 0) {
      console.error(`  ❌ User ${booking.userId} not found!`);
      errorCount++;
      continue;
    }

    const user = users[0];
    const currentBalance = Number(user.walletBalance || 0);
    const creditAmount = Math.round(entry.wrongDebit * 100) / 100;
    const newBalance = Math.round((currentBalance + creditAmount) * 100) / 100;

    console.log(`  User wallet: current=₹${currentBalance.toFixed(2)}, credit=₹${creditAmount.toFixed(2)}, new=₹${newBalance.toFixed(2)}`);

    if (DRY_RUN) {
      console.log(`  🔵 DRY RUN: Would credit ₹${creditAmount} to user ${booking.userId}, set reversed=true, finalMeterReceived=true`);
      successCount++;
      continue;
    }

    // Apply reversal in a DB transaction
    const t = await sequelize.transaction();
    try {
      // 1. Update user wallet
      await sequelize.query(
        `UPDATE "Users" SET "walletBalance"=:newBal, "updatedAt"=NOW() WHERE id=:uid`,
        { replacements: { newBal: newBalance, uid: booking.userId }, transaction: t }
      );

      // 2. Create WalletTransaction credit record
      const wtId = crypto.randomUUID();
      await sequelize.query(
        `INSERT INTO "WalletTransactions" (id, "userId", type, amount, title, category, status, description, reference, "createdAt", "updatedAt")
         VALUES (:id, :uid, 'credit', :amount, :title, 'refund', 'Success', :desc, :ref, NOW(), NOW())`,
        {
          replacements: {
            id: wtId,
            uid: booking.userId,
            amount: creditAmount,
            title: 'Reversal: Incorrect Meter Adjustment',
            desc: `Reversal of wrongful debit (Bug#${BUG_ID}): CHG-03 session incorrectly re-finalized CHG-04 booking. Credit: ₹${creditAmount}`,
            ref: entry.id,
          },
          transaction: t,
        }
      );

      // 3. Reset booking fields and mark reversed
      await sequelize.query(
        `UPDATE "Bookings"
         SET "reversed"=true,
             "finalMeterReceived"=true,
             "energy"=:energy,
             "actualAmount"=:amt,
             "updatedAt"=NOW()
         WHERE id=:id AND "reversed"=false`,
        {
          replacements: { id: entry.id, energy: entry.originalEnergy, amt: entry.originalActualAmount },
          transaction: t,
        }
      );

      await t.commit();
      console.log(`  ✅ Reversal applied: ₹${creditAmount} credited, booking reset, reversed=true`);
      successCount++;
    } catch (err) {
      await t.rollback();
      console.error(`  ❌ Reversal failed, rolled back:`, err.message);
      errorCount++;
    }
  }

  // Print orphaned sessions for manual review
  console.log('\n' + '='.repeat(70));
  console.log('CHG-03 ORPHANED SESSIONS (manual review needed — never billed):');
  ORPHANED_CHG03_SESSIONS.forEach(s => {
    console.log(`  idTag: ${s.idTag}  | ${s.note}`);
  });
  console.log('Action required: Contact these users / verify if billing is needed.');

  // Summary
  console.log('\n' + '='.repeat(70));
  console.log('SUMMARY:');
  console.log(`  ✅ Processed: ${successCount}`);
  console.log(`  ⏭️  Skipped (already reversed): ${skipCount}`);
  console.log(`  ❌ Errors: ${errorCount}`);
  if (DRY_RUN) {
    console.log('\n⚠️  DRY RUN complete — no DB changes were made.');
    console.log('    Run with --apply to execute the reversal.');
  } else {
    console.log(`\n🔴 APPLY complete. Total credited: ₹${AFFECTED_BOOKINGS.filter(b => !b._skipped).reduce((s, b) => s + b.wrongDebit, 0).toFixed(2)}`);
  }
  console.log('='.repeat(70));

  await sequelize.close();
}

async function printStatus(sequelize) {
  console.log('Current state of affected bookings:\n');
  for (const entry of AFFECTED_BOOKINGS) {
    const [rows] = await sequelize.query(
      `SELECT id, "userId", status, "paymentStatus", energy, "actualAmount",
              "refundedAmount", "reversed", "finalMeterReceived"
       FROM "Bookings" WHERE id = :id LIMIT 1`,
      { replacements: { id: entry.id }, type: 'SELECT' }
    );
    const b = rows?.[0];
    if (!b) {
      console.log(`[${entry.id}] NOT FOUND`);
    } else {
      console.log(`[${entry.id}]`);
      console.log(`  status=${b.status}, paymentStatus=${b.paymentStatus}`);
      console.log(`  energy=${b.energy}, actualAmount=${b.actualAmount}, reversed=${b.reversed}, finalMeterReceived=${b.finalMeterReceived}`);
      console.log(`  wrongDebit=₹${entry.wrongDebit} | reversal ${b.reversed ? '✅ DONE' : '⏳ PENDING'}`);
    }
    console.log('');
  }
}

main().catch(err => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
