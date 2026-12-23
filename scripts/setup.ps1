$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Write-Host "=== PillPal Setup ===" -ForegroundColor Cyan

Push-Location (Join-Path $root 'backend')
if (!(Test-Path '.env')) {
  Copy-Item '.env.example' '.env'
  Write-Host "Created backend/.env from .env.example (edit DATABASE_URL / secrets before production)."
}
Write-Host "Installing backend dependencies..."
npm ci
if ($LASTEXITCODE -ne 0) { throw "backend npm ci failed" }

Write-Host "Running schema check..."
npm run db:check
if ($LASTEXITCODE -ne 0) { throw "backend db:check failed" }
Pop-Location

if (Get-Command flutter -ErrorAction SilentlyContinue) {
  Write-Host "Installing Flutter mobile dependencies..."
  Push-Location (Join-Path $root 'mobile')
  flutter pub get
  Pop-Location
} else {
  Write-Host "Flutter CLI not on PATH; skipping 'flutter pub get'. Install Flutter 3.50.2+ to run mobile." -ForegroundColor Yellow
}

Write-Host "Setup complete." -ForegroundColor Green
