// What voice input is made of on disk: each model's files and sizes, which one is chosen, and its limits. The engine
// they run on is in engine.rs.
use crate::base::*;
use std::path::{Path, PathBuf};

/// Whisper "base": the best of its sizes that keeps up with someone speaking on a processor alone (measured here: ten
/// seconds of sound in 0.4 s; "small" writes better German but takes 1 s).
pub const VOICE_MODEL: &str = "onnx-community/whisper-base";
pub const RATE: usize = 16000;
/// A recording ends by itself after this long, and is forgotten when no sound came for this long.
pub const MOST_SECONDS: usize = 600;
pub const QUIET_MS: i64 = 30_000;
/// The model is let go after this long without a recording (it holds a few hundred MB).
pub const IDLE_MS: u64 = 10 * 60_000;

crate::str_enum! {
    pub enum VoiceEngine { Whisper = "whisper", Parakeet = "parakeet", Ultra = "ultra" }
}
pub const ENGINES: [VoiceEngine; 3] = [VoiceEngine::Ultra, VoiceEngine::Parakeet, VoiceEngine::Whisper];
impl VoiceEngine {
    /// Parakeet, either of them (the same model part, and as quick).
    pub fn parakeet(self) -> bool {
        self != VoiceEngine::Whisper
    }
    pub fn name(self) -> &'static str {
        match self {
            VoiceEngine::Whisper => "Whisper",
            VoiceEngine::Parakeet => "Parakeet",
            VoiceEngine::Ultra => "Parakeet Ultra",
        }
    }
}
pub fn voice_dir() -> PathBuf {
    crate::store::data().join("voice")
}
pub fn read_json(file: &Path) -> Value {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null)
}

/// A model's files and their sizes (the size shows before the download, and says a file is whole).
pub struct Model {
    pub dir: PathBuf,
    pub url: &'static str,
    pub files: &'static [(&'static str, i64)],
}
const WHISPER_FILES: &[(&str, i64)] = &[
    ("config.json", 2243),
    ("generation_config.json", 3832),
    ("preprocessor_config.json", 339),
    ("tokenizer.json", 2480466),
    ("tokenizer_config.json", 282682),
    ("onnx/encoder_model.onnx", 82468078),
    ("onnx/decoder_model_merged.onnx", 208521528),
];
const PARAKEET_FILES: &[(&str, i64)] = &[
    ("nemo128.onnx", 139764),
    ("vocab.txt", 93939),
    ("decoder_joint-model.int8.onnx", 18202004),
    ("encoder-model.int8.onnx", 652183999),
];
// (At the revision that was measured here: its files' sizes say a download is whole.)
const ULTRA_FILES: &[(&str, i64)] = &[
    ("nemo128.onnx", 139764),
    ("vocab.txt", 93939),
    ("int8/decoder_joint-model.int8.onnx", 18203490),
    ("int8/encoder-model.int8.onnx", 649431593),
];
pub fn model(m: VoiceEngine) -> Model {
    let v = voice_dir();
    match m {
        VoiceEngine::Whisper => Model {
            dir: VOICE_MODEL.split('/').fold(v.join("models"), |d, p| d.join(p)),
            url: "https://huggingface.co/onnx-community/whisper-base/resolve/main/",
            files: WHISPER_FILES,
        },
        VoiceEngine::Parakeet => Model {
            dir: v.join("parakeet"),
            url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/",
            files: PARAKEET_FILES,
        },
        VoiceEngine::Ultra => Model {
            dir: v.join("parakeet-ultra"),
            url: "https://huggingface.co/Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx/resolve/a5d45d5a3e5808d88530630d9a8f0582fa1654b9/",
            files: ULTRA_FILES,
        },
    }
}
pub fn size_of(m: VoiceEngine) -> i64 {
    model(m).files.iter().map(|(_, n)| n).sum()
}
pub fn here(m: VoiceEngine) -> bool {
    let md = model(m);
    md.files.iter().all(|(f, n)| std::fs::metadata(md.dir.join(f)).is_ok_and(|s| s.len() as i64 == *n))
}
fn engine_file() -> PathBuf {
    voice_dir().join("engine.json")
}
pub fn chosen() -> VoiceEngine {
    read_json(&engine_file())["engine"].as_str().and_then(VoiceEngine::parse).unwrap_or(VoiceEngine::Whisper)
}
pub fn choose(m: VoiceEngine) {
    let _ = std::fs::create_dir_all(voice_dir());
    let _ = std::fs::write(engine_file(), js::json(&json!({ "engine": m })));
}
/// The model used: the one chosen when it's here, else the best other one that is; None: voice input isn't set up.
pub fn engine() -> Option<VoiceEngine> {
    if !super::engine::engine_here() {
        return None;
    }
    let c = chosen();
    if here(c) { Some(c) } else { ENGINES.into_iter().find(|m| here(*m)) }
}
pub const NOT_SET_UP: &str = "Voice input needs a download first: pick a model under Settings → Voice.";
