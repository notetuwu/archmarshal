// The voices of both engines and Supertonic's files: what's offered, what's downloaded, which engine can speak now.
use crate::kokoro::{KOKORO_VOICES, kokoro_here};
use crate::voice::engine_here;
use serde_json::{Value, json};
use std::path::PathBuf;

/// Supertone/supertonic-3 at the revision that was tried here (its files' sizes say a download is whole).
pub const REPO_URL: &str =
    "https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/";
pub fn dir() -> PathBuf {
    crate::store::data().join("voice").join("supertonic-3")
}
pub const VOICE_IDS: [&str; 10] = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"];
const STYLE_SIZES: [i64; 10] = [292046, 292423, 290794, 291808, 291479, 291748, 292055, 290198, 291522, 291469];
pub fn files() -> Vec<(String, i64)> {
    let mut f: Vec<(String, i64)> = [
        ("onnx/tts.json", 8253),
        ("onnx/unicode_indexer.json", 277676),
        ("onnx/duration_predictor.onnx", 3700147),
        ("onnx/text_encoder.onnx", 36416150),
        ("onnx/vocoder.onnx", 101424195),
        ("onnx/vector_estimator.onnx", 256534781),
    ]
    .into_iter()
    .map(|(f, n)| (f.to_string(), n))
    .collect();
    for (v, n) in VOICE_IDS.iter().zip(STYLE_SIZES) {
        f.push((format!("voice_styles/{v}.json"), n));
    }
    f
}
pub fn size() -> i64 {
    files().iter().map(|f| f.1).sum()
}
/// Four of the processor's cores, as voice input: a sentence of six seconds takes about half a second here.
pub const STEPS: u64 = 8;
/// The model is let go after this long without anything to say (it holds about a gigabyte).
pub const IDLE_MS: u64 = 10 * 60_000;
/// The most text one request may carry.
pub const MOST_CHARS: usize = 4000;

pub fn is_voice(v: &str) -> bool {
    VOICE_IDS.contains(&v)
}
/// The voices: Supertonic names them only by a letter and a number, so they're called that, with what they are;
/// Kokoro's by their own names, with their accent.
pub fn voices(supertonic: bool, kokoro: bool) -> Vec<Value> {
    let mut v: Vec<Value> = VOICE_IDS
        .iter()
        .map(|id| {
            let female = id.starts_with('F');
            json!({
                "id": id,
                "name": format!("{} voice {}", if female { "Female" } else { "Male" }, &id[1..]),
                "engine": "supertonic",
                "languages": ["en", "de"],
                "gender": if female { "female" } else { "male" },
                "installed": supertonic,
            })
        })
        .collect();
    for k in KOKORO_VOICES {
        v.push(json!({
            "id": k.id, "name": k.name, "accent": k.accent, "gender": k.gender,
            "engine": "kokoro", "languages": ["en"], "installed": kokoro,
        }));
    }
    v
}

pub fn here() -> bool {
    let d = dir();
    files().iter().all(|(f, n)| std::fs::metadata(d.join(f)).is_ok_and(|s| s.len() as i64 == *n))
}
/// Each engine, downloaded and runnable.
pub fn super_ready() -> bool {
    engine_here() && here()
}
pub fn kokoro_ready() -> bool {
    engine_here() && kokoro_here()
}
pub fn ready() -> bool {
    super_ready() || kokoro_ready()
}
