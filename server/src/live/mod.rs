// The built copy's Rebuild button (scripts/live.mjs, `rebuild`): only offered there, as `npm run dev` rebuilds by itself.
// The script runs apart from this server (it stops it and starts the new version); how it went is in data/live.json,
// which the page reads while it waits, and the page reloads once the new version answers.
use crate::base::{Handled, Rc, Req, Value, js, json, reply};
use crate::shared::live::{LiveView, Rebuild, RebuildState};
use crate::shared::projects::RunState;
use std::process::Stdio;
use std::sync::LazyLock;

static SCRIPT: LazyLock<String> = LazyLock::new(|| std::env::var("ARCHMARSHAL_LIVE").unwrap_or_default());
static STARTED: LazyLock<i64> = LazyLock::new(js::now);

/// When the server started (asked once at its start).
pub fn note_start() {
    LazyLock::force(&STARTED);
}

fn view() -> LiveView {
    let s: Value = std::fs::read(crate::store::data().join("live.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    LiveView {
        live: !SCRIPT.is_empty() && std::path::Path::new(&*SCRIPT).exists(),
        commit: s.get("commit").and_then(Value::as_str).map(String::from),
        started: *STARTED,
        rebuild: s.get("rebuild").and_then(|r| serde_json::from_value::<Rebuild>(r.clone()).ok()),
        working: crate::runs::run_states()
            .iter()
            .filter(|r| matches!(r.state, RunState::Working | RunState::Waiting))
            .count() as i64,
    }
}

pub async fn handle_live(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/live" && method == "GET" {
        return reply::reply(200, &view());
    }
    if p == "/api/live/rebuild" && method == "POST" {
        let v = view();
        if !v.live {
            return reply::reply(400, &json!({ "error": "Only the built copy rebuilds itself (npm run live)." }));
        }
        if v.rebuild.as_ref().is_some_and(|r| r.state == RebuildState::Building && js::now() - r.at < 10 * 60_000) {
            return reply::reply(409, &json!({ "error": "It's rebuilding already." }));
        }
        let logs = crate::store::data().join("logs");
        std::fs::create_dir_all(&logs)?;
        let log = std::fs::OpenOptions::new().create(true).append(true).open(logs.join("live.log"))?;
        let script = std::path::Path::new(&*SCRIPT);
        let mut c =
            std::process::Command::new(crate::base::proc::on_path("node", None).unwrap_or_else(|| "node".into()));
        c.arg(script).arg("rebuild").stdin(Stdio::null()).stdout(log.try_clone()?).stderr(log);
        if let Some(cwd) = script.parent().and_then(|d| d.parent()) {
            c.current_dir(cwd);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // (DETACHED_PROCESS, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW, as Node started it.)
            c.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0800_0000);
        }
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut c, 0);
        c.spawn()?;
        return reply::reply(200, &json!({ "ok": true }));
    }
    Ok(None)
}
