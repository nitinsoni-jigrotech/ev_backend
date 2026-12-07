import { Column, DataType, Model, Table, Default, IsUUID, PrimaryKey } from 'sequelize-typescript';
import crypto from 'crypto';

@Table({ tableName: 'WebsitePartnerRequests' })
export class WebsitePartnerRequest extends Model {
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
  declare businessName: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare city: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare contactNumber: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargers: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare businessType: string;

  @Default('open')
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare status: string;
}
