$pidFile = Join-Path $PSScriptRoot '.pillpal-pids.json'
if (!(Test-Path $pidFile)) {
  Write-Host "No running PillPal PID file found."
  exit 0
}
$info = Get-Content $pidFile -Raw | ConvertFrom-Json
$targets = @(
  @{ Name = 'backend'; Id = $info.backendPid; StartTicks = $info.backendStartTicks },
  @{ Name = 'portal'; Id = $info.portalPid; StartTicks = $info.portalStartTicks }
)
foreach ($target in $targets) {
  if (!$target.Id) { continue }
  $proc = Get-Process -Id $target.Id -ErrorAction SilentlyContinue
  if (!$proc) { continue }

  $actualStartTicks = $proc.StartTime.ToUniversalTime().Ticks.ToString()
  $sameStart = $target.StartTicks -and ($actualStartTicks -eq [string]$target.StartTicks)
  if ($proc.ProcessName -ne 'node' -or !$sameStart) {
    Write-Warning "Refusing to stop PID $($target.Id): it is not the recorded PillPal $($target.Name) process."
    continue
  }
  Stop-Process -Id $target.Id -Force
}
Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
Write-Host "Stopped PillPal Backend & Staff Portal." -ForegroundColor Green
