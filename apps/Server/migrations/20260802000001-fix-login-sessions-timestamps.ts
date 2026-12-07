import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;'
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ALTER COLUMN "createdAt" DROP DEFAULT;'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "LoginSessions" ALTER COLUMN "updatedAt" DROP DEFAULT;'
    );
  },
};
