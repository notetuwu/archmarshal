$own = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -notlike '*--type=*' -and $_.CommandLine.IndexOf('--user-data-dir=' + $env:AM_WINDOW, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
if (-not $own.Count) { 'none'; exit }
foreach ($p in $own) { $x = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($x) { [void]$x.CloseMainWindow() } }
for ($i = 0; $i -lt 40; $i++) { if (-not @($own | Where-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }).Count) { 'closed'; exit }; Start-Sleep -Milliseconds 250 }
'open'
