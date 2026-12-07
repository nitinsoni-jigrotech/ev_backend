// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Creating Vehicles table...');

  await _safeCreate(queryInterface, 'Vehicles', {
    id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
    userId: { type: DataTypes.STRING },
    ownerName: { type: DataTypes.STRING },
    vehicleNumber: { type: DataTypes.STRING },
    brand: { type: DataTypes.STRING },
    vehicleType: { type: DataTypes.STRING },
    model: { type: DataTypes.STRING },
    chargingType: { type: DataTypes.STRING },
    batteryCapacity: { type: DataTypes.STRING },
    range: { type: DataTypes.FLOAT, defaultValue: 0 },
    image: { type: DataTypes.TEXT },
    description: { type: DataTypes.STRING },
    status: { type: DataTypes.STRING, defaultValue: 'Active' },
    tenantId: { type: DataTypes.STRING },
    createdAt: { type: DataTypes.DATE, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  });

  console.log('Vehicles table created successfully.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  console.log('Dropping Vehicles table...');
  await queryInterface.dropTable('Vehicles');
  console.log('Vehicles table dropped.');
}
