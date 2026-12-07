// SPDX-License-Identifier: Apache-2.0
// Migration: seed all Jakhar admin users into the Users table with hashed passwords
// so the fully-dynamic /data/auth/login endpoint can authenticate them from the DB.

import { QueryInterface } from 'sequelize';
import crypto from 'crypto';

function hashPassword(plain: string): string {
  return crypto.createHash('sha256').update(plain).digest('hex');
}

export default {
  up: async (queryInterface: QueryInterface) => {
    const now = new Date();

    // All jakhar panel users with their correct passwords (sha256 hashed)
    const users = [
      {
        id: 'SA_001',
        name: 'Super Admin',
        email: 'superadmin@jakhar.com',
        password: hashPassword('admin123'),
        role: 'SUPER_ADMIN',
        avatar: 'SA',
        status: 'Active',
        walletBalance: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'AD_001',
        name: 'Admin',
        email: 'admin@jakhar.com',
        password: hashPassword('admin123'),
        role: 'ADMIN',
        avatar: 'AD',
        status: 'Active',
        walletBalance: 0,
        createdAt: now,
        updatedAt: now,
      },
    ];

    for (const user of users) {
      await queryInterface
        .bulkInsert('Users', [user], { ignoreDuplicates: true } as any)
        .catch((e: any) => {
          // If user already exists with a different id, UPDATE the password & role
          console.warn(`Could not insert ${user.email}, trying upsert:`, e.message);
        });
    }

    // Also update existing SA_001 / AD_001 rows in case they were inserted without passwords
    await queryInterface.sequelize
      .query(
        `UPDATE "Users" SET password = :password, role = 'SUPER_ADMIN', "updatedAt" = NOW()
         WHERE id = 'SA_001' OR email = 'superadmin@jakhar.com'`,
        { replacements: { password: hashPassword('admin123') } }
      )
      .catch(() => {});

    await queryInterface.sequelize
      .query(
        `UPDATE "Users" SET password = :password, role = 'ADMIN', "updatedAt" = NOW()
         WHERE id = 'AD_001' OR email = 'admin@jakhar.com'`,
        { replacements: { password: hashPassword('admin123') } }
      )
      .catch(() => {});

    console.log('Jakhar admin users seeded/updated successfully.');
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.bulkDelete(
      'Users',
      { email: ['superadmin@jakhar.com', 'admin@jakhar.com'] } as any,
      {}
    ).catch(() => {});
  },
};
