// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Table, Column, Model, DataType } from 'sequelize-typescript';

@Table({ tableName: 'WebsiteBlogs' })
export class WebsiteBlog extends Model<WebsiteBlog> {
  @Column({ type: DataType.UUID, primaryKey: true, defaultValue: DataType.UUIDV4 })
  declare id: string;

  @Column(DataType.STRING)
  declare title: string;

  @Column(DataType.STRING)
  declare slug: string;

  @Column(DataType.TEXT)
  declare content: string;

  @Column(DataType.JSON)
  declare categories: any;

  @Column(DataType.JSON)
  declare faqs: any;

  @Column(DataType.STRING)
  declare status: string;

  @Column(DataType.STRING)
  declare publishDate: string;

  @Column(DataType.TEXT)
  declare cardImage: string;

  @Column(DataType.TEXT)
  declare bannerImage: string;

  @Column(DataType.TEXT)
  declare featureImage: string;

  @Column(DataType.STRING)
  declare metaTitle: string;

  @Column(DataType.TEXT)
  declare metaDescription: string;

  @Column(DataType.STRING)
  declare canonical: string;

  @Column(DataType.STRING)
  declare type: string;

  @Column(DataType.JSON)
  declare structuredData: any;

  @Column(DataType.JSON)
  declare faqSchema: any;
}
