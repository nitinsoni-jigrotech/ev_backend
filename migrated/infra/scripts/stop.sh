#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATED_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$MIGRATED_ROOT"

DELETE_PROC=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --delete)
      DELETE_PROC=true
      shift
      ;;
    *)
      echo "Unknown option: $1 (usage: $0 [--delete])" >&2
      exit 1
      ;;
  esac
done

if ! command -v pm2 >/dev/null 2>&1; then
  echo "pm2 not found; if running directly via 'node src/server.js', send SIGTERM/SIGINT." >&2
  exit 0
fi

PM2_APP_NAME="${PM2_APP_NAME:-ev-cms-server}"
if ! pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
  echo "PM2 process '$PM2_APP_NAME' is not currently registered."
  exit 0
fi

echo "Sending graceful stop (SIGINT) to '$PM2_APP_NAME'..."
pm2 stop "$PM2_APP_NAME"

if [[ "$DELETE_PROC" == "true" ]]; then
  pm2 delete "$PM2_APP_NAME"
fi

pm2 status "$PM2_APP_NAME" || true
