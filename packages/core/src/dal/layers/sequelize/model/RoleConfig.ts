import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table({ tableName: 'RoleConfigs' })
export class RoleConfig extends Model {
  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare roleName: string;

  @Column({
    type: DataType.BOOLEAN,
    defaultValue: false,
    allowNull: false,
  })
  declare is2FAEnabled: boolean;
}
