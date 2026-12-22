<#
.SYNOPSIS
  Starts the CitrineOS + Jakhar EV server natively on Windows (PM2 single-process or direct Node.js).
.EXAMPLE
  .\infra\scripts\start.ps1
  .\infra\scripts\start.ps1 -Mode node -Env development
#>
param(
  [ValidateSet("pm2", "node")]
  [string]$Mode = "pm2",

  [ValidateSet("production", "development")]
  [string]$Env = "production"
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$migratedRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path

Push-Location $migratedRoot
try {
  $envFile = Join-Path $migratedRoot ".env"
  $pm2Name = if ($env:PM2_APP_NAME) { $env:PM2_APP_NAME } else { "ev-cms-server" }
  if (-not (Test-Path $envFile)) {
    throw "Missing .env file at $envFile. Copy .env.example to .env and configure DB_NAME and JWT_SECRET first."
  }

  foreach ($dir in @("logs", "uploads", "data")) {
    $fullDir = Join-Path $migratedRoot $dir
    if (-not (Test-Path $fullDir)) {
      New-Item -ItemType Directory -Path $fullDir -Force | Out-Null
    }
  }

  $env:APP_NAME = "all"

  if ($Mode -eq "node") {
    $env:NODE_ENV = $Env
    if ($Env -eq "development") {
      Write-Host "Starting $pm2Name in direct Node watch mode (APP_NAME=all)..."
      node --watch src/server.js
    } else {
      Write-Host "Starting $pm2Name in direct Node mode (APP_NAME=all)..."
      node src/server.js
    }
    exit $LASTEXITCODE
  }

  $pm2Cmd = Get-Command pm2 -ErrorAction SilentlyContinue
  if (-not $pm2Cmd) {
    throw "PM2 is not installed globally. Install with 'npm install -g pm2' or run with '-Mode node'."
  }

  Write-Host "Starting $pm2Name via PM2 (env=$Env, APP_NAME=all, single process)..."
  if ($Env -eq "production") {
    pm2 startOrReload ecosystem.config.js --env production --update-env
  } else {
    pm2 startOrReload ecosystem.config.js --update-env
  }
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  pm2 status $pm2Name
} finally {
  Pop-Location
}
