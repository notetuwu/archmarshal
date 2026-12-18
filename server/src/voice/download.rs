// The download under way (one at a time), removing a model, and what Settings → Voice input shows.
use super::Download;
use super::engine::{engine_dir, engine_here, engine_size, engine_users};
use super::fetch::{fetch_engine, fetch_model};
use super::files::{ENGINES, VoiceEngine, choose, chosen, engine, here, model, size_of};
use super::model::{let_go, thread_engine};
use super::session::any_session;
use crate::base::*;
use std::cell::RefCell;

/// The download under way: for which model, how far (stage: the engine or the model's files), and how it ended.
#[derive(Clone)]
struct Under {
    model: VoiceEngine,
    d: Rc<RefCell<Download>>,
    error: Option<String>,
    stop: Option<Signal>,
}
thread_local! {
    static DOWNLOAD: RefCell<Option<Under>> = const { RefCell::new(None) };
}
fn current() -> Option<Under> {
    DOWNLOAD.with_borrow(Clone::clone)
}
fn same(d: &Rc<RefCell<Download>>) -> bool {
    DOWNLOAD.with_borrow(|x| x.as_ref().is_some_and(|x| Rc::ptr_eq(&x.d, d)))
}

pub fn fetching_engine() -> bool {
    current().is_some_and(|x| x.d.borrow().stage == "engine" && x.error.is_none())
        || engine_users().iter().any(|u| (u.fetching_engine)())
}

/// Download: the engine when it isn't here (yet, or for this version), then the model; it's used from then on.
/// (Begun at once, as `void fetchVoice(m)` was: what Settings is answered shows it.)
fn fetch_voice(m: VoiceEngine) {
    let stop = Signal::new();
    let d = Rc::new(RefCell::new(Download { stage: "engine".into(), received: 0, total: 0 }));
    DOWNLOAD.set(Some(Under { model: m, d: d.clone(), error: None, stop: Some(stop.clone()) }));
    go(fetching(m, d, stop));
}
async fn fetching(m: VoiceEngine, d: Rc<RefCell<Download>>, stop: Signal) {
    let r: Res = async {
        if !engine_here() {
            fetch_engine(d.clone(), &stop).await?;
        }
        if !here(m) {
            fetch_model(m, &d, &stop).await?;
        }
        Ok(())
    }
    .await;
    match r {
        Ok(()) => {
            DOWNLOAD.set(None);
            // (Chosen by downloading it: used from the next recording on.)
            choose(m);
            let_go();
        }
        Err(e) => {
            let why = if stop.aborted() {
                String::new()
            } else if e.is("TypeError") {
                let host = if d.borrow().stage == "engine" { "github.com" } else { "huggingface.co" };
                format!("{host} couldn't be reached. Are you online?")
            } else {
                e.message
            };
            if same(&d) {
                let failed = Under { model: m, d: d.clone(), error: Some(why.clone()), stop: None };
                DOWNLOAD.set(if why.is_empty() { None } else { Some(failed) });
            }
        }
    }
}

/// Removes a model's files; with none left, the engine goes too (nothing of voice input stays).
fn remove(m: VoiceEngine) {
    if let Some(x) = current().filter(|x| x.model == m) {
        if let Some(s) = &x.stop {
            s.abort("stopped");
        }
        DOWNLOAD.set(None);
    }
    if engine() == Some(m) || engine().is_none() {
        let_go();
    }
    if !any_session() || thread_engine() != m {
        let _ = std::fs::remove_dir_all(model(m).dir);
    }
    engine_unused();
}
/// With nothing that runs on it downloaded any more (no model of voice input's, nor reading aloud's), the engine goes too.
pub fn engine_unused() {
    if crate::desktop::packaged()
        && !ENGINES.iter().any(|m| here(*m))
        && !any_session()
        && !engine_users().iter().any(|u| (u.here)())
    {
        let_go();
        let _ = std::fs::remove_dir_all(engine_dir());
    }
}

/// What Settings → Voice input shows.
pub fn engines() -> Value {
    let e = engine();
    let mut v = json!({
        "engine": e,
        "chosen": chosen(),
        "available": e.is_some(),
        "voiceEngine": { "installed": engine_here(), "size": engine_size(), "bundled": !crate::desktop::packaged() },
        "whisper": { "installed": here(VoiceEngine::Whisper), "size": size_of(VoiceEngine::Whisper) },
        "parakeet": { "installed": here(VoiceEngine::Parakeet), "size": size_of(VoiceEngine::Parakeet) },
        "ultra": { "installed": here(VoiceEngine::Ultra), "size": size_of(VoiceEngine::Ultra) },
    });
    if let Some(x) = current() {
        let d = x.d.borrow();
        let mut dl = json!({ "model": x.model, "stage": d.stage, "received": d.received, "total": d.total });
        if let Some(e) = &x.error {
            dl["error"] = json!(e);
        }
        v["download"] = dl;
    }
    v
}

/// Starts downloading a model (unless it's under way already); false: another download is under way.
pub fn start_download(m: VoiceEngine) -> bool {
    let x = current();
    if x.as_ref().is_some_and(|x| x.error.is_none() && x.model != m)
        || engine_users().iter().any(|u| (u.fetching_engine)())
    {
        return false;
    }
    if x.is_none_or(|x| x.error.is_some()) {
        fetch_voice(m);
    }
    true
}
/// A download under way is stopped (what's done of it stays for next time); a finished model is removed.
pub fn stop_or_remove(m: VoiceEngine) {
    match current() {
        Some(x) if x.model == m && x.error.is_none() => {
            if let Some(s) = &x.stop {
                s.abort("stopped");
            }
            DOWNLOAD.set(None);
        }
        x => {
            if x.is_some_and(|x| x.model == m) {
                DOWNLOAD.set(None);
            }
            remove(m);
        }
    }
}
