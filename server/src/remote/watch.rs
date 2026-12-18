// Running one of Tailscale's commands for the setup, opening any Tailscale page it asks the person to visit.
use super::setup::{HTTPS_PAGE, SETUP};
use super::tailscale::tools;
use crate::base::proc;
use crate::base::{Fail, Res, Value, go, js, sleep};
use futures_util::StreamExt;
use std::process::Stdio;
use tokio_util::codec::{BytesCodec, FramedRead};

/// Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well.
pub async fn watch(cmd: &[String], args: &[&str], ms: u64) -> Res {
    let Some((bin, pre)) = cmd.split_first() else { return Err(Fail::new("No program")) };
    let mut c = proc::cmd(bin);
    c.args(pre).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn()?;
    let (o, e) = (child.stdout.take(), child.stderr.take());
    let mut both = futures_util::stream::select(
        FramedRead::new(o.ok_or_else(|| Fail::new("No output"))?, BytesCodec::new()),
        FramedRead::new(e.ok_or_else(|| Fail::new("No output"))?, BytesCodec::new()),
    );
    let mut out = String::new();
    let end = sleep(ms);
    tokio::pin!(end);
    let mut ended = false;
    loop {
        tokio::select! {
            b = both.next() => match b {
                Some(Ok(b)) => {
                    out.push_str(&String::from_utf8_lossy(&b));
                    out = js::from(&out, -4000).to_string();
                    seen(&out);
                }
                Some(Err(_)) => {}
                None => break,
            },
            () = &mut end, if !ended => {
                ended = true;
                let _ = child.start_kill();
            }
        }
    }
    let code = child.wait().await.ok().and_then(|s| s.code());
    if code == Some(0) {
        return Ok(());
    }
    let lines: Vec<&str> = out.trim().split('\n').collect();
    let last = js::cut(&lines[lines.len().saturating_sub(3)..].join(" "), 400).to_string();
    let code = code.map_or("null".to_string(), |c| c.to_string());
    Err(Fail::new(if last.is_empty() { format!("{bin} stopped ({code})") } else { last }))
}
/// A Tailscale page in what it wrote: opened (once).
fn seen(out: &str) {
    let Some(link) = re!(r"https://login\.tailscale\.com/\S+").find_iter(out).last().map(|m| m.as_str()) else {
        return;
    };
    let show = if re!(r"login\.tailscale\.com/f/").is_match(link) { HTTPS_PAGE } else { link };
    let fresh = SETUP.with_borrow_mut(|s| match s {
        Some(s) if s.get("link").and_then(Value::as_str) != Some(show) => {
            s.insert("link".into(), show.into());
            true
        }
        _ => false,
    });
    if fresh {
        let open = tools().open;
        let show = show.to_string();
        go(async move {
            if let Err(e) = open(show).await {
                eprintln!("The browser couldn't be opened: {}", e.message);
            }
        });
    }
}
