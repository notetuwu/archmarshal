// The small scripts that swap the new files in once this program has exited, and start the new version without a
// window. Their text stays as the TypeScript wrote it: an installed copy updates to a Node-based release and back.
use super::launch::q;

/// What a swap is made of: the paths, as text, and the process to wait for.
pub struct Swap {
    pub log: String,
    /// What's replaced: the .app on macOS, the program's folder otherwise.
    pub target: String,
    pub home: String,
    /// From the staging folder to where they go.
    pub items: Vec<(String, String)>,
    pub failed: String,
    pub start: String,
    pub stage: String,
    pub pid: u32,
    pub mac: bool,
}

// (Each line as install.ts had it; @@…@@ is what's filled in. Lines are joined with CRLF.)
const PS1: &str = r#"Start-Transcript -Append -Path @@LOG@@ | Out-Null
Set-Location -LiteralPath @@DIR@@
$app = @@APP@@
$all = @(Get-CimInstance Win32_Process)
$kids = @(); $next = @(@@PID@@); while ($next.Count) { $found = @($all | Where-Object { $next -contains $_.ParentProcessId -and $_.ProcessId -ne $PID }); $kids += $found; $next = @($found | ForEach-Object { $_.ProcessId }) }
$waited = 0; while (Get-Process -Id @@PID@@ -ErrorAction SilentlyContinue) { if ($waited -ge 300) { "The version before didn't close by itself: ending it"; Stop-Process -Id @@PID@@ -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; break }; $waited++; Start-Sleep -Milliseconds 200 }
function Stop-One($p, $why) { if (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue) { "Ending $($p.Name) ($($p.ProcessId)): $why"; Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
function Stop-FromApp { Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (($_.ExecutablePath -and $_.ExecutablePath.StartsWith($app + '\', 'OrdinalIgnoreCase')) -or ($_.CommandLine -and $_.CommandLine.IndexOf($app + '\', [StringComparison]::OrdinalIgnoreCase) -ge 0)) } | ForEach-Object { Stop-One $_ 'it runs from the app folder' }; Start-Sleep -Milliseconds 500 }
function Stop-LeftBehind { $kids | Where-Object { $_.Name -ne 'msedge.exe' } | ForEach-Object { Stop-One $_ 'the version before started it and left it running' }; Start-Sleep -Milliseconds 500 }
Stop-FromApp
function Move-Retrying($from, $to) { for ($i = 0; $i -lt 120; $i++) { try { if (Test-Path -LiteralPath $from -PathType Container) { [System.IO.Directory]::Move($from, $to) } else { [System.IO.File]::Move($from, $to) }; return } catch { if ($i -eq 9) { Stop-FromApp; Stop-LeftBehind } elseif ($i % 20 -eq 19) { Stop-FromApp }; Start-Sleep -Milliseconds 500 } }; throw "Couldn't move $from" }
$from = @@FROM@@; $to = @@TO@@; $done = 0
try {
  for ($k = 0; $k -lt $to.Count; $k++) {
    Remove-Item -LiteralPath ($to[$k] + '.old') -Recurse -Force -ErrorAction SilentlyContinue
    Move-Retrying $to[$k] ($to[$k] + '.old'); $done = $k + 1
    Move-Retrying $from[$k] $to[$k]
  }
} catch {
  "Update failed: $_"
  "$_" | Out-File -Encoding utf8 @@FAILED@@
  for ($k = $done - 1; $k -ge 0; $k--) { if (Test-Path -LiteralPath ($to[$k] + '.old')) { Remove-Item -LiteralPath $to[$k] -Recurse -Force -ErrorAction SilentlyContinue; try { Move-Retrying ($to[$k] + '.old') $to[$k] } catch { "Couldn't put back $($to[$k]): $_" } } }
}
Start-Process -FilePath @@START@@ -ArgumentList '--no-window'
Start-Sleep -Seconds 5
foreach ($t in $to) { Remove-Item -LiteralPath ($t + '.old') -Recurse -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath @@STAGE@@ -Recurse -Force -ErrorAction SilentlyContinue"#;

/// The PowerShell script (Windows).
pub fn windows_script(s: &Swap) -> String {
    let w = |p: &str| q(p, true);
    let list = |k: usize| {
        let all: Vec<String> = s.items.iter().map(|x| w(if k == 0 { &x.0 } else { &x.1 })).collect();
        format!("@({})", all.join(", "))
    };
    let fill = [
        ("@@LOG@@", w(&s.log)),
        ("@@DIR@@", w(&parent(&s.target))),
        ("@@APP@@", w(&join(&s.home, "app"))),
        ("@@PID@@", s.pid.to_string()),
        ("@@FROM@@", list(0)),
        ("@@TO@@", list(1)),
        ("@@FAILED@@", w(&s.failed)),
        ("@@START@@", w(&s.start)),
        ("@@STAGE@@", w(&s.stage)),
    ];
    let lines: Vec<String> = PS1
        .lines()
        .map(|l| fill.iter().fold(l.to_string(), |l, (k, v)| if l.contains(k) { l.replace(k, v) } else { l }))
        .collect();
    lines.join("\r\n")
}

/// The sh script (macOS, Linux).
pub fn sh_script(s: &Swap) -> String {
    let p = |t: &str| q(t, false);
    let old = |t: &str| p(&format!("{t}.old"));
    let mut lines = vec![
        format!("exec >> {} 2>&1", p(&s.log)),
        format!("cd {}", p(&parent(&s.target))),
        format!("while kill -0 {} 2>/dev/null; do sleep 0.2; done", s.pid),
        // (Each one swapped, or else what was moved goes back, and the version before starts again; the page is told.)
        "ok=1".to_string(),
    ];
    for (from, to) in &s.items {
        lines.push(format!(
            "if [ $ok = 1 ]; then rm -rf {o}; if mv {t} {o}; then mv {f} {t} || {{ mv {o} {t}; ok=0; }}; else ok=0; fi; fi",
            o = old(to),
            t = p(to),
            f = p(from)
        ));
    }
    let back: Vec<String> = s
        .items
        .iter()
        .map(|(_, to)| format!("[ -e {o} ] && rm -rf {t} && mv {o} {t}", o = old(to), t = p(to)))
        .collect();
    lines.push(format!(
        "if [ $ok = 0 ]; then echo \"A file couldn't be moved.\" > {}; {}; fi",
        p(&s.failed),
        back.join("; ")
    ));
    if s.mac {
        lines.push(format!("xattr -dr com.apple.quarantine {} 2>/dev/null", p(&s.target)));
    }
    lines.push(format!("{} --no-window &", p(&s.start)));
    lines.push("sleep 5".into());
    lines.extend(s.items.iter().map(|(_, to)| format!("rm -rf {}", old(to))));
    lines.push(format!("rm -rf {}", p(&s.stage)));
    lines.join("\n")
}

/// path.dirname, of text.
fn parent(p: &str) -> String {
    std::path::Path::new(p).parent().map(crate::base::files::text).unwrap_or_else(|| p.to_string())
}
fn join(p: &str, name: &str) -> String {
    crate::base::files::text(std::path::Path::new(p).join(name))
}
