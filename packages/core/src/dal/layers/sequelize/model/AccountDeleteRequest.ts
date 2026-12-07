import { Column, DataType, Model, Table, Default, IsUUID, PrimaryKey } from 'sequelize-typescript';
import crypto from 'crypto';

@Table({ tableName: 'AccountDeleteRequests' })
export class AccountDeleteRequest extends Model {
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
  declare requestId: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare phone: string | null;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  declare reason: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare userId: string | null;

  @Default('Pending')
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare status: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare ipAddress: string | null;
}
