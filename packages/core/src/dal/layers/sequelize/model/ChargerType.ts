// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table, Default } from 'sequelize-typescript';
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
export class ChargerType extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare chargerId: string;

  @Column(DataType.STRING)
  declare chargerType: string;

  @Column({ type: DataType.STRING, defaultValue: 'active' })
  declare status: string;
}
