<#
.SYNOPSIS
  Gracefully stops the CitrineOS + Jakhar EV server running under PM2 on Windows.
.EXAMPLE
  .\infra\scripts\stop.ps1
  .\infra\scripts\stop.ps1 -Delete
#>
param(
  [switch]$Delete
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$migratedRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path

Push-Location $migratedRoot
try {
  $pm2Cmd = Get-Command pm2 -ErrorAction SilentlyContinue
  if (-not $pm2Cmd) {
    Write-Warning "PM2 is not installed. If running directly via 'node src/server.js', stop with Ctrl+C."
    exit 0
  }

  $pm2Name = if ($env:PM2_APP_NAME) { $env:PM2_APP_NAME } else { "ev-cms-server" }
  $previousPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  pm2 describe $pm2Name *> $null
  $exists = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = $previousPref

  if (-not $exists) {
    Write-Host "PM2 process '$pm2Name' is not currently registered."
    exit 0
  }

  Write-Host "Sending graceful stop to '$pm2Name'..."
  pm2 stop $pm2Name
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  if ($Delete) {
    pm2 delete $pm2Name
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  pm2 status $pm2Name
} finally {
  Pop-Location
}
