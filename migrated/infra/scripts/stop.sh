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

if ! pm2 describe jakhar-ev-server >/dev/null 2>&1; then
  echo "PM2 process 'jakhar-ev-server' is not currently registered."
  exit 0
fi

echo "Sending graceful stop (SIGINT) to 'jakhar-ev-server'..."
pm2 stop jakhar-ev-server

if [[ "$DELETE_PROC" == "true" ]]; then
  pm2 delete jakhar-ev-server
fi

pm2 status jakhar-ev-server || true
