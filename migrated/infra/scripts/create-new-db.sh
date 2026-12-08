#!/usr/bin/env bash
set -euo pipefail

# Provisions the NEW Jakhar EV PostgreSQL database (jakhar_ev_new) with PostGIS.
# Never touches or modifies the original legacy database.
#
# Usage:
#   ./infra/scripts/create-new-db.sh
#   SOURCE_DB_NAME=citrine ./infra/scripts/create-new-db.sh --from-pg-dump
#   SOURCE_DB_NAME=citrine MANUAL_DATA_COPY_CONFIRM=YES ./infra/scripts/create-new-db.sh --copy-data-manual-opt-in

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATED_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$MIGRATED_ROOT"

if [[ -f "$MIGRATED_ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$MIGRATED_ROOT/.env"
  set +a
fi

FROM_PG_DUMP="${USE_PG_DUMP_SCHEMA:-false}"
COPY_DATA_OPT_IN="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-pg-dump)
      FROM_PG_DUMP="true"
      shift
      ;;
    --copy-data-manual-opt-in)
      COPY_DATA_OPT_IN="true"
      shift
      ;;
    *)
      echo "Unknown option: $1 (usage: $0 [--from-pg-dump] [--copy-data-manual-opt-in])" >&2
      exit 1
      ;;
  esac
done

TARGET_DB="${DB_NAME:-jakhar_ev_new}"
TARGET_USER="${DB_USER:-jakhar_ev_user}"
TARGET_HOST="${DB_HOST:-127.0.0.1}"
TARGET_PORT="${DB_PORT:-5432}"
ADMIN_USER="${PG_ADMIN_USER:-postgres}"

case "${TARGET_DB,,}" in
  citrine|citrine_prod|citrine_old)
    echo "SAFETY ABORT: Refusing to target legacy database '$TARGET_DB'. Set DB_NAME=jakhar_ev_new." >&2
    exit 1
    ;;
esac

if [[ "$FROM_PG_DUMP" != "true" ]]; then
  echo "Provisioning '$TARGET_DB' using consolidated infra/sql/001_schema.sql + 002_seed_defaults.sql..."
  node infra/scripts/create-new-db.js
else
  SRC_DB="${SOURCE_DB_NAME:-}"
  if [[ -z "$SRC_DB" ]]; then
    echo "ERROR: SOURCE_DB_NAME must be set when using --from-pg-dump (read-only source)." >&2
    exit 1
  fi
  if [[ "$SRC_DB" == "$TARGET_DB" ]]; then
    echo "ERROR: SOURCE_DB_NAME ('$SRC_DB') must not equal target DB_NAME ('$TARGET_DB')." >&2
    exit 1
  fi

  SRC_HOST="${SOURCE_DB_HOST:-$TARGET_HOST}"
  SRC_PORT="${SOURCE_DB_PORT:-$TARGET_PORT}"
  SRC_USER="${SOURCE_DB_USER:-$ADMIN_USER}"
  DUMP_FILE="$MIGRATED_ROOT/infra/sql/generated_schema_dump.sql"

  echo "Step 1/3: Creating empty DB '$TARGET_DB' + PostGIS extension..."
  node infra/scripts/create-new-db.js --create-db-only --skip-seed

  echo "Step 2/3: Exporting read-only schema via pg_dump --schema-only from '$SRC_DB'..."
  PGPASSWORD="${SOURCE_DB_PASS:-${PGPASSWORD:-}}" pg_dump --schema-only --no-owner --no-privileges \
    -h "$SRC_HOST" -p "$SRC_PORT" -U "$SRC_USER" -d "$SRC_DB" -f "$DUMP_FILE"
  node infra/scripts/sanitize-pg-dump.js "$DUMP_FILE"

  echo "Step 3/3: Loading schema dump into '$TARGET_DB'..."
  PGPASSWORD="${PG_ADMIN_PASSWORD:-${PGPASSWORD:-}}" psql -v ON_ERROR_STOP=1 \
    -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$ADMIN_USER" -d "$TARGET_DB" -f "$DUMP_FILE"
  if [[ "$COPY_DATA_OPT_IN" != "true" ]]; then
    PGPASSWORD="${PG_ADMIN_PASSWORD:-${PGPASSWORD:-}}" psql -v ON_ERROR_STOP=1 \
      -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$ADMIN_USER" -d "$TARGET_DB" -f "$MIGRATED_ROOT/infra/sql/002_seed_defaults.sql"
  fi
  PGPASSWORD="${PG_ADMIN_PASSWORD:-${PGPASSWORD:-}}" psql -v ON_ERROR_STOP=1 \
    -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$ADMIN_USER" -d "$TARGET_DB" \
    -c "DO \$\$ DECLARE r RECORD; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'spatial_ref_sys' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO \"$TARGET_USER\"', r.tablename); END LOOP; FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' LOOP EXECUTE format('ALTER SEQUENCE public.%I OWNER TO \"$TARGET_USER\"', r.sequence_name); END LOOP; END \$\$; GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO \"$TARGET_USER\"; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO \"$TARGET_USER\";"
fi

# Optional Data Copy — STRICTLY MANUAL OPT-IN ONLY
if [[ "$COPY_DATA_OPT_IN" == "true" ]]; then
  if [[ "${MANUAL_DATA_COPY_CONFIRM:-NO}" != "YES" ]]; then
    echo "MANUAL OPT-IN REQUIRED: Set MANUAL_DATA_COPY_CONFIRM=YES to copy data from SOURCE_DB_NAME into '$TARGET_DB'." >&2
    exit 1
  fi
  SRC_DB="${SOURCE_DB_NAME:-}"
  if [[ -z "$SRC_DB" || "$SRC_DB" == "$TARGET_DB" ]]; then
    echo "ERROR: Valid SOURCE_DB_NAME (different from '$TARGET_DB') is required for manual data copy." >&2
    exit 1
  fi
  SRC_HOST="${SOURCE_DB_HOST:-$TARGET_HOST}"
  SRC_PORT="${SOURCE_DB_PORT:-$TARGET_PORT}"
  SRC_USER="${SOURCE_DB_USER:-$ADMIN_USER}"
  DATA_FILE="$MIGRATED_ROOT/infra/sql/manual_data_copy.sql"

  echo "[MANUAL OPT-IN] Exporting read-only data from '$SRC_DB' via pg_dump --data-only --disable-triggers..."
  PGPASSWORD="${SOURCE_DB_PASS:-${PGPASSWORD:-}}" pg_dump --data-only --disable-triggers --no-owner --no-privileges \
    -h "$SRC_HOST" -p "$SRC_PORT" -U "$SRC_USER" -d "$SRC_DB" -f "$DATA_FILE"
  node infra/scripts/sanitize-pg-dump.js "$DATA_FILE"

  echo "[MANUAL OPT-IN] Importing data into NEW DB '$TARGET_DB' (legacy DB untouched)..."
  PGPASSWORD="${PG_ADMIN_PASSWORD:-${PGPASSWORD:-}}" psql -v ON_ERROR_STOP=1 \
    -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$ADMIN_USER" -d "$TARGET_DB" -f "$DATA_FILE"
  PGPASSWORD="${PG_ADMIN_PASSWORD:-${PGPASSWORD:-}}" psql -v ON_ERROR_STOP=1 \
    -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$ADMIN_USER" -d "$TARGET_DB" -f "$MIGRATED_ROOT/infra/sql/003_optional_data_copy_post.sql"
  rm -f "$DATA_FILE"
  echo "[MANUAL OPT-IN] Data copy into '$TARGET_DB' complete."
fi
