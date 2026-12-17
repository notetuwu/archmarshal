$ErrorActionPreference = 'Stop'
$url = $env:AM_URL
Add-Type -Namespace AM -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);
'@
$scheme = ([uri]$url).Scheme
$prog = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\$scheme\UserChoice" -ErrorAction SilentlyContinue).ProgId
$cmd = if ($prog) { (Get-ItemProperty -LiteralPath "Registry::HKEY_CLASSES_ROOT\$prog\shell\open\command" -ErrorAction SilentlyContinue).'(default)' }
if ("$cmd" -match '^\s*(?:"([^"]+)"|(\S+))\s+(.*%1.*)$') {
  $exe = [Environment]::ExpandEnvironmentVariables("$($matches[1])$($matches[2])"); $rest = $matches[3]
  Start-Process -FilePath $exe -ArgumentList $rest.Replace('%1', $url)
} else {
  # (A browser from the Store has no command of its own there: Windows is asked after all.)
  Start-Process $url; 'opened'; exit
}
$name = [IO.Path]::GetFileNameWithoutExtension($exe)
# (With Edge as the default browser, Archmarshal's own window is one of Edge's too: not that one.)
$own = @(Get-CimInstance Win32_Process -Filter "Name='$name.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($env:AM_WINDOW, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | ForEach-Object { $_.ProcessId })
Start-Sleep -Milliseconds 300
for ($i = 0; $i -lt 16; $i++) {
  $w = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $own -notcontains $_.Id } | Select-Object -First 1
  if ($w) {
    $h = $w.MainWindowHandle
    if ([AM.U]::GetForegroundWindow() -eq $h) { 'front'; exit }
    if ([AM.U]::IsIconic($h)) { [void][AM.U]::ShowWindow($h, 9) }
    # (Windows lets a program put a window in front only after a key was pressed in it: an Alt, let go at once.)
    [AM.U]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [AM.U]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    [void][AM.U]::SetForegroundWindow($h)
  }
  Start-Sleep -Milliseconds 250
}
'opened'
