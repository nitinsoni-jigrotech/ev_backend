import fs from 'node:fs';
import path from 'node:path';

export function validatePasswordPolicy(password) {
  let configPath = path.join(process.cwd(), 'data', 'system-config-data.json');
  if (!fs.existsSync(configPath)) {
    const fallbackPath = path.join(
      process.cwd(),
      'apps',
      'Server',
      'data',
      'system-config-data.json',
    );
    if (fs.existsSync(fallbackPath)) {
      configPath = fallbackPath;
    }
  }

  let config = {};
  try {
    if (fs.existsSync(configPath)) {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch {
    // ignore invalid or missing config
  }

  const minLength = parseInt(config.passwordMinLength || '10', 10);
  const requireUppercase = config.security?.requireUppercase ?? true;

  if (!password || String(password).trim() === '') {
    const err = new Error('Password is required');
    err.statusCode = 400;
    throw err;
  }

  if (password.length < minLength) {
    const err = new Error(`Password must be at least ${minLength} characters long`);
    err.statusCode = 400;
    throw err;
  }

  if (requireUppercase && !/[A-Z]/.test(password)) {
    const err = new Error('Password must contain at least one uppercase letter');
    err.statusCode = 400;
    throw err;
  }
}
