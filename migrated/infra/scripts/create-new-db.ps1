# Creates the new Jakhar EV PostgreSQL database (never touches legacy DB)
$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$migratedRoot = Resolve-Path (Join-Path $scriptDir "..\..")
Push-Location $migratedRoot
try {
  node infra/scripts/create-new-db.js
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
