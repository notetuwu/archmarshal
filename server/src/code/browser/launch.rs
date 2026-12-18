// Starting the browser itself, until it says the port it can be driven on (then connect.rs).
use super::connect::connect_page;
use super::processes::{clear, holders_of, kill_tree};
use super::state::{Browser, HEIGHT, WIDTH, home, short};
use crate::base::{Fail, Res, Signal, after, go, js, proc, sleep};
use std::cell::{Cell, RefCell};
use std::process::Stdio;
use std::rc::Rc;
use tokio::io::AsyncReadExt;

/// What the started program did meanwhile: what it said on its error output, why it failed, when it ended.
#[derive(Default)]
pub struct Heard {
    pub said: RefCell<String>,
    pub failed: RefCell<String>,
    pub ended: Cell<i64>,
    pub exited: Signal,
}
impl Heard {
    /// Its last line (but the one with the port), as `: “…”`.
    pub fn last_said(&self) -> String {
        let said = self.said.borrow();
        let lines: Vec<&str> = js::trim(&said).split('\n').filter(|x| !x.contains("DevTools listening")).collect();
        match lines.last() {
            Some(l) if !l.is_empty() => format!(": “{}”", short(l, 200)),
            _ => String::new(),
        }
    }
}

/// Starts the browser and connects to its page. Fails with why it couldn't, as one plain sentence.
pub async fn launch(chat_id: &str, bin: &str) -> Res<Rc<Browser>> {
    let name = if crate::re!(r"(?i)msedge|microsoft.edge").is_match(bin) {
        "Microsoft Edge".to_string()
    } else if crate::re!(r"(?i)chrome").is_match(bin) {
        "Google Chrome".to_string()
    } else {
        format!("The browser ({bin})")
    };
    // A folder of its own for each start: one a browser that was lost still holds can't stand in the way.
    let id = crate::re!(r"[^\w-]").replace_all(chat_id, "_");
    let dir = home().join(format!("{id}-{}", radix36(js::now())));
    let made =
        std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(dir.join("owner"), std::process::id().to_string()));
    if let Err(e) = made {
        return Err(Fail::new(format!("its folder ({}) couldn't be made: {e}.", dir.display())));
    }
    // (Edge may start itself anew, to leave a compatibility layer of Windows behind, and end the process started here
    // at once: the browser then runs on without anyone knowing it. Told not to; and if it does all the same, it's
    // found by its folder, below.)
    let mut args: Vec<String> = vec![
        "--headless=new".into(),
        "--disable-gpu".into(),
        "--remote-debugging-port=0".into(),
        format!("--user-data-dir={}", dir.display()),
        format!("--window-size={WIDTH},{HEIGHT}"),
        "--no-first-run".into(),
        "--no-default-browser-check".into(),
        "--disable-extensions".into(),
        "--disable-sync".into(),
        "--disable-background-networking".into(),
        "--disable-component-update".into(),
        "--mute-audio".into(),
        "--disable-features=Translate,msEdgeFirstRunExperience,OptimizationHints".into(),
    ];
    if name == "Microsoft Edge" {
        args.push("--edge-skip-compat-layer-relaunch".into());
    }
    args.push("about:blank".into());
    let mut c = proc::cmd(bin);
    c.args(&args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    proc::own_group(&mut c);
    let heard = Rc::new(Heard::default());
    let child_pid = match c.spawn() {
        Ok(mut child) => {
            let pid = child.id().unwrap_or(0);
            if let Some(mut err) = child.stderr.take() {
                let h = heard.clone();
                go(async move {
                    let mut buf = vec![0u8; 4096];
                    while let Ok(n) = err.read(&mut buf).await.map_err(drop) {
                        if n == 0 {
                            break;
                        }
                        let mut said = h.said.borrow_mut();
                        said.push_str(&String::from_utf8_lossy(&buf[..n]));
                        if js::len(&said) > 4000 {
                            *said = js::from(&said, -4000).to_string();
                        }
                    }
                });
            }
            let (h, name) = (heard.clone(), name.clone());
            go(async move {
                let code = child.wait().await.ok().and_then(|s| s.code());
                h.ended.set(js::now());
                if let Some(code) = code.filter(|c| *c != 0) {
                    *h.failed.borrow_mut() = format!("{name} ended as soon as it started (exit code {code})");
                }
                h.exited.abort("exited");
            });
            pid
        }
        Err(e) => {
            *heard.failed.borrow_mut() = format!("{name} couldn't be run ({e}).");
            heard.exited.abort("exited");
            0
        }
    };
    let pid = Cell::new(0u32);
    let work = async {
        // The port it chose: written into its folder once it listens (and said on its error output). (Ended without a
        // fault: it started itself anew, and that one writes the port all the same.)
        let mut port = 0u16;
        for _ in 0..150 {
            let ended = heard.ended.get();
            if port != 0 || !heard.failed.borrow().is_empty() || (ended != 0 && js::now() - ended > 10_000) {
                break;
            }
            sleep(100).await;
            let file = std::fs::read_to_string(dir.join("DevToolsActivePort")).unwrap_or_default();
            port = file.split('\n').next().unwrap_or("").trim().parse().unwrap_or(0);
            if port == 0 {
                let said = heard.said.borrow();
                let m = crate::re!(r"DevTools listening on ws://[^:]+:(\d+)/").captures(&said);
                port = m.and_then(|m| m[1].parse().ok()).unwrap_or(0);
            }
        }
        let failed = heard.failed.borrow().clone();
        if !failed.is_empty() {
            return Err(Fail::new(format!("{}{}.", failed.strip_suffix('.').unwrap_or(&failed), heard.last_said())));
        }
        if port == 0 {
            let why = format!("{name} didn't open its port for being driven within 15 seconds{}.", heard.last_said());
            return Err(Fail::new(why));
        }
        connect_page(chat_id, &name, port, child_pid, &heard, &dir, &pid).await
    };
    match work.await {
        Ok(b) => Ok(b),
        Err(e) => {
            kill_tree(pid.get());
            kill_tree(child_pid);
            // (One that started itself anew and was never heard from: found by its folder, which is this start's alone.)
            if pid.get() == 0 {
                for lost in holders_of(std::slice::from_ref(&dir)).await {
                    kill_tree(lost);
                }
            }
            after(800, move || clear(dir));
            Err(e)
        }
    }
}

/// n.toString(36)
fn radix36(mut n: i64) -> String {
    let digits = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    while n > 0 {
        out.push(digits[(n % 36) as usize]);
        n /= 36;
    }
    if out.is_empty() {
        out.push(b'0');
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}
