import { Column, DataType, Model, Table, Default, IsUUID, PrimaryKey } from 'sequelize-typescript';
import crypto from 'crypto';

@Table({ tableName: 'WebsiteQueries' })
export class WebsiteQuery extends Model {
  @IsUUID(4)
  @PrimaryKey
  @Default(() => crypto.randomUUID())
  @Column({
    type: DataType.UUID,
  })
  declare id: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare name: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare subject: string;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare message: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare phone?: string;

  @Default('open')
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare status: string;
}
