// Supertonic's model as the server asks it: the "supertonic" part of the voice worker, started when first needed, let
// go when idle for long, asked one piece at a time.
use super::Sound;
use super::voices::{IDLE_MS, STEPS, dir};
use crate::base::*;
use crate::kokoro::{kokoro_busy, let_go_kokoro};
use crate::voice::worker::client as worker;
use std::cell::RefCell;

const PART: &str = "supertonic";
thread_local! {
    static IDLE: RefCell<Option<Timer>> = const { RefCell::new(None) };
}

pub fn let_go() {
    worker::let_go(PART, "The speech model was let go (its files were removed or replaced).");
}
pub fn idle_soon() {
    stay_awake();
    let t = after(IDLE_MS, || {
        if worker::pending(PART) == 0 {
            let_go();
        }
        if !kokoro_busy() {
            let_go_kokoro();
        }
    });
    IDLE.set(Some(t));
}
/// Keeps the model loaded while something is said (the idle timer starts again afterwards, idle_soon).
pub fn stay_awake() {
    if let Some(t) = IDLE.take() {
        t.stop();
    }
}

fn head() -> Value {
    json!({ "dir": dir(), "steps": STEPS })
}
fn model() -> Res {
    if worker::holds(PART) {
        return Ok(());
    }
    let events: worker::Events = Rc::new(|m: &Value| {
        if m["type"] == "error" {
            let why = format!(
                "The speech model couldn't be loaded: {}. Downloading it again under Settings → Voice may help.",
                js::text(&m["error"])
            );
            worker::let_go(PART, &why);
        }
    });
    worker::start(PART, head(), "The speech model stopped.", events)
}

/// A piece of text (sayable already) said by a Supertonic voice, in its turn on the worker's line.
pub async fn super_say(text: &str, lang: &str, voice: &str, speed: f64) -> Res<Sound> {
    model()?;
    let mut h = head();
    h["text"] = json!(text);
    h["lang"] = json!(lang);
    h["voice"] = json!(voice);
    h["speed"] = json!(speed);
    let f = worker::ask(PART, h, Vec::new()).await?;
    Ok(Sound {
        pcm: f.data,
        rate: f.head["rate"].as_u64().unwrap_or(44100) as u32,
        ms: f.head["ms"].as_i64().unwrap_or(0),
    })
}
