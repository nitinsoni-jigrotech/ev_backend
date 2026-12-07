// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

// Inject safe operations globally
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => {
  try {
    await q.createTable(t, o, ...args);
  } catch (e: any) {
    if (!e.message?.includes('already exists') && !e.message?.includes('relation') && !e.message?.includes('already')) throw e;
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    const now = new Date();

    await _safeCreate(queryInterface, 'CrmOnboardingRequests', {
      id: {
        type: DataType.STRING,
        primaryKey: true,
        allowNull: false,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
      },
      ownerName: {
        type: DataType.STRING,
        allowNull: true,
      },
      email: {
        type: DataType.STRING,
        allowNull: true,
      },
      mobile: {
        type: DataType.STRING,
        allowNull: true,
      },
      businessName: {
        type: DataType.STRING,
        allowNull: true,
      },
      businessType: {
        type: DataType.STRING,
        allowNull: true,
      },
      stationName: {
        type: DataType.STRING,
        allowNull: true,
      },
      city: {
        type: DataType.STRING,
        allowNull: true,
      },
      state: {
        type: DataType.STRING,
        allowNull: true,
      },
      stationInfo: {
        type: DataType.JSONB,
        allowNull: true,
      },
      chargerInfo: {
        type: DataType.JSONB,
        allowNull: true,
      },
      ownerInfo: {
        type: DataType.JSONB,
        allowNull: true,
      },
      rejectionReason: {
        type: DataType.TEXT,
        allowNull: true,
      },
      rejectionFeedback: {
        type: DataType.TEXT,
        allowNull: true,
      },
      actionBy: {
        type: DataType.STRING,
        allowNull: true,
      },
      actionAt: {
        type: DataType.DATE,
        allowNull: true,
      },
      createdStationId: {
        type: DataType.STRING,
        allowNull: true,
      },
      createdChargerId: {
        type: DataType.STRING,
        allowNull: true,
      },
      createdOwnerId: {
        type: DataType.STRING,
        allowNull: true,
      },
      tenantId: {
        type: DataType.INTEGER,
        allowNull: true,
        defaultValue: 1,
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await queryInterface.dropTable('CrmOnboardingRequests');
    } catch (_) {}
  },
};
