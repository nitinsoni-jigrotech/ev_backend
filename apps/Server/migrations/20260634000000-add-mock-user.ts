import { QueryInterface } from 'sequelize';
import crypto from 'crypto';

function hashPassword(plain: string): string {
  return crypto.createHash('sha256').update(plain).digest('hex');
}

export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Adding mock users to Users table...');
    
    await queryInterface.bulkInsert('Users', [{
      id: 'local-admin',
      name: 'Local Admin',
      email: 'admin@local.com',
      password: hashPassword('admin123'),
      role: 'SUPER_ADMIN',
      walletBalance: 1000,
      createdAt: new Date(),
      updatedAt: new Date()
    }], { ignoreDuplicates: true } as any).catch(() => {});

    await queryInterface.bulkInsert('Users', [{
      id: 'd334b197-2f3e-4727-8e60-17fce9a0bac7',
      name: 'Nitin',
      email: 'testforgather4@gmail.com',
      password: hashPassword('password123'),
      role: 'EV_USER',
      walletBalance: 1000,
      createdAt: new Date(),
      updatedAt: new Date()
    }], { ignoreDuplicates: true } as any).catch(() => {});
    
    await queryInterface.bulkInsert('Users', [{
      id: 'SA_001',
      name: 'Super Admin',
      email: 'superadmin@jakhar.com',
      password: hashPassword('admin123'),
      role: 'SUPER_ADMIN',
      walletBalance: 1000,
      createdAt: new Date(),
      updatedAt: new Date()
    }], { ignoreDuplicates: true } as any).catch(() => {});

    await queryInterface.bulkInsert('Users', [{
      id: 'AD_001',
      name: 'Admin',
      email: 'admin@jakhar.com',
      password: hashPassword('admin123'),
      role: 'ADMIN',
      walletBalance: 1000,
      createdAt: new Date(),
      updatedAt: new Date()
    }], { ignoreDuplicates: true } as any).catch(() => {});
  },

  down: async (queryInterface: QueryInterface) => {}
};
