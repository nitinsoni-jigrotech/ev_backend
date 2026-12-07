// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { DataTypes, QueryInterface, QueryTypes } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    const tableInfo: any = await queryInterface.describeTable('PaymentGatewayConfigs').catch(() => null);
    if (!tableInfo) return;

    // 1. Add missing columns if they don't exist
    if (!tableInfo.mode) {
      await queryInterface.addColumn('PaymentGatewayConfigs', 'mode', {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: 'test',
      });
    }

    if (!tableInfo.testCredentials) {
      await queryInterface.addColumn('PaymentGatewayConfigs', 'testCredentials', {
        type: DataTypes.JSONB,
        allowNull: true,
      });
    }

    if (!tableInfo.productionCredentials) {
      await queryInterface.addColumn('PaymentGatewayConfigs', 'productionCredentials', {
        type: DataTypes.JSONB,
        allowNull: true,
      });
    }

    // 2. Update default mode & default test credentials for PayU and JigroPay if needed
    try {
      await queryInterface.sequelize.query(
        `UPDATE "PaymentGatewayConfigs" 
         SET "mode" = 'test',
             "testCredentials" = jsonb_build_object('baseUrl', 'https://api.jigropay.com', 'password', 'Manish@8680', 'memberCode', 'BDP07675')
         WHERE id = 'jigropay' AND ("mode" IS NULL OR "testCredentials" IS NULL);`
      );

      await queryInterface.sequelize.query(
        `UPDATE "PaymentGatewayConfigs" 
         SET "mode" = 'test',
             "testCredentials" = jsonb_build_object('merchantKey', 'Eu4hA6', 'merchantSalt', 'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7', 'baseUrl', 'https://test.payu.in')
         WHERE id = 'payu' AND ("mode" IS NULL OR "testCredentials" IS NULL);`
      );
    } catch (_e) {
      // Ignore if update fails
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const tableInfo: any = await queryInterface.describeTable('PaymentGatewayConfigs').catch(() => null);
    if (!tableInfo) return;

    if (tableInfo.mode) await queryInterface.removeColumn('PaymentGatewayConfigs', 'mode');
    if (tableInfo.testCredentials) await queryInterface.removeColumn('PaymentGatewayConfigs', 'testCredentials');
    if (tableInfo.productionCredentials) await queryInterface.removeColumn('PaymentGatewayConfigs', 'productionCredentials');
  },
};
