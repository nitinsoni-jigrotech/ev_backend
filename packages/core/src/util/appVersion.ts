// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/** Just the config fields the version check reads (the full row also has id/timestamps). */
export interface AppVersionConfigData {
  androidMinVersion: string;
  androidLatestVersion: string;
  androidLatestBuild: number;
  androidForceMessage?: string | null;
  androidSoftMessage?: string | null;
  androidMaintenanceMode: boolean;
  iosMinVersion: string;
  iosLatestVersion: string;
  iosLatestBuild: number;
  iosForceMessage?: string | null;
  iosSoftMessage?: string | null;
  iosMaintenanceMode: boolean;
  /** Manual global kill-switch (both platforms, regardless of version). */
  isForceUpdate: boolean;
  playStoreUrl?: string | null;
  appStoreUrl?: string | null;
  /** Legacy fallback message, used only where a platform-specific force/soft message is not set. */
  updateMessage: string;
  releaseNotes?: string | null;
}

export type AppPlatform = 'android' | 'ios';

export function parsePlatform(value: unknown): AppPlatform | null {
  const v = String(value ?? '')
    .trim()
    .toLowerCase();
  return v === 'android' || v === 'ios' ? v : null;
}

/**
 * Dot-separated numeric version compare ("1.2.0" vs "1.10.0"): 1.10.0 > 1.2.0, unlike a plain
 * string compare. A missing segment counts as 0; a non-numeric segment also counts as 0, so a
 * malformed version never throws — it just compares low.
 */
export function compareVersions(a: string, b: string): number {
  const pa = String(a ?? '').split('.');
  const pb = String(b ?? '').split('.');
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number.parseInt(pa[i] ?? '0', 10) || 0;
    const nb = Number.parseInt(pb[i] ?? '0', 10) || 0;
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

export type AppVersionAction = 'force_update' | 'soft_update' | 'none';

/**
 * The mobile team's contract exactly (29 Sep 2026 spec): `data` of GET /api/Common/CheckAppVersion.
 * `versionCode`/`updateUrl`/`releaseNotes`/`maintenanceMode`/`platform` are optional per that spec
 * but are always populated here when known — extra fields are harmless, and more useful.
 */
export interface CheckAppVersionResult {
  action: AppVersionAction;
  forceUpdate: boolean;
  version: string;
  versionCode: number;
  minSupportedVersion: string;
  updateUrl: string | null;
  releaseNotes: string | null;
  maintenanceMode: boolean;
  platform: AppPlatform | null;
}

/**
 * Pure: no DB/network access, so it is trivial to unit test.
 *
 * Order of decisions (matches the mobile team's pseudocode):
 *  1. platform-specific maintenance mode -> force_update, maintenanceMode true
 *  2. the admin's manual global isForceUpdate switch -> force_update (extra, not in their spec)
 *  3. no currentVersion supplied -> "none", fail-open for callers that can't send one yet
 *  4. currentVersion below the platform's minimum -> force_update (non-dismissible)
 *  5. currentVersion below the platform's latest -> soft_update (dismissible)
 *  6. otherwise -> none
 */
export function buildCheckAppVersionResult(
  config: AppVersionConfigData,
  platform: AppPlatform,
  currentVersion: string | null,
): CheckAppVersionResult {
  const isIos = platform === 'ios';
  const minVersion = isIos ? config.iosMinVersion : config.androidMinVersion;
  const latestVersion = isIos ? config.iosLatestVersion : config.androidLatestVersion;
  const latestBuild = isIos ? config.iosLatestBuild : config.androidLatestBuild;
  const updateUrl = (isIos ? config.appStoreUrl : config.playStoreUrl) || null;
  const forceMessage =
    (isIos ? config.iosForceMessage : config.androidForceMessage) || config.updateMessage;
  const softMessage =
    (isIos ? config.iosSoftMessage : config.androidSoftMessage) || 'A new version is available.';
  const maintenanceMode = isIos ? config.iosMaintenanceMode : config.androidMaintenanceMode;

  const base = {
    version: latestVersion,
    versionCode: latestBuild,
    minSupportedVersion: minVersion,
    updateUrl,
    platform,
  };

  if (maintenanceMode) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: true,
      releaseNotes: 'App is under maintenance. Please try again later.',
    };
  }

  if (config.isForceUpdate) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: false,
      releaseNotes: forceMessage,
    };
  }

  if (!currentVersion) {
    return {
      ...base,
      action: 'none',
      forceUpdate: false,
      maintenanceMode: false,
      releaseNotes: null,
    };
  }

  if (compareVersions(currentVersion, minVersion) < 0) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: false,
      releaseNotes: forceMessage,
    };
  }

  if (compareVersions(currentVersion, latestVersion) < 0) {
    return {
      ...base,
      action: 'soft_update',
      forceUpdate: false,
      maintenanceMode: false,
      releaseNotes: softMessage,
    };
  }

  return {
    ...base,
    action: 'none',
    forceUpdate: false,
    maintenanceMode: false,
    releaseNotes: null,
  };
}
