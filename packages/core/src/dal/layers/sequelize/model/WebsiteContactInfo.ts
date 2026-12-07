import { Column, DataType, Model, Table, Default } from 'sequelize-typescript';

@Table({ tableName: 'WebsiteContactInfo' })
export class WebsiteContactInfo extends Model {
  @Default('1') // Since we only need one record, we can enforce an ID
  @Column({
    type: DataType.STRING,
    primaryKey: true,
  })
  declare id: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare phone: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare location: string;

  @Column({
    type: DataType.JSON,
    allowNull: true,
  })
  declare termsConditions: any;

  @Column({
    type: DataType.JSON,
    allowNull: true,
  })
  declare privacyPolicy: any;

  @Column({
    type: DataType.JSON,
    allowNull: true,
  })
  declare refundPolicy: any;
}
