$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = 'D:\Project\PVZ-Heros Next\tools\android_sdk\cmdline-tools\latest\bin\sdkmanager.bat'
$psi.Arguments = '--licenses'
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.EnvironmentVariables['JAVA_HOME'] = 'D:\Project\PVZ-Heros Next\tools\jdk17'
$p = [System.Diagnostics.Process]::Start($psi)
Start-Sleep -Seconds 3
for ($i = 0; $i -lt 30; $i++) {
    $p.StandardInput.WriteLine('y')
    Start-Sleep -Milliseconds 200
}
$p.WaitForExit(20000)
$out = $p.StandardOutput.ReadToEnd()
Write-Host $out
