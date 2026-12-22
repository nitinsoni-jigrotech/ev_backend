import { z } from 'zod/v3';
import { getRootLogger, redactString } from '../utils/logger.js';
import { systemConfigSchema } from './systemConfigSchema.js';

function resolveEnvPrefix(argv = process.argv.slice(2)) {
  for (const arg of argv) {
    if (arg.startsWith('--env-prefix=')) {
      return arg.split('=')[1].toLowerCase();
    }
  }
  return 'citrineos_';
}

export const CITRINE_ENV_VAR_PREFIX = resolveEnvPrefix();
export const BOOTSTRAP_CONFIG_ENV_VAR_PREFIX = `bootstrap_${CITRINE_ENV_VAR_PREFIX}`;

function findCaseInsensitiveMatch(obj, targetKey) {
  const lowerTargetKey = targetKey.toLowerCase();
  return Object.keys(obj).find((key) => key.toLowerCase() === lowerTargetKey);
}

export function getZodSchemaKeyMap(schema) {
  if (schema instanceof z.ZodNullable || schema instanceof z.ZodOptional) {
    return getZodSchemaKeyMap(schema.unwrap());
  }
  if (schema instanceof z.ZodDefault) {
    return getZodSchemaKeyMap(schema._def.innerType);
  }
  if (schema instanceof z.ZodEffects) {
    return getZodSchemaKeyMap(schema.innerType());
  }
  if (schema instanceof z.ZodArray) {
    return getZodSchemaKeyMap(schema.element);
  }
  if (schema instanceof z.ZodObject) {
    const entries = Object.entries(schema.shape);
    return entries.reduce((acc, [key, value]) => {
      const nested = getZodSchemaKeyMap(value);
      if (Object.keys(nested).length > 0) {
        acc[key] = nested;
      } else {
        acc[key.toLowerCase()] = key;
      }
      return acc;
    }, {});
  }
  return {};
}

export function mergeConfigFromEnvVars(defaultConfig, envVars, configKeyMap) {
  const config = structuredClone(defaultConfig);
  const errors = [];

  for (const [fullEnvKey, value] of Object.entries(envVars)) {
    if (!value) continue;
    const lowercaseEnvKey = fullEnvKey.toLowerCase();
    if (!lowercaseEnvKey.startsWith(CITRINE_ENV_VAR_PREFIX)) continue;

    const envKeyWithoutPrefix = lowercaseEnvKey.substring(CITRINE_ENV_VAR_PREFIX.length);
    const pathSegments = envKeyWithoutPrefix.split('_');

    let currentConfigPart = config;
    let currentConfigKeyMap = configKeyMap;
    let validMapping = true;

    for (let i = 0; i < pathSegments.length - 1; i++) {
      const part = pathSegments[i];
      const matchingKey = findCaseInsensitiveMatch(currentConfigKeyMap, part);
      if (!matchingKey) {
        errors.push(`Environment variable '${fullEnvKey}' refers to unknown configuration segment '${part}'.`);
        validMapping = false;
        break;
      }
      if (currentConfigPart[matchingKey] === undefined) {
        currentConfigPart[matchingKey] = {};
      } else if (typeof currentConfigPart[matchingKey] !== 'object' || currentConfigPart[matchingKey] === null) {
        errors.push(
          `Environment variable '${fullEnvKey}' refers to configuration segment '${part}', but its current value is not an object.`,
        );
        validMapping = false;
        break;
      }
      currentConfigPart = currentConfigPart[matchingKey];
      currentConfigKeyMap = currentConfigKeyMap[matchingKey];
    }

    if (!validMapping) continue;

    const finalPart = pathSegments[pathSegments.length - 1];
    const keyToUse = currentConfigKeyMap[finalPart.toLowerCase()] || finalPart;
    try {
      currentConfigPart[keyToUse] = JSON.parse(value);
    } catch {
      currentConfigPart[keyToUse] = value;
    }
  }

  for (const err of errors) {
    getRootLogger().logTo('system', 'error', `[Config] ${redactString(err?.message || String(err))}`);
  }
  return config;
}

export function defineConfig(inputConfig, envVars = process.env) {
  const configKeyMap = getZodSchemaKeyMap(systemConfigSchema);
  const merged = mergeConfigFromEnvVars(inputConfig, envVars, configKeyMap);

  // Also apply explicit flat env overrides for native deployment
  if (envVars.AMQP_URL) {
    merged.util = merged.util || {};
    merged.util.messageBroker = merged.util.messageBroker || {};
    merged.util.messageBroker.amqp = merged.util.messageBroker.amqp || {};
    merged.util.messageBroker.amqp.url = envVars.AMQP_URL;
  }
  if (envVars.AMQP_EXCHANGE) {
    merged.util = merged.util || {};
    merged.util.messageBroker = merged.util.messageBroker || {};
    merged.util.messageBroker.amqp = merged.util.messageBroker.amqp || {};
    merged.util.messageBroker.amqp.exchange = envVars.AMQP_EXCHANGE;
  }
  if (envVars.REDIS_URL) {
    merged.util = merged.util || {};
    merged.util.cache = { redis: { url: envVars.REDIS_URL } };
  } else if (envVars.REDIS_HOST) {
    merged.util = merged.util || {};
    merged.util.cache = {
      redis: {
        host: envVars.REDIS_HOST,
        port: envVars.REDIS_PORT ? parseInt(envVars.REDIS_PORT, 10) : 6379,
        ...(envVars.REDIS_PASSWORD ? { password: envVars.REDIS_PASSWORD } : {}),
      },
    };
  }
  if (envVars.PORT) {
    merged.centralSystem = merged.centralSystem || {};
    merged.centralSystem.port = parseInt(envVars.PORT, 10);
  }
  if (envVars.HOST) {
    merged.centralSystem = merged.centralSystem || {};
    merged.centralSystem.host = envVars.HOST;
  }

  return systemConfigSchema.parse(merged);
}
