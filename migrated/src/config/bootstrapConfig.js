import { z } from 'zod';
import { BOOTSTRAP_CONFIG_ENV_VAR_PREFIX } from './defineConfig.js';

export const bootstrapConfigSchema = z.object({
  configFileName: z.string().default('config.json'),
  configDir: z.string().optional(),
  database: z.object({
    host: z.string().default('localhost'),
    port: z.number().int().positive().default(5432),
    database: z.string().default('jakhar_ev_new'),
    dialect: z.string().default('postgres'),
    username: z.string().default('jakhar_ev_user'),
    password: z.string().default(''),
    pool: z
      .object({
        max: z.number().int().positive().optional(),
        min: z.number().int().nonnegative().optional(),
        acquire: z.number().int().positive().optional(),
        idle: z.number().int().positive().optional(),
      })
      .optional(),
    sync: z.boolean().default(false),
    alter: z.boolean().default(false),
    force: z.boolean().default(false),
    maxRetries: z.number().int().positive().default(3),
    retryDelay: z.number().int().positive().default(1000),
    ssl: z
      .object({
        require: z.boolean().optional(),
        rejectUnauthorized: z.boolean().optional(),
        ca: z.string().optional(),
      })
      .optional(),
  }),
  fileAccess: z
    .object({
      type: z.enum(['local', 's3', 'gcp']),
      local: z
        .object({
          defaultFilePath: z.string().default('data'),
        })
        .optional(),
      s3: z
        .object({
          region: z.string().optional(),
          endpoint: z.string().optional(),
          defaultBucketName: z.string().default('jakhar-ev-bucket'),
          s3ForcePathStyle: z.boolean().default(true),
          accessKeyId: z.string().optional(),
          secretAccessKey: z.string().optional(),
        })
        .optional(),
      gcp: z
        .object({
          projectId: z.string(),
          credentials: z.record(z.string(), z.any()).optional(),
        })
        .optional(),
    })
    .refine((obj) => {
      switch (obj.type) {
        case 'local':
          return Boolean(obj.local);
        case 's3':
          return Boolean(obj.s3);
        case 'gcp':
          return Boolean(obj.gcp);
        default:
          return false;
      }
    }, 'Configuration for the selected file access type must be provided'),
});

function getEnvVarValue(key, env = process.env) {
  const envKey = `${BOOTSTRAP_CONFIG_ENV_VAR_PREFIX}${key}`.toUpperCase();
  return env[envKey];
}

function parseEnvValue(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function loadBootstrapConfig(env = process.env) {
  const dbHost = env.DB_HOST || getEnvVarValue('database_host', env);
  const dbPortRaw = env.DB_PORT || getEnvVarValue('database_port', env);
  const dbName = env.DB_NAME || env.DB_DATABASE || getEnvVarValue('database_name', env);
  const dbUser = env.DB_USER || env.DB_USERNAME || getEnvVarValue('database_username', env);
  const dbPass = env.DB_PASS || env.DB_PASSWORD || getEnvVarValue('database_password', env);
  const dbDialect = env.DB_DIALECT || getEnvVarValue('database_dialect', env);

  const config = {
    configFileName: getEnvVarValue('config_filename', env) || 'config.json',
    configDir: getEnvVarValue('config_dir', env),
    database: {
      host: dbHost,
      port: dbPortRaw ? parseInt(dbPortRaw, 10) : undefined,
      database: dbName,
      dialect: dbDialect,
      username: dbUser,
      password: dbPass,
      sync: getEnvVarValue('database_sync', env) ? parseEnvValue(getEnvVarValue('database_sync', env)) : undefined,
      alter: getEnvVarValue('database_alter', env) ? parseEnvValue(getEnvVarValue('database_alter', env)) : undefined,
      force: getEnvVarValue('database_force', env) ? parseEnvValue(getEnvVarValue('database_force', env)) : undefined,
      maxRetries: getEnvVarValue('database_max_retries', env)
        ? parseInt(getEnvVarValue('database_max_retries', env), 10)
        : undefined,
      retryDelay: getEnvVarValue('database_retry_delay', env)
        ? parseInt(getEnvVarValue('database_retry_delay', env), 10)
        : undefined,
    },
    fileAccess: {
      type: getEnvVarValue('file_access_type', env) || 'local',
    },
  };

  const pool = {};
  if (getEnvVarValue('database_pool_max', env)) pool.max = parseInt(getEnvVarValue('database_pool_max', env), 10);
  if (getEnvVarValue('database_pool_min', env)) pool.min = parseInt(getEnvVarValue('database_pool_min', env), 10);
  if (getEnvVarValue('database_pool_acquire', env)) {
    pool.acquire = parseInt(getEnvVarValue('database_pool_acquire', env), 10);
  }
  if (getEnvVarValue('database_pool_idle', env)) pool.idle = parseInt(getEnvVarValue('database_pool_idle', env), 10);
  if (Object.keys(pool).length > 0) {
    config.database.pool = pool;
  }

  const sslRequire = getEnvVarValue('database_ssl_require', env);
  if (sslRequire !== undefined) {
    config.database.ssl = {
      require: parseEnvValue(sslRequire),
      rejectUnauthorized:
        getEnvVarValue('database_ssl_reject_unauthorized', env) !== undefined
          ? parseEnvValue(getEnvVarValue('database_ssl_reject_unauthorized', env))
          : undefined,
      ca: getEnvVarValue('database_ssl_ca', env),
    };
  }

  switch (config.fileAccess.type) {
    case 'local':
      config.fileAccess.local = {
        defaultFilePath: getEnvVarValue('file_access_local_default_file_path', env),
      };
      break;
    case 's3':
      config.fileAccess.s3 = {
        region: getEnvVarValue('file_access_s3_region', env),
        endpoint: getEnvVarValue('file_access_s3_endpoint', env),
        defaultBucketName: getEnvVarValue('file_access_s3_default_bucket_name', env),
        s3ForcePathStyle: getEnvVarValue('file_access_s3_force_path_style', env)
          ? parseEnvValue(getEnvVarValue('file_access_s3_force_path_style', env))
          : undefined,
        accessKeyId: getEnvVarValue('file_access_s3_access_key_id', env),
        secretAccessKey: getEnvVarValue('file_access_s3_secret_access_key', env),
      };
      break;
    case 'gcp': {
      const rawCreds = getEnvVarValue('file_access_gcp_credentials', env);
      config.fileAccess.gcp = {
        projectId: getEnvVarValue('file_access_gcp_project_id', env),
        credentials: rawCreds ? parseEnvValue(rawCreds) : undefined,
      };
      break;
    }
  }

  return bootstrapConfigSchema.parse(config);
}
