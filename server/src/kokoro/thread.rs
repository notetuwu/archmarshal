// Kokoro's model as the server asks it: the "kokoro" part of the voice worker, loaded when first needed, asked one
// piece at a time, let go with the idle time of reading aloud (speech) or when its files go.
use super::files::kokoro_dir;
use crate::base::*;
use crate::speech::Sound;
use crate::voice::worker::client as worker;

const PART: &str = "kokoro";

/// The model, the dictionaries and the voices' styles are let go (idle for long, or the files go).
pub fn let_go_kokoro() {
    worker::let_go(PART, "The speech model was let go (its files were removed or replaced).");
}
pub fn kokoro_busy() -> bool {
    worker::pending(PART) > 0
}

fn model() -> Res {
    if worker::holds(PART) {
        return Ok(());
    }
    let events: worker::Events = Rc::new(|m: &Value| {
        if m["type"] == "error" {
            let why = format!(
                "Kokoro couldn't be loaded: {}. Downloading it again under Settings → Voice may help.",
                js::text(&m["error"])
            );
            worker::let_go(PART, &why);
        }
    });
    worker::start(PART, json!({ "dir": kokoro_dir() }), "Kokoro stopped.", events)
}

/// A piece of text (sayable already) said by a Kokoro voice; `speed` 1 is its own pace.
pub async fn kokoro_say(text: &str, voice: &str, speed: f32) -> Res<Sound> {
    model()?;
    let head = json!({ "dir": kokoro_dir(), "text": text, "voice": voice, "speed": speed as f64 });
    let f = worker::ask(PART, head, Vec::new()).await?;
    Ok(Sound {
        pcm: f.data,
        rate: f.head["rate"].as_u64().unwrap_or(24000) as u32,
        ms: f.head["ms"].as_i64().unwrap_or(0),
    })
}
