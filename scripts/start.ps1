param(
  [int]$ApiPort = 3000,
  [int]$PortalPort = 4173,
  [string]$DatabaseUrl = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $PSScriptRoot '.pillpal-pids.json'

if (Test-Path $pidFile) {
  Write-Host "Stopping previous PillPal processes..."
  & (Join-Path $PSScriptRoot 'stop.ps1')
}

$backendDir = Join-Path $root 'backend'
$portalDir = Join-Path $root 'portal'

if ($DatabaseUrl) {
  Write-Host "Applying pending PostgreSQL migrations..."
  $previousDatabaseUrl = $env:DATABASE_URL
  try {
    $env:DATABASE_URL = $DatabaseUrl
    Push-Location $backendDir
    npm run db:migrate
    if ($LASTEXITCODE -ne 0) { throw "Database migration failed" }
  } finally {
    Pop-Location
    if ($null -eq $previousDatabaseUrl) {
      Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
    } else {
      $env:DATABASE_URL = $previousDatabaseUrl
    }
  }
}

$backendEnv = @{
  PORT = "$ApiPort"
  PUBLIC_BASE_URL = "http://localhost:$ApiPort"
  CORS_ORIGINS = "http://localhost:$PortalPort,http://127.0.0.1:$PortalPort,http://localhost:$ApiPort"
  SEED_DEMO = 'true'
  ENABLE_DEMO = 'true'
}
if ($DatabaseUrl) { $backendEnv['DATABASE_URL'] = $DatabaseUrl }

$psiB = New-Object System.Diagnostics.ProcessStartInfo
$psiB.FileName = 'node'
$psiB.Arguments = 'src/server.js'
$psiB.WorkingDirectory = $backendDir
$psiB.UseShellExecute = $false
foreach ($k in $backendEnv.Keys) { $psiB.EnvironmentVariables[$k] = $backendEnv[$k] }
$procB = [System.Diagnostics.Process]::Start($psiB)

$psiP = New-Object System.Diagnostics.ProcessStartInfo
$psiP.FileName = 'node'
$psiP.Arguments = 'server.js'
$psiP.WorkingDirectory = $portalDir
$psiP.UseShellExecute = $false
$psiP.EnvironmentVariables['PORTAL_PORT'] = "$PortalPort"
$psiP.EnvironmentVariables['API_BASE_URL'] = "http://localhost:$ApiPort"
$procP = [System.Diagnostics.Process]::Start($psiP)

@{
  backendPid = $procB.Id
  backendStartTicks = $procB.StartTime.ToUniversalTime().Ticks.ToString()
  portalPid = $procP.Id
  portalStartTicks = $procP.StartTime.ToUniversalTime().Ticks.ToString()
  apiPort = $ApiPort
  portalPort = $PortalPort
} | ConvertTo-Json | Set-Content $pidFile
Write-Host "PillPal Backend running on http://localhost:$ApiPort (PID $($procB.Id))" -ForegroundColor Green
Write-Host "PillPal Staff Portal running on http://localhost:$PortalPort (PID $($procP.Id))" -ForegroundColor Green
Write-Host "Run mobile app with: cd mobile; flutter run --dart-define=API_URL=http://localhost:$ApiPort"
