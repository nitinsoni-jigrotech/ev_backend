// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface, QueryTypes } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    try {
      const existingJigroPay: any = await queryInterface.sequelize.query(
        `SELECT id FROM "PaymentGatewayConfigs" WHERE id = 'jigropay'`,
        { type: QueryTypes.SELECT }
      );
      if (!existingJigroPay || existingJigroPay.length === 0) {
        await queryInterface.bulkInsert('PaymentGatewayConfigs', [
          {
            id: 'jigropay',
            displayName: 'JigroPay',
            isEnabled: true,
            displayOrder: 2,
            description: 'Instant UPI & QR Payments',
            supportedMethods: JSON.stringify(['upi', 'qr']),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]);
      }
    } catch (_e) {
      // Ignore if table doesn't exist yet or already inserted
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.bulkDelete('PaymentGatewayConfigs', { id: 'jigropay' });
  },
};
