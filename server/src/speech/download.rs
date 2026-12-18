// The downloads of either engine (one at a time), removing one, and the state Settings shows.
use super::prefs::{Prefs, number, prefs, voice_for, write_prefs};
use super::thread::let_go;
use super::voices::{REPO_URL, dir, files, here, is_voice, ready, size};
use crate::base::*;
use crate::kokoro::{KOKORO_DEFAULT, fetch_kokoro, is_kokoro_voice, kokoro_here, kokoro_size, remove_kokoro};
use crate::shared::sayable::Lang;
use crate::voice::{Download, engine_here, engine_size, engine_unused, fetch_engine, get, save};
use std::cell::RefCell;

#[derive(Clone)]
pub struct Under {
    pub model: &'static str,
    pub d: Rc<RefCell<Download>>,
    pub error: Option<String>,
    pub stop: Option<Signal>,
}
thread_local! {
    pub static DOWNLOAD: RefCell<Option<Under>> = const { RefCell::new(None) };
}
pub fn download() -> Option<Under> {
    DOWNLOAD.with_borrow(Clone::clone)
}
pub fn model_of(what: &str) -> &'static str {
    if what == "kokoro" { "kokoro" } else { "supertonic" }
}

/// (Begun at once, as `void fetchSpeech(model)` was.)
pub fn fetch_speech(model: &'static str) {
    let stop = Signal::new();
    let d = Rc::new(RefCell::new(Download { stage: "engine".into(), received: 0, total: 0 }));
    DOWNLOAD.set(Some(Under { model, d: d.clone(), error: None, stop: Some(stop.clone()) }));
    go(fetching(model, d, stop));
}
async fn fetching(model: &'static str, d: Rc<RefCell<Download>>, stop: Signal) {
    let r: Res = async {
        if !engine_here() {
            fetch_engine(d.clone(), &stop).await?;
        }
        if model == "kokoro" {
            fetch_kokoro(d.clone(), &stop).await?;
            DOWNLOAD.set(None);
            // (Downloaded to be heard: English is read by its calm British voice from now on, unless the person picked
            // English's voice themselves; German keeps the voice it had.)
            let p = prefs();
            if !is_kokoro_voice(&p.voice) && !p.picked {
                let voice_de = p.voice_de.clone().or_else(|| is_voice(&p.voice).then(|| p.voice.clone()));
                write_prefs(&Prefs { voice: KOKORO_DEFAULT.into(), voice_de, ..p })?;
            }
            return Ok(());
        }
        *d.borrow_mut() = Download { stage: "model".into(), received: 0, total: size() };
        let to = dir();
        for (f, n) in files() {
            let file = to.join(&f);
            std::fs::create_dir_all(file.parent().unwrap_or(&to))?;
            if std::fs::metadata(&file).is_ok_and(|s| s.len() as i64 == n) {
                d.borrow_mut().received += n;
                continue;
            }
            let res = get(&format!("{REPO_URL}{f}"), &stop).await?;
            if !res.status().is_success() {
                bail!("huggingface.co answered HTTP {} for {f}.", res.status().as_u16());
            }
            let part = to.join(format!("{f}.part"));
            let dd = d.clone();
            stop.race(save(res, &part, &move |k| dd.borrow_mut().received += k)).await??;
            if std::fs::metadata(&part)?.len() as i64 != n {
                bail!("{f} came incomplete. Try again.");
            }
            std::fs::rename(&part, &file)?;
        }
        DOWNLOAD.set(None);
        Ok(())
    }
    .await;
    if let Err(e) = r {
        let why = if stop.aborted() {
            String::new()
        } else if e.is("TypeError") {
            let host = if d.borrow().stage == "engine" {
                "github.com"
            } else if model == "kokoro" {
                "huggingface.co or github.com"
            } else {
                "huggingface.co"
            };
            format!("{host} couldn't be reached. Are you online?")
        } else {
            e.message
        };
        if DOWNLOAD.with_borrow(|x| x.as_ref().is_some_and(|x| Rc::ptr_eq(&x.d, &d))) {
            let failed = Under { model, d: d.clone(), error: Some(why.clone()), stop: None };
            DOWNLOAD.set(if why.is_empty() { None } else { Some(failed) });
        }
    }
}

pub fn remove(model: &str) {
    if let Some(x) = download().filter(|x| x.model == model) {
        if x.error.is_none() {
            if let Some(s) = &x.stop {
                s.abort("stopped");
            }
        }
        DOWNLOAD.set(None);
    }
    if model == "kokoro" {
        let _ = remove_kokoro();
    } else {
        let_go();
        let _ = std::fs::remove_dir_all(dir());
    }
    engine_unused();
}

/// What Settings shows. installed and size: Supertonic's (as before there were two); voice and voiceDe: the voices
/// that read English and German now.
pub fn state() -> Value {
    let p = prefs();
    let mut v = json!({
        "installed": here(),
        "ready": ready(),
        "size": size(),
        "rate": number(p.rate),
        "auto": p.auto,
        "voice": voice_for(Lang::En, None).unwrap_or(p.voice.clone()),
        "voiceDe": voice_for(Lang::De, None).or(p.voice_de.clone()).unwrap_or_else(|| "F1".into()),
        "kokoro": { "installed": kokoro_here(), "size": kokoro_size() },
        "voiceEngine": { "installed": engine_here(), "size": engine_size() },
    });
    if let Some(x) = download() {
        let d = x.d.borrow();
        let mut dl = json!({ "model": x.model, "stage": d.stage, "received": d.received, "total": d.total });
        if let Some(e) = &x.error {
            dl["error"] = json!(e);
        }
        v["download"] = dl;
    }
    v
}

/// Stops a download of this engine under way (what's whole of it stays for next time); else removes the engine.
pub fn stop_or_remove(model: &str) {
    match download() {
        Some(x) if x.model == model && x.error.is_none() => {
            if let Some(s) = &x.stop {
                s.abort("stopped");
            }
            DOWNLOAD.set(None);
        }
        _ => remove(model),
    }
}
