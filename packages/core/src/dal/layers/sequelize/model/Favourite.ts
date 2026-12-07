// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV app Bookings "Favourite" tab — a user's favourited stations.
@Table
export class Favourite extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
