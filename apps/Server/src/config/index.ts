// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { BootstrapConfig, SystemConfig } from '@citrineos/base';
import { loadBootstrapConfig } from '@citrineos/base';
import { loadSystemConfig } from './config.loader.js';
import { createLocalConfig } from './envs/local.js';
import { createDockerConfig } from './envs/docker.js';

/**
 * Get default config based on environment
 * Note: This is only used if no config exists in storage
 */
function getDefaultConfig(): SystemConfig {
  const env = process.env.APP_ENV || 'local';
  switch (env) {
    case 'docker':
      return createDockerConfig();
    case 'local':
    default:
      return createLocalConfig();
  }
}

// Export a promise that resolves to the system configuration
export async function getSystemConfig(bootstrapConfig: BootstrapConfig): Promise<SystemConfig> {
  try {
    return await loadSystemConfig(bootstrapConfig, getDefaultConfig());
  } catch (error) {
    console.error('Failed to initialize system configuration:', error);
    throw error;
  }
}

export const systemConfig: Promise<SystemConfig> = (async () => {
  const bootstrapConfig = loadBootstrapConfig();
  return await getSystemConfig(bootstrapConfig);
})();
