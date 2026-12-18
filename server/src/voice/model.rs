// The speech model in the voice worker: started for the model chosen, asked to turn sound into text, let go when idle.
use super::files::{IDLE_MS, NOT_SET_UP, VoiceEngine, engine, model};
use super::session::{any_session, sessions, tell};
use super::worker::client as worker;
use crate::base::*;
use std::cell::{Cell, RefCell};

thread_local! {
    /// The model part held in the worker (None: none), and for which engine.
    static HELD: Cell<Option<VoiceEngine>> = const { Cell::new(None) };
    /// Which start of it the worker's messages belong to.
    static STARTS: Cell<u64> = const { Cell::new(0) };
    static READY: Cell<bool> = const { Cell::new(false) };
    static LOADING: Cell<Option<f64>> = const { Cell::new(None) };
    static IDLE: RefCell<Option<Timer>> = const { RefCell::new(None) };
}
pub fn ready() -> bool {
    READY.get()
}
pub fn loading() -> Option<f64> {
    LOADING.get()
}
pub fn held() -> bool {
    HELD.get().is_some()
}
/// The engine the model part was last started for ("whisper" before any).
pub fn thread_engine() -> VoiceEngine {
    THREAD_ENGINE.get()
}
thread_local! {
    static THREAD_ENGINE: Cell<VoiceEngine> = const { Cell::new(VoiceEngine::Whisper) };
}
fn part(m: VoiceEngine) -> &'static str {
    if m.parakeet() { "parakeet" } else { "whisper" }
}
fn head(m: VoiceEngine) -> Value {
    let md = model(m);
    let mut h = json!({ "dir": md.dir });
    if m.parakeet() {
        h["encoder"] = json!(md.files[3].0);
        h["decoder"] = json!(md.files[2].0);
    }
    h
}

fn drop_held() {
    if let Some(m) = HELD.take() {
        READY.set(false);
        worker::let_go(part(m), "The speech model stopped.");
    }
}
/// The model is let go (another engine was chosen, or its files go): the next recording starts the right one.
pub fn let_go() {
    if held() && !any_session() {
        drop_held();
    }
}

/// The model (started when it isn't there). An error when voice input isn't set up.
pub fn start_model() -> Res<VoiceEngine> {
    let Some(using) = engine() else { bail!("{NOT_SET_UP}") };
    if HELD.get() == Some(using) && worker::holds(part(using)) {
        return Ok(using);
    }
    // (Another engine was chosen since: the old one makes way.)
    drop_held();
    THREAD_ENGINE.set(using);
    let start = STARTS.get() + 1;
    STARTS.set(start);
    let events: worker::Events = Rc::new(move |m: &Value| heard(start, m));
    worker::start(part(using), head(using), "The speech model stopped.", events)?;
    HELD.set(Some(using));
    // (Loading until the worker says it's ready: a recording meanwhile says so, and is heard once it is.)
    if !READY.get() {
        LOADING.set(Some(0.0));
    }
    Ok(using)
}
fn heard(start: u64, m: &Value) {
    if STARTS.get() != start || HELD.get().is_none() {
        return;
    }
    match m["type"].as_str().unwrap_or("") {
        "ready" => {
            let fetched = LOADING.get().is_some();
            READY.set(true);
            LOADING.set(None);
            for s in sessions() {
                if fetched {
                    tell(&s, &json!({ "loading": 1 }));
                }
                super::passes::pass_soon(&s);
            }
        }
        "error" => lost(&format!(
            "The speech model couldn't be loaded: {}. Downloading it again under Settings → Voice may help.",
            js::text(&m["error"])
        )),
        "exit" => lost(&js::text(&m["error"])),
        _ => {}
    }
}
fn lost(why: &str) {
    let Some(m) = HELD.take() else { return };
    READY.set(false);
    LOADING.set(None);
    worker::let_go(part(m), why);
    for s in sessions() {
        tell(&s, &json!({ "error": why }));
    }
}

pub struct Heard {
    pub text: String,
    pub language: String,
    pub ms: i64,
}
/// Turns a piece of sound into text (one after the other: the worker has a line for it).
pub async fn transcribe(audio: Vec<f32>, language: Option<String>) -> Res<Heard> {
    let using = start_model()?;
    let mut h = head(using);
    h["language"] = json!(language.unwrap_or_default());
    let f = worker::ask(part(using), h, audio).await?;
    Ok(Heard {
        text: js::text(&f.head["text"]),
        language: js::text(&f.head["language"]),
        ms: f.head["ms"].as_i64().unwrap_or(0),
    })
}

pub fn stay() {
    if let Some(t) = IDLE.take() {
        t.stop();
    }
}
pub fn idle_soon() {
    stay();
    let t = after(IDLE_MS, || {
        if !any_session() {
            drop_held();
        }
    });
    IDLE.set(Some(t));
}
