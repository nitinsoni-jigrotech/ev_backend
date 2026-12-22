export default {
  apps: [
    {
      name: process.env.PM2_APP_NAME || 'ev-cms-server',
      script: './src/server.js',
      cwd: '.',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      kill_timeout: 30000,
      listen_timeout: 15000,
      merge_logs: true,
      out_file: './logs/pm2-out.log',
      error_file: './logs/pm2-error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      env: {
        NODE_ENV: 'development',
        APP_ENV: 'local',
        APP_NAME: 'all',
        PORT: 8080,
      },
      env_production: {
        NODE_ENV: 'production',
        APP_ENV: 'production',
        APP_NAME: 'all',
        PORT: 8080,
      },
    },
  ],
};
