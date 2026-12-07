// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table ,ForeignKey} from 'sequelize-typescript';
import { User } from './User.js';
import { Station } from './Station.js';

// Backs the EV app "Rate Station" action on the Session Details screen.
@Table({ timestamps: true })
export class Rating extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare userId: string;

  @ForeignKey(() => Station)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare stationId: string;

  @Column(DataType.STRING)
  declare bookingId?: string; // session the rating is tied to

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    validate: {
      min: 1,
      max: 5,
    },
  })
  declare rating: number; // 1-5 stars

  @Column(DataType.TEXT)
  declare comment?: string;

  // ── "All Reviews" screen display fields ────────────────────────────────────
  @Column(DataType.STRING)
  declare userName?: string; // reviewer display name e.g. "Rajesh Ray"

  @Column(DataType.STRING)
  declare userAvatar?: string; // reviewer avatar URL

  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  declare likes?: number; // helpful 👍 count

  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  declare dislikes?: number; // not-helpful 👎 count

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare verified?: boolean; // "verified review" badge

  @Column(DataType.STRING)
  declare tenantId?: string;
}


