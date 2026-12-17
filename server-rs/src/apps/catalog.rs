// The apps the portal knows where to get: each with its GitHub repository and how it's built and started. Installing
// one downloads it (git clone) into data/apps, builds it, adds it to the list with its start command (so the portal
// starts it from then on), and starts it. Updating one that was installed this way pulls the newest version, builds
// it and restarts it. It runs in the background, so the page polls GET /api/apps/catalog.
use super::{live_apps, restart_app, start_app};
use crate::base::*;
use crate::store::{read_settings, write_settings};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncRead, AsyncReadExt};

struct CatalogApp {
    /// The id its manifest gives (how one that's in the list already is recognised).
    id: &'static str,
    name: &'static str,
    description: &'static str,
    icon: &'static str,
    /// Its GitHub page; cloned from there.
    repo: &'static str,
    /// Where it answers once started.
    url: &'static str,
    /// Run in its folder after downloading, in order.
    build: &'static [&'static str],
    /// Starts it (in its folder).
    start: &'static str,
}
const CATALOG: &[CatalogApp] = &[CatalogApp {
    id: "trip",
    name: "Trip planner",
    icon: "map",
    description: "Plans trips day by day on a map: routes, stays, costs and bookings.",
    repo: "https://github.com/notetuwu/trip-planner",
    url: "http://127.0.0.1:5173",
    build: &["npm install", "npm run build"],
    start: "node dist/server/main.js",
}];

fn dir_of(a: &CatalogApp) -> PathBuf {
    crate::store::data().join("apps").join(a.repo.rsplit('/').next().unwrap_or(""))
}
fn installed(a: &CatalogApp) -> bool {
    dir_of(a).join(".git").exists()
}

#[derive(Clone, Default, Serialize)]
struct Job {
    action: &'static str,
    step: String,
    log: Vec<String>,
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}
type JobRef = Rc<RefCell<Job>>;
thread_local! {
    static JOBS: RefCell<HashMap<&'static str, JobRef>> = RefCell::default();
}
fn step(j: &JobRef, s: String) {
    j.borrow_mut().step = s;
}

/// Runs one command in a folder, hidden, keeping the last lines it prints; fails with them when it does.
async fn run(j: &JobRef, command: &str, cwd: &std::path::Path) -> Res {
    let mut c = proc::shell(command);
    c.current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| fail!("Couldn't run \"{command}\": {}", Fail::from(e).message))?;
    let (out, err) = (child.stdout.take(), child.stderr.take());
    tokio::join!(keep(j, out), keep(j, err));
    let code = child.wait().await?;
    if code.success() {
        return Ok(());
    }
    let log = j.borrow().log.clone();
    bail!("\"{command}\" failed:\n{}", log[log.len().saturating_sub(6)..].join("\n"))
}
async fn keep(j: &JobRef, from: Option<impl AsyncRead + Unpin>) {
    let Some(mut from) = from else { return };
    let mut buf = vec![0u8; 16 << 10];
    while let Ok(n @ 1..) = from.read(&mut buf).await {
        let chunk = String::from_utf8_lossy(&buf[..n]).into_owned();
        let mut job = j.borrow_mut();
        for line in re!(r"\r?\n").split(&chunk) {
            if !js::trim(line).is_empty() {
                job.log.push(js::cut(js::trim(line), 300).to_string());
            }
        }
        let over = job.log.len().saturating_sub(30);
        job.log.drain(..over);
    }
}

async fn work(a: &'static CatalogApp, j: &JobRef) -> Res {
    let dir = dir_of(a);
    if j.borrow().action == "update" {
        step(j, "Getting the newest version…".into());
        run(j, "git pull --ff-only", &dir).await?;
    } else if !installed(a) {
        let parent = dir.parent().map(PathBuf::from).unwrap_or_default();
        std::fs::create_dir_all(&parent)?;
        step(j, format!("Downloading {} from GitHub…", a.name));
        let line = format!("git clone --depth 1 {} \"{}\"", a.repo, files::text(&dir));
        if let Err(e) = run(j, &line, &parent).await {
            if re!(r"(?i)not recognized|not found|ENOENT").is_match(&e.message) {
                bail!("Git is needed to download it and wasn't found: install Git (git-scm.com), then try again.");
            }
            return Err(e);
        }
    }
    for command in a.build {
        step(j, format!("Building it ({command})…"));
        run(j, command, &dir).await?;
    }
    // Into the list, with how it's started, unless it's there already (then it keeps what was chosen for it).
    let apps = read_settings().apps.clone();
    if !apps.iter().any(|e| e.url == a.url) {
        let mut all = serde_json::to_value(&apps)?;
        if let Some(list) = all.as_array_mut() {
            list.push(json!({
                "url": a.url,
                "enabled": true,
                "grants": { "models": false, "gmail": false, "drive": false, "cloud": false },
                "start": { "cwd": files::text(&dir), "command": a.start, "auto": true },
            }));
        }
        write_settings(&json!({ "apps": all }))?;
    }
    let entry = read_settings().apps.iter().find(|e| e.url == a.url).cloned();
    step(j, format!("Starting {}…", a.name));
    let update = j.borrow().action == "update";
    if update && live_apps().await.iter().any(|x| x.url == a.url && x.running && x.restart) {
        restart_app(a.url, a.name).await?;
    } else if let Some(e) = entry.filter(|e| e.start.is_some()) {
        start_app(&e).await?;
    }
    Ok(())
}

fn begin(a: &'static CatalogApp, action: &'static str) {
    if JOBS.with_borrow(|j| j.get(a.id).is_some_and(|j| !j.borrow().done)) {
        return;
    }
    let j: JobRef = Rc::new(RefCell::new(Job { action, step: "Starting…".into(), ..Job::default() }));
    JOBS.with_borrow_mut(|jobs| jobs.insert(a.id, j.clone()));
    go(async move {
        let r = work(a, &j).await;
        let mut job = j.borrow_mut();
        match r {
            Ok(()) if action == "update" => job.step = format!("{} is up to date and running.", a.name),
            Ok(()) => {
                job.step = format!(
                    "{} is installed and running. Decide what it may use under “Apps the chat can use”.",
                    a.name
                )
            }
            Err(e) => job.error = Some(e.message),
        }
        job.done = true;
    });
}

/// The catalog as the page shows it: what's in the list already, what was installed from here, what's under way.
async fn view() -> Value {
    let live = live_apps().await;
    let entries = read_settings().apps.clone();
    let list: Vec<Value> = CATALOG
        .iter()
        .map(|a| {
            let job = JOBS.with_borrow(|j| j.get(a.id).map(|j| j.borrow().clone())).map(|mut j| {
                j.log = j.log[j.log.len().saturating_sub(4)..].to_vec();
                j
            });
            json!({
                "id": a.id,
                "name": a.name,
                "description": a.description,
                "icon": a.icon,
                "repo": a.repo,
                "url": a.url,
                "dir": files::text(dir_of(a)),
                "installed": installed(a),
                "added": entries.iter().any(|e| e.url == a.url) || live.iter().any(|x| x.id == a.id && !x.built_in),
                "job": job,
            })
        })
        .collect();
    Value::Array(list)
}

/// For a chat's own tools: the catalog as Settings shows it, one entry whole (its commands, to name them when the
/// person is asked), and an install begun as the Install button begins it.
pub async fn catalog_view() -> Value {
    view().await
}
pub fn catalog_entry(id: &str) -> Option<Value> {
    CATALOG.iter().find(|a| a.id == id).map(|a| {
        json!({
            "id": a.id, "name": a.name, "description": a.description, "icon": a.icon, "repo": a.repo,
            "url": a.url, "build": a.build, "start": a.start,
        })
    })
}
pub fn catalog_install(id: &str) -> Res {
    if let Some(a) = CATALOG.iter().find(|x| x.id == id) {
        begin(a, "install");
    }
    Ok(())
}

/// GET /api/apps/catalog, and POST /api/apps/catalog/install or /update with { id }.
pub async fn handle_catalog(req: &Rc<Req>) -> Handled {
    if req.method() == "POST" {
        let body = req.json().await?;
        let id = body.get("id").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default();
        let action = if req.path().ends_with("/update") { "update" } else { "install" };
        let Some(a) = CATALOG.iter().find(|x| x.id == id) else {
            return reply::reply(400, &json!({ "error": "No such app." }));
        };
        if action == "update" && !installed(a) {
            let e = format!("{} wasn't installed from here, so it isn't updated from here.", a.name);
            return reply::reply(400, &json!({ "error": e }));
        }
        begin(a, action);
    }
    reply::reply(200, &view().await)
}
