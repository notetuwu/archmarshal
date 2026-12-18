// `archmarshal --worker voice`: the voice models in a program of their own. It reads frames from its input (load, run,
// drop, each for a part), gives each part a thread of its own with a line of what it's asked, and writes the answers.
// It ends when its input closes (the server ended it, or ended itself).
use super::frame::{self, Frame};
use super::model::{Part, load};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::Write;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Instant;

type Out = Arc<Mutex<std::io::Stdout>>;
fn say(out: &Out, head: Value, data: &[f32]) {
    if let Ok(mut o) = out.lock() {
        if frame::write(&mut *o, &head, data).is_err() {
            std::process::exit(0);
        }
        let _ = o.flush();
    }
}

pub fn worker_main() {
    let engine = match std::env::var_os("ARCHMARSHAL_VOICE_LIB") {
        Some(lib) => ort::init_from(&lib)
            .map_err(|e| e.to_string())
            .and_then(|b| b.build().map_err(|e| e.to_string()))
            .map(|env| {
                let _ = super::model::ENGINE.set(env);
            }),
        None => Err("The voice engine isn't here.".to_string()),
    };
    let out: Out = Arc::new(Mutex::new(std::io::stdout()));
    let mut lanes: HashMap<String, mpsc::Sender<Frame>> = HashMap::new();
    let mut input = std::io::stdin().lock();
    while let Ok(Some(f)) = frame::read(&mut input) {
        let part = f.head["part"].as_str().unwrap_or("").to_string();
        if f.head["op"] == "drop" {
            lanes.remove(&part);
            continue;
        }
        if let Err(e) = &engine {
            let mut head = json!({ "type": "error", "part": part, "error": e });
            if let Some(id) = f.head.get("id") {
                head["id"] = id.clone();
            }
            say(&out, head, &[]);
            continue;
        }
        let lane = lanes.entry(part.clone()).or_insert_with(|| {
            let (tx, rx) = mpsc::channel::<Frame>();
            let out = out.clone();
            std::thread::spawn(move || lane(&part, rx, &out));
            tx
        });
        let _ = lane.send(f);
    }
    std::process::exit(0);
}

/// One part: its model loaded when first asked (again after it failed), then each question in turn.
fn lane(part: &str, rx: mpsc::Receiver<Frame>, out: &Out) {
    let mut model: Option<Box<dyn Part>> = None;
    for f in rx {
        let id = f.head.get("id").cloned();
        if model.is_none() {
            match load(part, &f.head) {
                Ok(m) => {
                    model = Some(m);
                    say(out, json!({ "type": "ready", "part": part }), &[]);
                }
                Err(e) => {
                    let mut head = json!({ "type": "error", "part": part, "error": e });
                    if let Some(id) = &id {
                        head["id"] = id.clone();
                    }
                    say(out, head, &[]);
                    continue;
                }
            }
        }
        let (Some(id), Some(m)) = (id, model.as_mut()) else { continue };
        let at = Instant::now();
        match m.run(&f.head, f.data) {
            Ok((mut head, data)) => {
                head["id"] = id;
                if head.get("ms").is_none() {
                    head["ms"] = json!(at.elapsed().as_millis() as u64);
                }
                say(out, head, &data);
            }
            Err(e) => say(out, json!({ "type": "error", "id": id, "error": e }), &[]),
        }
    }
}
