// Runs a Tailscale or winget command, opening the pages it asks the person to visit.
use super::live::live;
use super::tailscale::{HTTPS_PAGE, LONG, tools};
use crate::base::*;
use std::process::Stdio;
use tokio::io::AsyncReadExt;

/// Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well. (The phone's own,
/// server/remote/'s watch: the same pages, opened the same way.) An error of the kind "ENOENT" when it isn't there.
pub async fn watch(command: &[String], args: &[&str], ms: u64) -> Res {
    let mut c = proc::cmd(&command[0]);
    c.args(&command[1..]).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = proc::own_group(&mut c).spawn()?;
    let pid = child.id().unwrap_or(0);
    live(|l| l.running = Some(pid));
    let (mut a, mut b) = (child.stdout.take(), child.stderr.take());
    let mut out = String::new();
    let (mut ba, mut bb) = ([0u8; 4096], [0u8; 4096]);
    let end = tokio::time::sleep(std::time::Duration::from_millis(ms));
    tokio::pin!(end);
    let mut ended = false;
    while a.is_some() || b.is_some() {
        let got = tokio::select! {
            n = async { a.as_mut().unwrap().read(&mut ba).await }, if a.is_some() => match n {
                Ok(n) if n > 0 => String::from_utf8_lossy(&ba[..n]).into_owned(),
                _ => { a = None; continue }
            },
            n = async { b.as_mut().unwrap().read(&mut bb).await }, if b.is_some() => match n {
                Ok(n) if n > 0 => String::from_utf8_lossy(&bb[..n]).into_owned(),
                _ => { b = None; continue }
            },
            () = &mut end, if !ended => { ended = true; proc::kill_tree(pid); continue }
        };
        out.push_str(&got);
        out = js::from(&out, -4000).to_string();
        read(&out);
    }
    let status = child.wait().await?;
    if status.success() {
        return Ok(());
    }
    let last: Vec<&str> = out.trim().split('\n').collect();
    let said = js::cut(&last[last.len().saturating_sub(3)..].join(" "), 400).to_string();
    let code = status.code().map_or_else(|| "null".into(), |c| c.to_string());
    Err(Fail::new(if said.is_empty() { format!("{} stopped ({code})", command[0]) } else { said }))
}
fn read(out: &str) {
    let Some(link) = re!(r"https://login\.tailscale\.com/\S+").find_iter(out).last().map(|m| m.as_str().to_string())
    else {
        return;
    };
    // (Tailscale's own link for HTTPS (/f/serve) can land on its sign-in page: its DNS page has that switch. The link for
    // Funnel (/f/funnel) is the page that allows Funnel itself, and is opened as it is.)
    let show = if re!(r"login\.tailscale\.com/f/serve").is_match(&link) { HTTPS_PAGE.to_string() } else { link };
    let new = live(|l| match &mut l.setup {
        Some(s) if s.link.as_deref() != Some(&show) => {
            s.link = Some(show.clone());
            true
        }
        _ => false,
    });
    if new {
        let open = tools().open;
        go(async move {
            if let Err(e) = open(show).await {
                eprintln!("The browser couldn't be opened: {}", e.message);
            }
        });
    }
}
