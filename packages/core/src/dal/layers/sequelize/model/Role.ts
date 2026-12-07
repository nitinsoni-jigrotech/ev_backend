import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table({ tableName: 'Roles' })
export class Role extends Model {
  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column({
    type: DataType.JSONB,
    defaultValue: [],
  })
  declare permissions: string[];

  @Column(DataType.STRING)
  declare desc?: string;

  @Column({
    type: DataType.INTEGER,
    defaultValue: 0,
  })
  declare members?: number;

  @Column({
    type: DataType.STRING,
    defaultValue: 'ShieldCheck',
  })
  declare iconName?: string;

  @Column(DataType.STRING)
  declare color?: string;
}
