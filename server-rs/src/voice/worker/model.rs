// The models inside the voice worker: each part a model loaded once and asked one thing at a time, on four of the
// processor's cores, its threads sleeping between two pieces of work instead of spinning.
use ort::session::Session;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// What a run answers: its head (without id, type or ms) and its samples.
pub type Ran = Result<(Value, Vec<f32>), String>;
pub trait Part {
    fn run(&mut self, head: &Value, data: Vec<f32>) -> Ran;
}
pub const THREADS: usize = 4;

/// onnxruntime, loaded from the engine's library once (main.rs).
pub static ENGINE: std::sync::OnceLock<ort::environment::Environment> = std::sync::OnceLock::new();

pub fn session(file: &Path) -> Result<Session, String> {
    let e = |e: ort::Error| e.to_string();
    Session::builder(ENGINE.get().ok_or("The voice engine isn't here.")?)
        .map_err(e)?
        .with_intra_threads(THREADS)
        .map_err(|x| x.to_string())?
        .with_config_entry("session.intra_op.allow_spinning", "0")
        .map_err(|x| x.to_string())?
        .commit_from_file(file)
        .map_err(e)
}
pub fn dir(head: &Value) -> PathBuf {
    PathBuf::from(head["dir"].as_str().unwrap_or(""))
}

/// A part's model, loaded from what its head says.
pub fn load(part: &str, head: &Value) -> Result<Box<dyn Part>, String> {
    let d = dir(head);
    Ok(match part {
        "whisper" => Box::new(crate::voice::whisper::Whisper::load(&d)?),
        "parakeet" => {
            let (enc, dec) = (head["encoder"].as_str().unwrap_or(""), head["decoder"].as_str().unwrap_or(""));
            Box::new(crate::voice::parakeet::Parakeet::load(&d, enc, dec)?)
        }
        "supertonic" => Box::new(crate::speech::model::Supertonic::load(&d, head["steps"].as_u64().unwrap_or(8))?),
        "kokoro" => Box::new(crate::kokoro::model::Kokoro::load(&d)?),
        _ => return Err(format!("No such part: {part}")),
    })
}
