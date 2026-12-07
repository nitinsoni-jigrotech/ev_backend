import { describe, expect, it } from 'vitest';
import { buildCheckAppVersionResult, compareVersions, parsePlatform } from '../../appVersion.js';
import type { AppVersionConfigData } from '../../appVersion.js';

describe('parsePlatform', () => {
  it('accepts android/ios case-insensitively, with surrounding whitespace trimmed', () => {
    expect(parsePlatform('android')).toBe('android');
    expect(parsePlatform('IOS')).toBe('ios');
    expect(parsePlatform(' Android ')).toBe('android');
  });

  it('rejects anything else', () => {
    for (const v of [undefined, null, '', 'web', 'Androidx', 42, {}])
      expect(parsePlatform(v)).toBeNull();
  });
});

describe('compareVersions', () => {
  it('compares numerically, not lexicographically', () => {
    expect(compareVersions('1.10.0', '1.2.0')).toBe(1);
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1);
  });

  it('treats a missing segment as 0', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('1.2.1', '1.2')).toBe(1);
    expect(compareVersions('2', '1.9.9')).toBe(1);
  });

  it('is equal for identical versions', () => {
    expect(compareVersions('1.0.3', '1.0.3')).toBe(0);
  });

  it('never throws on malformed input; a non-numeric segment compares as 0', () => {
    expect(compareVersions('abc', '1.0.0')).toBe(-1);
    expect(compareVersions('1.x.0', '1.0.0')).toBe(0);
    expect(compareVersions('', '')).toBe(0);
    expect(() =>
      compareVersions(undefined as unknown as string, null as unknown as string),
    ).not.toThrow();
  });
});

// Mirrors the mobile team's 29 Sep 2026 spec exactly: response is `data.{action,forceUpdate,
// version,versionCode,minSupportedVersion,updateUrl,releaseNotes,maintenanceMode,platform}`.
describe('buildCheckAppVersionResult', () => {
  const config: AppVersionConfigData = {
    androidMinVersion: '1.1.0',
    androidLatestVersion: '1.3.0',
    androidLatestBuild: 55,
    androidForceMessage: 'Critical update required.',
    androidSoftMessage: 'New features available!',
    androidMaintenanceMode: false,
    iosMinVersion: '1.1.0',
    iosLatestVersion: '1.3.0',
    iosLatestBuild: 55,
    iosForceMessage: 'Critical update required.',
    iosSoftMessage: 'New features available!',
    iosMaintenanceMode: false,
    isForceUpdate: false,
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.app',
    appStoreUrl: 'https://apps.apple.com/app/id123456',
    updateMessage: 'Please update your app to the latest version to continue.',
    releaseNotes: 'legacy field, not used by this contract',
  };

  // Scenario A: below minimum -> force_update, non-dismissible.
  it('below the minimum version: force_update, forceUpdate true', () => {
    const r = buildCheckAppVersionResult(config, 'ios', '1.0.0');
    expect(r).toEqual({
      action: 'force_update',
      forceUpdate: true,
      version: '1.3.0',
      versionCode: 55,
      minSupportedVersion: '1.1.0',
      updateUrl: 'https://apps.apple.com/app/id123456',
      releaseNotes: 'Critical update required.',
      maintenanceMode: false,
      platform: 'ios',
    });
  });

  // Scenario B: behind latest but still supported -> soft_update, dismissible.
  it('between minimum and latest: soft_update, forceUpdate false', () => {
    const r = buildCheckAppVersionResult(config, 'ios', '1.2.0');
    expect(r).toMatchObject({
      action: 'soft_update',
      forceUpdate: false,
      releaseNotes: 'New features available!',
    });
  });

  // Scenario C: on the latest version -> none.
  it('on the latest version: none', () => {
    const r = buildCheckAppVersionResult(config, 'android', '1.3.0');
    expect(r).toMatchObject({ action: 'none', forceUpdate: false, releaseNotes: null });
  });

  it('above the latest version: still none (never negative)', () => {
    const r = buildCheckAppVersionResult(config, 'android', '9.9.9');
    expect(r).toMatchObject({ action: 'none', forceUpdate: false });
  });

  // Migration path (spec section 8): old app builds that don't send a version must never be blocked.
  it('missing currentVersion: fails open to none, regardless of how far behind the config is', () => {
    const r = buildCheckAppVersionResult(config, 'android', null);
    expect(r).toMatchObject({ action: 'none', forceUpdate: false, releaseNotes: null });
    expect(r.version).toBe('1.3.0');
    expect(r.minSupportedVersion).toBe('1.1.0');
  });

  // Scenario D: maintenance mode short-circuits everything, even a current-version client.
  it('platform maintenance mode forces an update regardless of version, and sets maintenanceMode', () => {
    const r = buildCheckAppVersionResult({ ...config, iosMaintenanceMode: true }, 'ios', '1.3.0');
    expect(r).toMatchObject({
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: true,
      releaseNotes: 'App is under maintenance. Please try again later.',
    });
  });

  it('maintenance mode is per platform: android is unaffected while ios is down', () => {
    const r = buildCheckAppVersionResult(
      { ...config, iosMaintenanceMode: true },
      'android',
      '1.3.0',
    );
    expect(r).toMatchObject({ action: 'none', maintenanceMode: false });
  });

  it('picks the platform-specific min/latest/build/store url independently', () => {
    const mixed: AppVersionConfigData = {
      ...config,
      androidMinVersion: '2.0.0',
      androidLatestVersion: '2.5.0',
      androidLatestBuild: 10,
      iosMinVersion: '3.0.0',
      iosLatestVersion: '3.5.0',
      iosLatestBuild: 20,
    };
    expect(buildCheckAppVersionResult(mixed, 'android', '2.5.0')).toMatchObject({
      version: '2.5.0',
      versionCode: 10,
      minSupportedVersion: '2.0.0',
      updateUrl: config.playStoreUrl,
    });
    expect(buildCheckAppVersionResult(mixed, 'ios', '3.5.0')).toMatchObject({
      version: '3.5.0',
      versionCode: 20,
      minSupportedVersion: '3.0.0',
      updateUrl: config.appStoreUrl,
    });
  });

  it('the admin manual isForceUpdate switch forces every client, even one on the latest version', () => {
    const r = buildCheckAppVersionResult({ ...config, isForceUpdate: true }, 'android', '1.3.0');
    expect(r).toMatchObject({ action: 'force_update', forceUpdate: true, maintenanceMode: false });
  });

  it('falls back to the legacy updateMessage when no platform-specific force message is set', () => {
    const r = buildCheckAppVersionResult(
      { ...config, androidForceMessage: null },
      'android',
      '1.0.0',
    );
    expect(r.releaseNotes).toBe(config.updateMessage);
  });

  it('falls back to a default soft message when none is configured', () => {
    const r = buildCheckAppVersionResult(
      { ...config, androidSoftMessage: null },
      'android',
      '1.2.0',
    );
    expect(r.releaseNotes).toBe('A new version is available.');
  });

  it('every field the spec lists is present, with the exact key set', () => {
    const r = buildCheckAppVersionResult(config, 'android', '1.0.0');
    expect(Object.keys(r).sort()).toEqual(
      [
        'action',
        'forceUpdate',
        'version',
        'versionCode',
        'minSupportedVersion',
        'updateUrl',
        'releaseNotes',
        'maintenanceMode',
        'platform',
      ].sort(),
    );
  });

  it('a missing store URL is null, not undefined or empty string', () => {
    const r = buildCheckAppVersionResult({ ...config, playStoreUrl: null }, 'android', '1.0.0');
    expect(r.updateUrl).toBeNull();
  });
});
