// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { Op } from 'sequelize';

@Table({
  defaultScope: {
    where: {
      status: {
        [Op.or]: [
          { [Op.ne]: 'Deleted' },
          { [Op.eq]: null }
        ]
      }
    }
  }
})
export class Charger extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare ocppId?: string;

  @Column(DataType.STRING)
  declare type?: string; // AC | DC

  @Column(DataType.JSONB)
  declare connectorType?: any; // e.g. CCS2, CHAdeMO, Type 2

  @Column(DataType.STRING)
  declare name?: string; // connector label shown in UI e.g. "A1"

  @Column({ type: DataType.STRING, defaultValue: 'inactive' })
  declare status: string; // active | inactive | faulty | maintenance

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare uptime: number;

  @Column(DataType.FLOAT)
  declare power?: number; // kW

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare pricePerUnit?: number; // per-unit tariff for this charger

  // Slot capacity for this connector ("8 Available" / "2/2 Available" / "Full").
  @Column({ type: DataType.INTEGER, defaultValue: 1 })
  declare totalSlots?: number;

  @Column({ type: DataType.INTEGER, defaultValue: 1 })
  declare availableSlots?: number;

  // Marketing label shown on Station Details, e.g. "Up to 250 kW".
  @Column(DataType.STRING)
  declare powerLabel?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.TEXT)
  declare image?: string; // base64 or URL

  @Column(DataType.STRING)
  declare manufacturer?: string;

  @Column(DataType.STRING)
  declare model?: string;

  @Column(DataType.STRING)
  declare serialNumber?: string;

  @Column(DataType.STRING)
  declare installationDate?: string;

  @Column(DataType.STRING)
  declare description?: string;

  @Column(DataType.STRING)
  declare outputType?: string;

  @Column(DataType.STRING)
  declare connectorStandard?: string;

  @Column(DataType.STRING)
  declare ipRating?: string;

  @Column(DataType.STRING)
  declare ikRating?: string;

  @Column(DataType.FLOAT)
  declare minTemp?: number;

  @Column(DataType.FLOAT)
  declare maxTemp?: number;

  @Column(DataType.FLOAT)
  declare efficiency?: number;

  @Column(DataType.STRING)
  declare coolingType?: string;

  @Column(DataType.STRING)
  declare noiseLevel?: string;

  @Column(DataType.STRING)
  declare additionalFeatures?: string;

  @Column(DataType.FLOAT)
  declare inputVoltage?: number;

  @Column(DataType.FLOAT)
  declare frequency?: number;

  @Column(DataType.STRING)
  declare phaseType?: string;

  @Column(DataType.FLOAT)
  declare powerFactor?: number;

  @Column(DataType.FLOAT)
  declare powerEfficiency?: number;

  @Column(DataType.STRING)
  declare baySpot?: string;

  @Column(DataType.STRING)
  declare address?: string;

  @Column(DataType.STRING)
  declare floorLevel?: string;

  @Column(DataType.STRING)
  declare pricingModel?: string;

  @Column(DataType.STRING)
  declare currency?: string;

  @Column(DataType.FLOAT)
  declare idleFee?: number;

  @Column(DataType.FLOAT)
  declare gracePeriod?: number;

  @Column(DataType.BOOLEAN)
  declare timeBasedPricing?: boolean;

  @Column(DataType.STRING)
  declare taxType?: string;

  @Column(DataType.FLOAT)
  declare taxValue?: number;

  @Column(DataType.FLOAT)
  declare latitude?: number;

  @Column(DataType.FLOAT)
  declare longitude?: number;

  @Column(DataType.INTEGER)
  declare numberOfConnectors?: number;

  @Column(DataType.JSONB)
  declare connectors?: any;
}
