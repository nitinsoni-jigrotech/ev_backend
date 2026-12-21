import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBootstrapConfig } from './bootstrapConfig.js';
import { createDefaultConfig } from './defaultConfig.js';
import { defineConfig } from './defineConfig.js';
import { ConfigStoreFactory, LocalConfigStore } from './configStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function loadEnvFiles() {
  const migratedRoot = path.resolve(__dirname, '../../');
  dotenv.config({ path: path.join(migratedRoot, '.env') });
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
}

export function getJwtSecret(env = process.env) {
  const secret = env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET environment variable is required and must not be empty.');
  }
  return secret;
}

export function getSecurityFlags(env = process.env) {
  return {
    enableTestOtpBypass: env.ENABLE_TEST_OTP_BYPASS === 'true',
    requireAuthUpload: env.SECURITY_REQUIRE_AUTH_UPLOAD === 'true',
    requireAuthCrm: env.SECURITY_REQUIRE_AUTH_CRM === 'true',
    requireAuthInvoices: env.SECURITY_REQUIRE_AUTH_INVOICES === 'true',
    requireAuthWallet: env.SECURITY_REQUIRE_AUTH_WALLET === 'true',
    requireAuthPaymentGatewaysAdmin: env.SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN === 'true',
    requireAuthPolicyWrite: env.SECURITY_REQUIRE_AUTH_POLICY_WRITE === 'true',
    requireOwnershipChecks:
      env.SECURITY_REQUIRE_OWNERSHIP_CHECKS === 'true' ||
      env.SECURITY_REQUIRE_BOOKING_OWNERSHIP === 'true',
    hidePayuSalt: env.SECURITY_HIDE_PAYU_SALT === 'true',
    disableLegacyBiometricLogin: env.AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN === 'true',
  };
}

export function isOwnershipChecksEnabled(env = process.env) {
  return (
    env.SECURITY_REQUIRE_OWNERSHIP_CHECKS === 'true' ||
    env.SECURITY_REQUIRE_BOOKING_OWNERSHIP === 'true'
  );
}

export function isElevatedRole(userOrReq) {
  const user = userOrReq?.user || userOrReq;
  const rawRoles = [
    user?.role,
    ...(Array.isArray(user?.roles) ? user.roles : []),
  ].filter(Boolean);
  return rawRoles.some((r) =>
    ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN'].includes(String(r).toUpperCase()),
  );
}

export async function loadSystemConfig(bootstrapConfig, defaultConfig, env = process.env) {
  let store;
  if (bootstrapConfig.fileAccess.type === 'local') {
    store = new LocalConfigStore(
      bootstrapConfig.fileAccess.local?.defaultFilePath,
      bootstrapConfig.configFileName,
      bootstrapConfig.configDir,
    );
  } else {
    store = new LocalConfigStore('.', bootstrapConfig.configFileName, bootstrapConfig.configDir);
  }
  ConfigStoreFactory.setConfigStore(store);

  const wipeOnStart = env.CONFIG_CITRINEOS_WIPE_FILE_ON_START?.toLowerCase() === 'true';
  let config = wipeOnStart ? null : await store.fetchConfig();
  if (!config) {
    config = defaultConfig || createDefaultConfig(env);
    if (env.CONFIG_SAVE_DEFAULT === 'true') {
      await store.saveConfig(config);
    }
  }
  return defineConfig(config, env);
}

export async function initConfig(env = process.env) {
  loadEnvFiles();
  const bootstrapConfig = loadBootstrapConfig(env);
  const systemConfig = await loadSystemConfig(bootstrapConfig, createDefaultConfig(env), env);
  return { bootstrapConfig, systemConfig, securityFlags: getSecurityFlags(env) };
}

export * from './constants.js';
export * from './bootstrapConfig.js';
export * from './systemConfigSchema.js';
export * from './defineConfig.js';
export * from './defaultConfig.js';
export * from './configStore.js';
export * from './rbacRules.js';
export * from './brandConfig.js';
