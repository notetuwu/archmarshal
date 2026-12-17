// Game mode's looking: one hidden PowerShell that says every few seconds which game runs (Steam's, one Windows noted
// as a game, one the person added), and the programs with a window now, to add one from.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

/** `key`: what "Not a game" is kept by (a program's path, or "steam:<id>"). */
export interface Game {
  key: string;
  name: string;
}
export const WIN = process.platform === "win32";
const EVERY_S = 4;

// ---- Looking -----------------------------------------------------------------------------------------------------------

// (One line a look: the key, a tab, the name; "-" for none. It ends by itself when Archmarshal is gone.)
const LOOK = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$mine = @($env:GAME_EXTRA -split '\\|' | Where-Object { $_ })
$not = @($env:GAME_NOT -split '\\|' | Where-Object { $_ })
$known = @{}; $turn = 0
while ($true) {
  if (-not (Get-Process -Id $env:GAME_PARENT)) { exit }
  if ($turn % 15 -eq 0) {
    $known = @{}
    foreach ($m in $mine) { $known[[IO.Path]::GetFileNameWithoutExtension($m)] += @($m) }
    foreach ($k in Get-ChildItem 'HKCU:\\System\\GameConfigStore\\Children') { $f = (Get-ItemProperty $k.PSPath).MatchedExeFullPath; if ($f) { $known[[IO.Path]::GetFileNameWithoutExtension($f)] += @($f) } }
  }
  $turn++
  $hit = '-'
  foreach ($p in [Diagnostics.Process]::GetProcesses()) {
    $want = $known[$p.ProcessName]
    if (-not $want) { continue }
    $at = $p.Path
    $ok = $false
    foreach ($w in $want) { if ($w -notmatch '[\\\\/]' -or $w -eq $at -or -not $at) { $ok = $true } }
    $key = $(if ($at) { $at } else { $p.ProcessName + '.exe' })
    if (-not $ok -or $not -contains $key) { continue }
    $title = $(if ($at) { [Diagnostics.FileVersionInfo]::GetVersionInfo($at).FileDescription })
    $hit = $key + [char]9 + $(if ($title) { $title } else { $p.ProcessName }); break
  }
  if ($hit -eq '-') {
    $id = (Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam').RunningAppID
    if ($id -and $not -notcontains "steam:$id") { $n = (Get-ItemProperty "HKCU:\\Software\\Valve\\Steam\\Apps\\$id").Name; $hit = "steam:$id" + [char]9 + $(if ($n) { $n } else { 'Steam' }) }
  }
  [Console]::Out.WriteLine($hit)
  Start-Sleep -Seconds ${EVERY_S}
}`;
export function lineOf(line: string): Game | null {
  const [key, name] = line.trim().split("\t");
  return key && key !== "-" ? { key: key.slice(0, 500), name: (name || path.basename(key)).trim().slice(0, 80) } : null;
}
/** Starts looking; `tell` gets each look. Returns what ends it. Tests put their own in. */
export const eyes = {
  watch(extra: string[], not: string[], tell: (g: Game | null) => void, gone: () => void): () => void {
    const child: ChildProcess = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", LOOK], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GAME_EXTRA: extra.join("|"), GAME_NOT: not.join("|"), GAME_PARENT: String(process.pid) },
    });
    let rest = "",
      ended = false;
    child.stdout!.setEncoding("utf8").on("data", (d: string) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop() || "";
      const last = lines.filter((l) => l.trim()).at(-1);
      if (last && !ended) tell(lineOf(last));
    });
    const over = () => {
      if (!ended) {
        ended = true;
        gone();
      }
    };
    child.on("error", over);
    child.on("close", over);
    return () => {
      ended = true;
      child.kill();
    };
  },
};

/** The programs with a window now, to pick one to add. */
export function running(): Promise<{ name: string; path: string }[]> {
  if (!WIN) return Promise.resolve([]);
  const script =
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path } | Sort-Object Path -Unique | ForEach-Object { $d = $_.MainModule.FileVersionInfo.FileDescription; "$($_.Path)`t$(if ($d) { $d } else { $_.ProcessName })" }';
  return new Promise((done) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15_000, maxBuffer: 4e6 },
      (_e, out) =>
        done(
          String(out || "")
            .split(/\r?\n/)
            .map(lineOf)
            .filter((g): g is Game => !!g)
            .map((g) => ({ name: g.name, path: g.key }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
    ),
  );
}
