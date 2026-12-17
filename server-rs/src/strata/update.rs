// Updating Strata with its own updater, as one of the programs Settings → Updates keeps current. It reads the signed
// feed of its latest release, puts a newer Terminal and engine beside the ones that are there, and switches only after
// they started. Models and settings are untouched.
use super::adopt::launch_process;
use super::cli::{Said, json_of, local_port, spawn_strata, strata, strata_bin};
use super::control::stop_strata;
use super::customs::spec_of;
use super::download::{download_now, strata_models_dir};
use super::install::installing;
use super::launch::launch;
use super::plan::CTX_PLANS;
use super::program;
use super::serving::{chats_at_work, serving, strata_use};
use super::state::{CACHE, LIVE, Phase, job};
use super::status::job_name;
use crate::base::*;
use crate::gamestate::card_held;
use crate::program_update::{ProgramUpdate, Updatable, program_update};
use std::cell::{Cell, RefCell};

/// What `update --check` says is newer: the Terminal ("build", what `--version` calls it) and the engines.
pub fn strata_newer(report: &Value) -> Vec<String> {
    let mut out = vec![];
    let at = |p: &[&str]| super::cli::field(report, p);
    if at(&["control", "status"]) == "available" {
        out.push(format!("build {}", js::text(&at(&["control", "offered"]))));
    }
    if at(&["engine", "status"]) == "available" {
        out.push(format!("engine {}", js::text(&at(&["engine", "offered", "version"]))));
    }
    for s in report.get("shape_engines").and_then(Value::as_array).into_iter().flatten() {
        if s.get("status") == Some(&json!("available")) {
            let title = s.get("title").filter(|t| js::truthy(t)).or(s.get("shape")).unwrap_or(&Value::Null);
            out.push(format!("{} engine {}", js::text(title), js::text(s.get("offered").unwrap_or(&Value::Null))));
        }
    }
    out
}
/// "0.2.29 (build 0.1.78)", as `--version` says both.
async fn full_version() -> String {
    let said = strata(&["--version"], 15_000).await.out;
    let own = re!(r"\d+\.\d+\.\d+").find(&said).map_or("", |m| m.as_str());
    match re!(r"build ([\d.]+)").captures(&said) {
        Some(b) if !own.is_empty() => format!("{own} (build {})", &b[1]),
        _ => own.into(),
    }
}
/// Why an update's command failed, in Strata's words.
fn said_wrong(d: &Option<Value>, r: &Said) -> String {
    let d = d.clone().unwrap_or(Value::Null);
    let msg = super::cli::field(&d, &["error", "message"]);
    if js::truthy(&msg) {
        return js::text(&msg);
    }
    let failed: Vec<String> = d
        .get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|x| x.get("status") == Some(&json!("failed")))
        .map(|x| js::text(x.get("error").unwrap_or(&Value::Null)))
        .collect();
    let failed = failed.join(" ");
    [failed, js::from(js::trim(&r.err), -400).into(), js::from(js::trim(&r.out), -400).into()]
        .into_iter()
        .find(|s| !s.is_empty())
        .unwrap_or_else(|| format!("Strata stopped (exit code {}).", r.code))
}

/// `strata update`, telling each step; fails with what went wrong.
async fn run_update(tell: Rc<dyn Fn(&str)>) -> Res {
    let c = spawn_strata(&["update", "--yes", "--output", "jsonl"].map(String::from), &[])?;
    let (out, err, buffer) = (
        Rc::new(RefCell::new(String::new())),
        Rc::new(RefCell::new(String::new())),
        Rc::new(RefCell::new(String::new())),
    );
    let heard = Rc::new(Cell::new(js::now()));
    let (o, b, h) = (out.clone(), buffer.clone(), heard.clone());
    let on_out = Rc::new(move |text: &str| {
        h.set(js::now());
        let all = format!("{}{text}", o.borrow());
        *o.borrow_mut() = js::from(&all, -20_000).into();
        let joined = format!("{}{text}", b.borrow());
        let mut lines: Vec<&str> = re!(r"\r?\n").split(&joined).collect();
        *b.borrow_mut() = lines.pop().unwrap_or("").into();
        for line in lines {
            let Some(e) = json_of(line) else { continue };
            let event = e.get("event").filter(|v| js::truthy(v));
            if event == Some(&json!("progress")) {
                let label = e.get("label").filter(|v| js::truthy(v));
                let step = label.map_or("Downloading…".into(), |l| format!("Downloading {}…", js::text(l)));
                let pct = js::number(e.get("percent").unwrap_or(&Value::Null));
                tell(&if pct.is_finite() { format!("{step} {}%", js::num(pct)) } else { step });
            } else if event.is_some() && e.get("message").is_some_and(js::truthy) {
                tell(&js::text(&e["message"]));
            }
        }
    });
    let (e2, h2) = (err.clone(), heard.clone());
    let on_err = Rc::new(move |text: &str| {
        h2.set(js::now());
        let all = format!("{}{text}", e2.borrow());
        *e2.borrow_mut() = js::from(&all, -4000).into();
    });
    let child = program::start(c, on_out, on_err)?;
    let pid = child.pid;
    // (Its test start of a new version can take ten minutes on a slow virus scanner: stopped only after 20 of silence.)
    let (e3, h3) = (err.clone(), heard.clone());
    let stuck = every(10_000, move || {
        if js::now() - h3.get() > 20 * 60_000 {
            *e3.borrow_mut() = "Strata's update said nothing for 20 minutes, so it was stopped.".into();
            kill::kill_tree(pid);
        }
    });
    let code = child.ended.await;
    stuck.stop();
    let out = out.borrow().clone();
    let d = json_of(&out);
    if code == Some(0) && d.as_ref().and_then(|d| d.get("ok")) != Some(&Value::Bool(false)) {
        return Ok(());
    }
    let r = Said { code: code.unwrap_or(-1), out, err: err.borrow().clone() };
    bail!("{}", said_wrong(&d, &r))
}

async fn blocked() -> String {
    if installing() {
        return "Strata is being installed.".into();
    }
    if LIVE.with_borrow(|l| l.stopping) != 0 {
        return "Strata is stopping its model. Try again in a moment.".into();
    }
    let j = job().map(|j| j.borrow().clone());
    if let Some(j) = j.as_ref().filter(|j| j.phase == Phase::Running) {
        let doing = if j.file.is_empty() { "starting" } else { "downloading" };
        return format!("Strata is {doing} {}. Update when it's done, or cancel it.", job_name(j));
    }
    // (One started in a terminal or by Strata's own app: seen by its file growing, or its program running.)
    if let Some(now) = download_now(&strata_models_dir().await, 0)
        && !j.as_ref().is_some_and(|j| j.phase == Phase::Paused && j.file == now.file)
    {
        return "Strata is downloading a model. Update when it's done.".into();
    }
    if !launch_process().await.is_empty() {
        return "Strata is getting or starting a model. Update when it's done.".into();
    }
    if chats_at_work() {
        return "A chat is working with Strata. Update when it's done, or stop it.".into();
    }
    if strata_use().await.is_some_and(|u| u.busy) {
        return "Strata is answering a request. Update when it's done.".into();
    }
    String::new()
}
async fn update(tell: Rc<dyn Fn(&str)>) -> Res {
    // The model that's loaded is taken out for it, and started again afterwards, also when the update failed.
    let served = serving().await.into_iter().next().unwrap_or_default();
    let spec = if served.is_empty() { None } else { Some(spec_of(&served).await) };
    let mut r = Ok(());
    if !served.is_empty() {
        tell(&format!("Stopping {served}…"));
        r = stop_strata().await;
    }
    if r.is_ok() {
        tell("Updating…");
        r = run_update(tell).await;
    }
    CACHE.with_borrow_mut(|c| *c = Default::default());
    CTX_PLANS.with_borrow_mut(|p| p.clear());
    if let Some(spec) = spec
        && !card_held()
    {
        launch(&spec.family, &spec.model, false, Some(&served), false);
    }
    r
}

fn made() -> ProgramUpdate {
    let u = program_update(Updatable {
        key: "strata",
        managed: Rc::new(|| strata_bin().is_some() && local_port() != 0),
        can_run: true,
        command: "strata update".into(),
        installed: Rc::new(|| Box::pin(async { Ok(full_version().await) })),
        check: Rc::new(|| {
            Box::pin(async {
                let installed = full_version().await;
                let r = strata(&["update", "--check", "--output", "json"], 90_000).await;
                let d = json_of(&r.out);
                if !d.as_ref().and_then(|d| d.get("ok")).is_some_and(js::truthy) {
                    bail!("{}", said_wrong(&d, &r));
                }
                let newer = strata_newer(d.as_ref().unwrap_or(&Value::Null));
                Ok(json!({ "installed": installed, "latest": newer.join(", "), "newer": !newer.is_empty() }))
            })
        }),
        run: Rc::new(|tell| Box::pin(update(tell))),
    });
    u.blocked_by(Rc::new(|| Box::pin(blocked())));
    u
}
thread_local! {
    static UPDATE: ProgramUpdate = made();
}
pub fn strata_update() -> ProgramUpdate {
    UPDATE.with(Clone::clone)
}
