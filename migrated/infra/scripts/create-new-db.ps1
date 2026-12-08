<#
.SYNOPSIS
  Provisions the NEW Jakhar EV PostgreSQL database (jakhar_ev_new) with PostGIS.
  Never touches or modifies the original legacy database.
.PARAMETER FromPgDump
  Optional: exports schema-only (pg_dump --schema-only, read-only) from SOURCE_DB_NAME and loads into DB_NAME.
.PARAMETER CopyDataManualOptIn
  MANUAL OPT-IN ONLY: copies data (pg_dump --data-only --disable-triggers, read-only from SOURCE_DB_NAME)
  into the new DB. Requires MANUAL_DATA_COPY_CONFIRM=YES.
#>
param(
  [switch]$FromPgDump,
  [switch]$CopyDataManualOptIn
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$migratedRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path

function Load-DotEnv([string]$Path) {
  if (-not (Test-Path $Path)) { return }
  Get-Content $Path | ForEach-Object {
    $line = $_.Trim()
    if ($line -eq "" -or $line.StartsWith("#")) { return }
    $idx = $line.IndexOf("=")
    if ($idx -gt 0) {
      $k = $line.Substring(0, $idx).Trim()
      $v = $line.Substring($idx + 1).Trim()
      if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
        if ($v.Length -ge 2) { $v = $v.Substring(1, $v.Length - 2) }
      }
      if (-not (Test-Path "Env:$k")) {
        Set-Item -Path "Env:$k" -Value $v
      }
    }
  }
}

Push-Location $migratedRoot
try {
  Load-DotEnv (Join-Path $migratedRoot ".env")

  $targetDb = if ($env:DB_NAME) { $env:DB_NAME } else { "jakhar_ev_new" }
  $targetUser = if ($env:DB_USER) { $env:DB_USER } else { "jakhar_ev_user" }
  $targetHost = if ($env:DB_HOST) { $env:DB_HOST } else { "127.0.0.1" }
  $targetPort = if ($env:DB_PORT) { $env:DB_PORT } else { "5432" }
  $adminUser = if ($env:PG_ADMIN_USER) { $env:PG_ADMIN_USER } else { "postgres" }

  if (@("citrine", "citrine_prod", "citrine_old") -contains $targetDb.ToLower()) {
    throw "SAFETY ABORT: Refusing to target legacy database '$targetDb'. Set DB_NAME=jakhar_ev_new."
  }

  $usePgDump = $FromPgDump -or ($env:USE_PG_DUMP_SCHEMA -eq "true")

  if (-not $usePgDump) {
    Write-Host "Provisioning '$targetDb' using consolidated infra/sql/001_schema.sql + 002_seed_defaults.sql..."
    node infra/scripts/create-new-db.js
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } else {
    $srcDb = $env:SOURCE_DB_NAME
    if (-not $srcDb) {
      throw "SOURCE_DB_NAME must be set when using -FromPgDump / USE_PG_DUMP_SCHEMA=true (read-only source)."
    }
    if ($srcDb -eq $targetDb) {
      throw "SOURCE_DB_NAME ('$srcDb') must not equal target DB_NAME ('$targetDb')."
    }
    $srcHost = if ($env:SOURCE_DB_HOST) { $env:SOURCE_DB_HOST } else { $targetHost }
    $srcPort = if ($env:SOURCE_DB_PORT) { $env:SOURCE_DB_PORT } else { $targetPort }
    $srcUser = if ($env:SOURCE_DB_USER) { $env:SOURCE_DB_USER } else { $adminUser }
    $dumpFile = Join-Path $migratedRoot "infra\sql\generated_schema_dump.sql"

    Write-Host "Step 1/3: Creating empty DB '$targetDb' + PostGIS extension..."
    node infra/scripts/create-new-db.js --create-db-only --skip-seed
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "Step 2/3: Exporting read-only schema via pg_dump --schema-only from '$srcDb'..."
    $prevPgPass = $env:PGPASSWORD
    if ($env:SOURCE_DB_PASS) { $env:PGPASSWORD = $env:SOURCE_DB_PASS }
    pg_dump --schema-only --no-owner --no-privileges -h $srcHost -p $srcPort -U $srcUser -d $srcDb -f $dumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump --schema-only failed." }
    node infra/scripts/sanitize-pg-dump.js $dumpFile
    if ($LASTEXITCODE -ne 0) { throw "Failed to sanitize schema dump." }

    Write-Host "Step 3/3: Loading schema dump into '$targetDb'..."
    $env:PGPASSWORD = if ($env:PG_ADMIN_PASSWORD) { $env:PG_ADMIN_PASSWORD } else { $prevPgPass }
    psql -v ON_ERROR_STOP=1 -h $targetHost -p $targetPort -U $adminUser -d $targetDb -f $dumpFile
    if ($LASTEXITCODE -ne 0) { throw "psql failed loading schema dump." }
    if (-not $CopyDataManualOptIn) {
      psql -v ON_ERROR_STOP=1 -h $targetHost -p $targetPort -U $adminUser -d $targetDb -f (Join-Path $migratedRoot "infra\sql\002_seed_defaults.sql")
      if ($LASTEXITCODE -ne 0) { throw "psql failed loading seed defaults." }
    }
    psql -v ON_ERROR_STOP=1 -h $targetHost -p $targetPort -U $adminUser -d $targetDb -c "DO \`$`$ DECLARE r RECORD; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'spatial_ref_sys' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO \`"$targetUser\`"', r.tablename); END LOOP; FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' LOOP EXECUTE format('ALTER SEQUENCE public.%I OWNER TO \`"$targetUser\`"', r.sequence_name); END LOOP; END \`$`$; GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO `"$targetUser`"; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO `"$targetUser`";"
    if ($LASTEXITCODE -ne 0) { throw "psql failed granting privileges." }
    $env:PGPASSWORD = $prevPgPass
  }

  # Optional Data Copy — STRICTLY MANUAL OPT-IN ONLY
  if ($CopyDataManualOptIn) {
    if ($env:MANUAL_DATA_COPY_CONFIRM -ne "YES") {
      throw "MANUAL OPT-IN REQUIRED: To copy data from SOURCE_DB_NAME into '$targetDb', set MANUAL_DATA_COPY_CONFIRM=YES explicitly."
    }
    $srcDb = $env:SOURCE_DB_NAME
    if (-not $srcDb -or $srcDb -eq $targetDb) {
      throw "Valid SOURCE_DB_NAME (different from '$targetDb') is required for manual data copy."
    }
    $srcHost = if ($env:SOURCE_DB_HOST) { $env:SOURCE_DB_HOST } else { $targetHost }
    $srcPort = if ($env:SOURCE_DB_PORT) { $env:SOURCE_DB_PORT } else { $targetPort }
    $srcUser = if ($env:SOURCE_DB_USER) { $env:SOURCE_DB_USER } else { $adminUser }
    $dataFile = Join-Path $migratedRoot "infra\sql\manual_data_copy.sql"

    Write-Host "[MANUAL OPT-IN] Exporting read-only data from '$srcDb' via pg_dump --data-only --disable-triggers..."
    $prevPgPass = $env:PGPASSWORD
    if ($env:SOURCE_DB_PASS) { $env:PGPASSWORD = $env:SOURCE_DB_PASS }
    pg_dump --data-only --disable-triggers --no-owner --no-privileges -h $srcHost -p $srcPort -U $srcUser -d $srcDb -f $dataFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump --data-only failed." }
    node infra/scripts/sanitize-pg-dump.js $dataFile
    if ($LASTEXITCODE -ne 0) { throw "Failed to sanitize data dump." }

    Write-Host "[MANUAL OPT-IN] Importing data into NEW DB '$targetDb' (legacy DB untouched)..."
    $env:PGPASSWORD = if ($env:PG_ADMIN_PASSWORD) { $env:PG_ADMIN_PASSWORD } else { $prevPgPass }
    psql -v ON_ERROR_STOP=1 -h $targetHost -p $targetPort -U $adminUser -d $targetDb -f $dataFile
    if ($LASTEXITCODE -ne 0) { throw "psql data import failed." }
    psql -v ON_ERROR_STOP=1 -h $targetHost -p $targetPort -U $adminUser -d $targetDb -f (Join-Path $migratedRoot "infra\sql\003_optional_data_copy_post.sql")
    if ($LASTEXITCODE -ne 0) { throw "Sequence resync failed." }
    $env:PGPASSWORD = $prevPgPass
    Remove-Item $dataFile -ErrorAction SilentlyContinue
    Write-Host "[MANUAL OPT-IN] Data copy into '$targetDb' complete."
  }
} finally {
  Pop-Location
}
