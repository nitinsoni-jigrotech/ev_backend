import { sequelize } from '../packages/core/src/dal/layers/sequelize/index.js';
import { User } from '../packages/core/src/dal/layers/sequelize/model/User.js';
import { WalletTransaction } from '../packages/core/src/dal/layers/sequelize/model/WalletTransaction.js';
import crypto from 'crypto';

async function testConcurrencyDirectly() {
  await sequelize.authenticate();
  console.log('--- DIRECT DATABASE CONCURRENCY TEST ---');

  // Find a test user or the exact user 4ce3b644-4ac7-4334-9e3a-037fe0eb4503
  const userId = '4ce3b644-4ac7-4334-9e3a-037fe0eb4503';
  let user = await User.findByPk(userId);
  if (!user) {
    console.log('Test user not found, using the first user');
    user = await User.findOne();
    if (!user) {
      console.log('No user in DB');
      process.exit(0);
    }
  }

  const initialBalance = Number((user as any).walletBalance || 0);
  console.log(`Initial Balance: ₹${initialBalance}`);

  console.log('Firing 20 concurrent transactions to add ₹10 each...');
  
  const promises = [];
  for (let i = 0; i < 20; i++) {
    promises.push(
      (async () => {
        // Direct replication of the newly updated addToWallet logic
        await sequelize.transaction(async (t: any) => {
          const lockedUser = await User.findByPk(user!.id, { transaction: t, lock: t.LOCK.UPDATE });
          const newBalance = Number((lockedUser as any).walletBalance || 0) + 10;
          await lockedUser!.update({ walletBalance: newBalance }, { transaction: t });
          await WalletTransaction.create({
            id: crypto.randomUUID(),
            userId: user!.id,
            type: 'credit',
            amount: 10,
            description: `Concurrent Add ${i}`,
          }, { transaction: t });
        });
      })()
    );
  }

  await Promise.all(promises);

  const finalUser = await User.findByPk(user.id);
  const finalBalance = Number((finalUser as any).walletBalance || 0);
  
  console.log(`Final Balance: ₹${finalBalance}`);
  const expected = initialBalance + (20 * 10);
  
  if (finalBalance === expected) {
      console.log('✅ TEST PASSED: No race conditions! Database row-level locking successfully synchronized all 20 requests.');
  } else {
      console.log(`❌ TEST FAILED: Race condition occurred. Balance is off by ₹${Math.abs(expected - finalBalance)}.`);
  }

  process.exit(0);
}

testConcurrencyDirectly().catch(console.error);
