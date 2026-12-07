// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "WalletTransactions" ADD COLUMN IF NOT EXISTS "paymentMode" VARCHAR(255);`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "WalletTransactions" DROP COLUMN IF EXISTS "paymentMode";`
    );
  }
};
