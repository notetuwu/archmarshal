// Reading aloud's second voice engine: Kokoro (hexgrad/Kokoro-82M v1.0, Apache-2.0), the more natural voice, English
// only, with British and American voices of its own. Run as Supertonic is (speech): in the voice worker, on four of the
// processor's cores, loaded between sentences. Kokoro reads phonemes, not letters: each sentence is turned into them
// first (phonemes, Misaki's dictionaries and its small network), in the worker too.
//
// All of it is one download into data/voice/kokoro/, each file from a fixed revision: the model (the full-precision
// ONNX export of onnx-community, which keeps up six times faster than it speaks here; its 8-bit build was three times
// slower), the voices offered, Misaki's British and American dictionaries (github.com, hexgrad/misaki) and its
// networks for words they lack. Nothing is sent anywhere once it's here.
mod files;
pub mod model;
mod thread;

pub use files::{
    KOKORO_DEFAULT, KOKORO_VOICES, KokoroVoice, fetch_kokoro, is_kokoro_voice, kokoro_dir, kokoro_here, kokoro_size,
    kokoro_voices,
};
pub use thread::{kokoro_busy, kokoro_say, let_go_kokoro};

pub fn remove_kokoro() -> crate::base::Res {
    let_go_kokoro();
    let _ = std::fs::remove_dir_all(kokoro_dir());
    Ok(())
}
