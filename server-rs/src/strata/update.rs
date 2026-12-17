// Updating Strata with its own updater, as one of the programs Settings → Updates keeps current. It reads the signed
// feed of its latest release, puts a newer Terminal and engine beside the ones that are there, and switches only after
// they started. Models and settings are untouched.
use super::adopt::launch_process;
use super::cli::{json_of, local_port, strata, strata_bin};
use super::control::stop_strata;
use super::customs::spec_of;
use super::download::{download_now, strata_models_dir};
use super::install::installing;
use super::launch::launch;
use super::plan::CTX_PLANS;
use super::serving::{chats_at_work, serving, strata_use};
use super::state::{CACHE, LIVE, Phase, job};
use super::status::job_name;
use super::update_run::{run_update, said_wrong};
use crate::base::*;
use crate::gamestate::card_held;
use crate::program_update::{ProgramUpdate, Updatable, program_update};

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
