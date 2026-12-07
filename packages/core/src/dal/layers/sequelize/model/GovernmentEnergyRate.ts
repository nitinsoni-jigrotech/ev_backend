import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface GovernmentEnergyRateAttributes {
  id?: string;
  name: string;
  state?: string;
  city?: string;
  ratePerKwh: number;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'GovernmentEnergyRates',
  timestamps: true
})
export class GovernmentEnergyRate extends Model<GovernmentEnergyRateAttributes, GovernmentEnergyRateAttributes> implements GovernmentEnergyRateAttributes {
  static readonly MODEL_NAME: string = 'GovernmentEnergyRate';

  @PrimaryKey
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column({
    type: DataType.STRING,
    allowNull: true
  })
  declare state?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true
  })
  declare city?: string;

  @Column({
    type: DataType.FLOAT,
    defaultValue: 0
  })
  declare ratePerKwh: number;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;
}
