// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

/**
 * Single-row config table (one row, id 'default') backing the app version / force-update check.
 * Read publicly by GET /api/Common/CheckAppVersion, written by super admin via
 * GET/PUT /data/admin/app-version (AdminDataApi.getAppVersionConfig / updateAppVersionConfig).
 */
export interface AppVersionConfigAttributes {
  id?: string;
  androidMinVersion: string;
  androidLatestVersion: string;
  androidLatestBuild: number;
  androidForceMessage?: string;
  androidSoftMessage?: string;
  androidMaintenanceMode: boolean;
  iosMinVersion: string;
  iosLatestVersion: string;
  iosLatestBuild: number;
  iosForceMessage?: string;
  iosSoftMessage?: string;
  iosMaintenanceMode: boolean;
  /** Manual global kill-switch (both platforms, regardless of version) — an admin convenience on top of the mobile team's per-platform contract. */
  isForceUpdate: boolean;
  playStoreUrl?: string;
  appStoreUrl?: string;
  /** Legacy fallback message, used only where a platform-specific force/soft message is not set. */
  updateMessage: string;
  releaseNotes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'AppVersionConfigs',
  timestamps: true,
})
export class AppVersionConfig
  extends Model<AppVersionConfigAttributes, AppVersionConfigAttributes>
  implements AppVersionConfigAttributes
{
  static readonly MODEL_NAME: string = 'AppVersionConfig';

  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: '1.0.0' })
  declare androidMinVersion: string;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: '1.0.0' })
  declare androidLatestVersion: string;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: '1.0.0' })
  declare iosMinVersion: string;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare androidLatestBuild: number;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare androidForceMessage?: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare androidSoftMessage?: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare androidMaintenanceMode: boolean;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: '1.0.0' })
  declare iosLatestVersion: string;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare iosLatestBuild: number;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare iosForceMessage?: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare iosSoftMessage?: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare iosMaintenanceMode: boolean;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare isForceUpdate: boolean;

  @Column({ type: DataType.STRING, allowNull: true })
  declare playStoreUrl?: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare appStoreUrl?: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Please update your app to the latest version to continue.',
  })
  declare updateMessage: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare releaseNotes?: string;
}
