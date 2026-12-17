// Running Photon: started on a free port, kept running (again when it ends by itself, up to 3 times in 10 minutes),
// ended with Archmarshal (`end_all`).
use super::leftover::{end_leftover, free_port};
use super::{DEFAULT_PORT, photon_dirs};
use crate::base::*;
use crate::shared::maps::PhotonState;
use std::cell::RefCell;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

struct Proc {
    pid: u32,
    /// Stopped once it has ended.
    closed: Signal,
}
#[derive(Default)]
struct Run {
    now: Option<Rc<Proc>>,
    state: PhotonState,
    note: String,
    port: Option<u16>,
    /// When it ended by itself lately (more than 3 in 10 minutes: given up).
    deaths: Vec<i64>,
    want: bool,
    log: Vec<String>,
    timer: Option<Timer>,
}
thread_local! {
    static ME: RefCell<Run> = RefCell::new(Run { state: PhotonState::Stopped, ..Run::default() });
}

pub struct Now {
    pub state: PhotonState,
    pub note: String,
    pub port: Option<u16>,
    pub pid: Option<u32>,
}
pub fn photon_now() -> Now {
    ME.with_borrow(|m| Now {
        state: m.state,
        note: m.note.clone(),
        port: if m.state == PhotonState::Running { m.port } else { None },
        pid: m.now.as_ref().map(|p| p.pid),
    })
}

pub struct PhotonStart {
    pub java: String,
    pub jar: String,
    pub folder: String,
    pub port: Option<i64>,
    pub leftover: Option<i64>,
    pub on_started: Rc<dyn Fn(u16, u32)>,
}

/// Starts Photon and keeps it running (again when it ends by itself), until `stop_photon`.
pub async fn start_photon(o: PhotonStart) {
    if ME.with_borrow(|m| m.now.is_some()) {
        return;
    }
    end_leftover(o.leftover, ME.with_borrow(|m| m.now.as_ref().map(|p| p.pid)));
    ME.with_borrow_mut(|m| {
        m.want = true;
        m.deaths.clear();
        m.note.clear();
    });
    launch(Rc::new(o)).await;
}

fn hear(from: impl AsyncRead + Unpin + 'static) {
    go(async move {
        let mut lines = BufReader::new(from).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            if l.trim().is_empty() {
                continue;
            }
            ME.with_borrow_mut(|m| {
                m.log.push(l.trim().to_string());
                let n = m.log.len();
                if n > 40 {
                    m.log.drain(..n - 40);
                }
            });
        }
    });
}

async fn launch(o: Rc<PhotonStart>) {
    if !ME.with_borrow(|m| m.want) {
        return;
    }
    let dirs = photon_dirs(&o.folder);
    if !dirs.data.join("photon_data").exists() {
        ME.with_borrow_mut(|m| {
            m.state = PhotonState::Error;
            m.note = "The search database isn't in its folder.".into();
            m.want = false;
        });
        return;
    }
    let want = o.port.filter(|p| *p > 0 && *p < 65536).map_or(DEFAULT_PORT, |p| p as u16);
    let port = free_port(want);
    ME.with_borrow_mut(|m| {
        m.port = Some(port);
        m.state = PhotonState::Starting;
        m.log.clear();
    });
    let data = files::text(&dirs.data);
    let args =
        ["serve", "-data-dir", &data, "-listen-ip", "127.0.0.1", "-listen-port", &port.to_string()].map(String::from);
    // (A test stands in its own program for Java and the jar.)
    let test: Option<Vec<String>> = std::env::var("MAPS_PHOTON_TEST_CMD")
        .ok()
        .filter(|s| !s.is_empty())
        .and_then(|s| serde_json::from_str(&s).ok());
    let line = test.unwrap_or_else(|| vec![o.java.clone(), "-jar".into(), o.jar.clone()]);
    let Some((cmd, pre)) = line.split_first() else { return };
    let mut c = proc::cmd(cmd);
    c.args(pre).args(&args).current_dir(&dirs.data).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match c.spawn() {
        Ok(c) => c,
        Err(e) => {
            // (Node answers with an "error" and then "close": the same path as one that ended at once.)
            ME.with_borrow_mut(|m| m.log.push(e.to_string()));
            ended(o, None, None);
            return;
        }
    };
    let pid = child.id().unwrap_or(0);
    let p = Rc::new(Proc { pid, closed: Signal::new() });
    ME.with_borrow_mut(|m| m.now = Some(p.clone()));
    if let Some(s) = child.stdout.take() {
        hear(s);
    }
    if let Some(s) = child.stderr.take() {
        hear(s);
    }
    let (o2, p2) = (o.clone(), p.clone());
    go(async move {
        let code = child.wait().await.ok().and_then(|s| s.code());
        p2.closed.abort("ended");
        ended(o2, Some(&p2), code);
    });
    if pid != 0 {
        (o.on_started)(port, pid);
    }
    // Running once it answers (a planet's database takes a while to open).
    let began = js::now();
    go(async move {
        sleep(800).await;
        loop {
            if !ME.with_borrow(|m| m.now.as_ref().is_some_and(|x| Rc::ptr_eq(x, &p))) {
                return;
            }
            let url = format!("http://127.0.0.1:{port}/api?q=berlin&limit=1");
            let r = client::http().get(&url).timeout(std::time::Duration::from_secs(5)).send().await;
            if r.is_ok_and(|r| r.status().as_u16() < 500) {
                ME.with_borrow_mut(|m| {
                    m.state = PhotonState::Running;
                    m.deaths.retain(|t| js::now() - t < 600_000);
                });
                return;
            }
            if js::now() - began > 15 * 60_000 {
                ME.with_borrow_mut(|m| {
                    m.want = false;
                    m.note = "Search didn't answer within 15 minutes.".into();
                    m.state = PhotonState::Error;
                });
                proc::kill_tree(p.pid);
                return;
            }
            sleep(1500).await;
        }
    });
}

/// It ended (`p`: the process that did, None: it couldn't start).
fn ended(o: Rc<PhotonStart>, p: Option<&Rc<Proc>>, code: Option<i32>) {
    let again = ME.with_borrow_mut(|m| {
        if let Some(p) = p {
            if !m.now.as_ref().is_some_and(|x| Rc::ptr_eq(x, p)) {
                return false;
            }
        }
        m.now = None;
        if let Some(t) = m.timer.take() {
            t.stop();
        }
        if !m.want {
            m.state = PhotonState::Stopped;
            m.port = None;
            return false;
        }
        let code = code.map_or_else(|| "null".into(), |c| c.to_string());
        let last = m
            .log
            .iter()
            .rev()
            .find(|l| re!(r"(?i)error|exception|fail").is_match(l))
            .or(m.log.last())
            .cloned()
            .unwrap_or_else(|| format!("It ended with {code}."));
        let now = js::now();
        m.deaths.retain(|t| now - t < 600_000);
        m.deaths.push(now);
        if m.deaths.len() > 3 {
            m.state = PhotonState::Error;
            m.note = js::cut(&last, 300).to_string();
            m.port = None;
            m.want = false;
            return false;
        }
        m.state = PhotonState::Starting;
        m.note.clear();
        true
    });
    if again {
        let t = after(5000, move || {
            ME.with_borrow_mut(|m| m.timer = None);
            go(launch(o));
        });
        ME.with_borrow_mut(|m| m.timer = Some(t));
    }
}

/// Ends Photon (it stays set up).
pub async fn stop_photon() {
    let p = ME.with_borrow_mut(|m| {
        m.want = false;
        if let Some(t) = m.timer.take() {
            t.stop();
        }
        if m.now.is_none() {
            if m.state != PhotonState::Error {
                m.state = PhotonState::Stopped;
            }
            m.port = None;
        }
        m.now.clone()
    });
    let Some(p) = p else { return };
    proc::kill_tree(p.pid);
    // (One that doesn't end is ended harder after 10 seconds: kill_tree is that already.)
    let _ = tokio::time::timeout(std::time::Duration::from_secs(10), p.closed.wait()).await;
    ME.with_borrow_mut(|m| {
        m.state = PhotonState::Stopped;
        m.port = None;
    });
}
/// Ends Photon at once, as the server ends.
pub fn end_all() {
    let p = ME.with_borrow_mut(|m| {
        m.want = false;
        if let Some(t) = m.timer.take() {
            t.stop();
        }
        m.now.clone()
    });
    if let Some(p) = p {
        proc::kill_tree(p.pid);
    }
}

/// Marks an error found before Photon could start (no Java, no jar).
pub fn photon_error(note: &str) {
    ME.with_borrow_mut(|m| {
        m.state = PhotonState::Error;
        m.note = note.into();
        m.want = false;
    });
}
pub fn photon_clear() {
    ME.with_borrow_mut(|m| {
        if m.now.is_none() {
            m.state = PhotonState::Stopped;
            m.note.clear();
        }
    });
}
