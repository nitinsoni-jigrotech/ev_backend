// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import fs from 'fs';
import path from 'path';

export function validatePasswordPolicy(password: string | undefined | null): void {
  let configPath = path.join(process.cwd(), 'data', 'system-config-data.json');
  if (!fs.existsSync(configPath)) {
    const fallbackPath = path.join(process.cwd(), 'apps', 'Server', 'data', 'system-config-data.json');
    if (fs.existsSync(fallbackPath)) {
      configPath = fallbackPath;
    }
  }

  let config: any = {};
  try {
    if (fs.existsSync(configPath)) {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch (e) {
    // ignore
  }

  const minLength = parseInt(config.passwordMinLength || '10', 10);
  const requireUppercase = config.security?.requireUppercase ?? true;

  if (!password || password.trim() === '') {
    const err: any = new Error('Password is required');
    err.statusCode = 400;
    throw err;
  }

  if (password.length < minLength) {
    const err: any = new Error(`Password must be at least ${minLength} characters long`);
    err.statusCode = 400;
    throw err;
  }

  if (requireUppercase && !/[A-Z]/.test(password)) {
    const err: any = new Error('Password must contain at least one uppercase letter');
    err.statusCode = 400;
    throw err;
  }
}
