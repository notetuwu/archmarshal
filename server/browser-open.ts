// Windows: handing an address to the default browser, and closing the app's own window (desktop.ts uses both). Each is
// a small PowerShell script, as only Windows' own calls can bring another program's window forward.
//   · The browser's own program is started, with the command Windows has registered for it, rather than asking Windows
//     to open the address (explorer.exe, rundll32 url.dll, Start-Process): on a computer it refused every address at
//     accounts.google.com ("cannot find the file"), without a word from rundll32, while others opened (2026-12-16).
//   · The browser stays behind Archmarshal's window by itself, since it's started from the background: it's brought
//     forward after.
//   · Not `detached`: PowerShell started so from the installed app (a program without a console) never ran.
// It answers what came of it, so the page can say when a link didn't open.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OPEN = String.raw`$ErrorActionPreference = 'Stop'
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
`;

const CLOSE = String.raw`$own = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -notlike '*--type=*' -and $_.CommandLine.IndexOf('--user-data-dir=' + $env:AM_WINDOW, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
if (-not $own.Count) { 'none'; exit }
foreach ($p in $own) { $x = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($x) { [void]$x.CloseMainWindow() } }
for ($i = 0; $i -lt 40; $i++) { if (-not @($own | Where-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }).Count) { 'closed'; exit }; Start-Sleep -Milliseconds 250 }
'open'
`;

/** Runs one of the scripts and gives the last word it wrote. */
function script(name: string, text: string, env: Record<string, string>): Promise<string> {
  const file = path.join(os.tmpdir(), `archmarshal-${name}-${process.pid}.ps1`);
  fs.writeFileSync(file, text);
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file],
      { windowsHide: true, timeout: 20_000, env: { ...process.env, ...env } },
      (e, out, err) => {
        fs.rm(file, { force: true }, () => {});
        if (e)
          reject(
            new Error(
              String(err || e.message)
                .trim()
                .split("\n")[0]
                .slice(0, 300),
            ),
          );
        else resolve(String(out).trim().split(/\s+/).pop() || "");
      },
    );
  });
}

/** Opens an address (http or https, written out by URL) in the default browser and brings it to the front.
 *  `own`: the folder of the app's own window's profile, which is never taken for the browser. */
export async function openOnWindows(url: string, own: string): Promise<{ front: boolean }> {
  if (!/^https?:\/\/[^\s"]+$/i.test(url)) throw new Error("Only http and https links.");
  return { front: (await script("open", OPEN, { AM_URL: url, AM_WINDOW: own })) === "front" };
}

/** Asks the app's own Edge window to close, as its X does: "closed", "none" (there was none) or "open" (it stayed). */
export const closeOwnWindow = (own: string) => script("close", CLOSE, { AM_WINDOW: own });
