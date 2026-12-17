// Windows: handing an address to the default browser, and closing the app's own window (desktop uses both). Each is
// a small PowerShell script (open.ps1, close.ps1), as only Windows' own calls can bring another program's window
// forward.
//   · The browser's own program is started, with the command Windows has registered for it, rather than asking Windows
//     to open the address (explorer.exe, rundll32 url.dll, Start-Process): on a computer it refused every address at
//     accounts.google.com ("cannot find the file"), without a word from rundll32, while others opened (2026-12-16).
//   · The browser stays behind Archmarshal's window by itself, since it's started from the background: it's brought
//     forward after.
// It answers what came of it, so the page can say when a link didn't open.
use crate::base::proc::{self, Opts};
use crate::base::{Fail, Res, js};

const OPEN: &str = include_str!("open.ps1");
const CLOSE: &str = include_str!("close.ps1");

/// Runs one of the scripts and gives the last word it wrote.
async fn script(name: &str, text: &str, env: &[(&str, &str)]) -> Res<String> {
    let file = std::env::temp_dir().join(format!("archmarshal-{name}-{}.ps1", std::process::id()));
    std::fs::write(&file, text)?;
    let args =
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", &crate::base::files::text(&file)];
    let env = env.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    let ran = proc::run("powershell.exe", &args, Opts { timeout: 20_000, env, ..Opts::default() }).await;
    let _ = std::fs::remove_file(&file);
    let ran = ran?;
    if !ran.ok() {
        let err = ran.err();
        let why =
            if err.trim().is_empty() { format!("Command failed: powershell.exe {}", args.join(" ")) } else { err };
        let first = why.trim().split('\n').next().unwrap_or("").to_string();
        return Err(Fail::new(js::cut(&first, 300)));
    }
    Ok(ran.out().split_whitespace().last().unwrap_or("").to_string())
}

/// Opens an address (http or https, written out by URL) in the default browser and brings it to the front: whether it
/// could be put in front. `own`: the folder of the app's own window's profile, which is never taken for the browser.
pub async fn open_on_windows(url: &str, own: &str) -> Res<bool> {
    if !re!(r#"(?i)^https?://[^\s"]+$"#).is_match(url) {
        return Err(Fail::new("Only http and https links."));
    }
    Ok(script("open", OPEN, &[("AM_URL", url), ("AM_WINDOW", own)]).await? == "front")
}

/// Asks the app's own Edge window to close, as its X does: "closed", "none" (there was none) or "open" (it stayed).
pub async fn try_close_own_window(own: &str) -> Res<String> {
    script("close", CLOSE, &[("AM_WINDOW", own)]).await
}
/// The same; "" when the script couldn't run.
pub async fn close_own_window(own: &str) -> String {
    try_close_own_window(own).await.unwrap_or_default()
}
