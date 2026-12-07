// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Teaching Mode Comparison (Express.js + MongoDB):
// In Mongoose this would be a VehicleSchema referencing the owning User via `userId`.
// Here we map the "Enter Vehicle Information" screen of the EV app to a PostgreSQL table.

export interface VehicleAttributes {
  id: string;
  userId: string; // owning EV app user
  ownerName?: string; // "Owner Name" field
  vehicleNumber: string; // "Vehicle Number" field (e.g. RJ14CJ4356)
  brand?: string; // "Brand" dropdown (e.g. Tesla)
  vehicleType?: string; // "Vehicle Type" dropdown (e.g. EV)
  model?: string; // "Model" dropdown (e.g. Model X)
  chargingType?: string; // "Charging Type" dropdown (e.g. Connector)
  batteryCapacity?: string; // "Battery Capacity" dropdown (e.g. 30,000 kWh)
  range?: number; // estimated range in miles (success screen shows "0.0 miles")
  image?: string; // "Upload Vehicle Image (Optional)"
  description?: string; // marketing line shown on success screen
  status?: string; // 'Active' | 'Inactive'
  tenantId?: string;
}

@Table
export class Vehicle extends Model<VehicleAttributes, VehicleAttributes> implements VehicleAttributes {
  static readonly MODEL_NAME: string = 'Vehicle';

  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare ownerName?: string;

  @Column(DataType.STRING)
  declare vehicleNumber: string;

  @Column(DataType.STRING)
  declare brand?: string;

  @Column(DataType.STRING)
  declare vehicleType?: string;

  @Column(DataType.STRING)
  declare model?: string;

  @Column(DataType.STRING)
  declare chargingType?: string;

  @Column(DataType.STRING)
  declare batteryCapacity?: string;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare range?: number;

  @Column(DataType.TEXT)
  declare image?: string;

  @Column(DataType.STRING)
  declare description?: string;

  @Column({ type: DataType.STRING, defaultValue: 'Active' })
  declare status?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
