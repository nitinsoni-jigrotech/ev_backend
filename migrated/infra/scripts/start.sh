#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATED_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$MIGRATED_ROOT"

MODE="${START_MODE:-pm2}"
ENV_NAME="${APP_ENV_MODE:-production}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="${2:?Missing value for --mode}"
      shift 2
      ;;
    --env)
      ENV_NAME="${2:?Missing value for --env}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1 (usage: $0 [--mode pm2|node] [--env production|development])" >&2
      exit 1
      ;;
  esac
done

PM2_APP_NAME="${PM2_APP_NAME:-ev-cms-server}"
if [[ ! -f "$MIGRATED_ROOT/.env" ]]; then
  echo "ERROR: Missing $MIGRATED_ROOT/.env. Copy .env.example to .env and configure DB_NAME and JWT_SECRET first." >&2
  exit 1
fi

mkdir -p "$MIGRATED_ROOT/logs" "$MIGRATED_ROOT/uploads" "$MIGRATED_ROOT/data"
export APP_NAME="all"

if [[ "$MODE" == "node" ]]; then
  export NODE_ENV="$ENV_NAME"
  if [[ "$ENV_NAME" == "development" ]]; then
    echo "Starting $PM2_APP_NAME in direct Node watch mode (APP_NAME=all)..."
    exec node --watch src/server.js
  else
    echo "Starting $PM2_APP_NAME in direct Node mode (APP_NAME=all)..."
    exec node src/server.js
  fi
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "ERROR: pm2 is not installed. Run 'npm install -g pm2' or use '--mode node'." >&2
  exit 1
fi

echo "Starting $PM2_APP_NAME via PM2 (env=$ENV_NAME, APP_NAME=all, single process)..."
if [[ "$ENV_NAME" == "production" ]]; then
  pm2 startOrReload ecosystem.config.js --env production --update-env
else
  pm2 startOrReload ecosystem.config.js --update-env
fi

pm2 status "$PM2_APP_NAME"
