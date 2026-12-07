import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table({ tableName: 'StationSettings' })
export class StationSetting extends Model {
  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string; // 'global' or stationId

  @Column({
    type: DataType.JSONB,
    defaultValue: {},
  })
  declare settings: any;
}
