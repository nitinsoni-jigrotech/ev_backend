// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { DataTypes, QueryInterface, QueryTypes } from 'sequelize';

// Safe operations helper
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => {
  try {
    await q.createTable(t, o, ...args);
  } catch (e: any) {
    if (!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) {
      throw e;
    }
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Create PaymentGatewayConfigs Table
    await _safeCreate(queryInterface, 'PaymentGatewayConfigs', {
      id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      displayName: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      isEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      displayOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      iconUrl: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      mode: {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: 'test',
      },
      description: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      supportedMethods: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      credentials: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      testCredentials: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      productionCredentials: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      modeConfig: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    });

    // 2. Seed initial default PayU configuration if missing
    try {
      const existingPayU: any = await queryInterface.sequelize.query(
        `SELECT id FROM "PaymentGatewayConfigs" WHERE id = 'payu'`,
        { type: QueryTypes.SELECT }
      );
      if (!existingPayU || existingPayU.length === 0) {
        await queryInterface.bulkInsert('PaymentGatewayConfigs', [
          {
            id: 'payu',
            displayName: 'PayU',
            isEnabled: true,
            displayOrder: 1,
            description: 'Instant UPI, Credit/Debit Cards & Netbanking',
            supportedMethods: JSON.stringify(['upi', 'card', 'netbanking']),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]);
      }
    } catch (_e) {
      // Ignore if seed already exists or table sync already handled it
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable('PaymentGatewayConfigs');
  },
};
