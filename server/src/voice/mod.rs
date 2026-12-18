// Voice input: what the person says into the microphone, turned into text on this computer, while they speak.
//
// The page sends the sound as it records it (16 kHz, one channel), and gets back the text so far, again and again. The
// text is Whisper's (the "base" model, which knows English and German among others) or Parakeet's, on the processor's
// cores, in the voice worker: a program of its own (`archmarshal --worker voice`, worker/), started when a model is
// first wanted and ended when none is held any more, so its memory goes back entirely. Both models are downloads
// (Settings → Voice input, kept in data/voice/), and so is the engine they run on (engine.rs): nothing of it comes with
// the app. The sound itself never leaves the computer.
//
// So that a long dictation stays quick and what's shown doesn't change under the reader, the text *settles* as it
// goes: the recording is cut at the speaker's pauses (found by loudness), a stretch that ended with a pause is
// transcribed once as a whole and then left alone, and only the stretch still being spoken (the "tail", a few seconds)
// is worked out again on every pass. That is what shows while they speak. When they stop, the whole recording is heard
// once more at once (whole.rs), and that is the text: pieces heard one by one each come out as a sentence of their own,
// which the model hearing it all doesn't do (the joins that are left are in shared::voicetext). Names it should know
// are put right in it last.
//
//   GET    /api/voice                 → {model, ready, loading?: 0..1, available, …what's downloaded}
//   PUT    /api/voice/engine          {engine}                 which model is used (one that's downloaded)
//   POST   /api/voice/whisper|parakeet|ultra                   downloads it (and the engine, when it isn't here)
//   DELETE /api/voice/whisper|parakeet|ultra                   stops its download, or removes it (the last one: the engine too)
//   GET    /api/voice/warm            → {ready}                the model is loaded now (the pointer is on the microphone)
//   POST   /api/voice/start           → {id, ready}            a recording begins (and the model is loaded)
//   POST   /api/voice/:id/audio       raw 16-bit samples, 16 kHz, one channel, little-endian; every quarter second or so
//   GET    /api/voice/:id/text        server-sent events: {text, settled} whenever it changes, {loading: 0..1}, {error}
//   POST   /api/voice/:id/stop        → {text, language}       all of it is heard once more, and that's the text
//   GET|PUT /api/voice/words          {words} → {words, known} the person's names to know, and the ones it knows anyway
//   DELETE /api/voice/:id             → {ok}                   thrown away
//
// The parts: files.rs and engine.rs (what's on disk), fetch.rs and download.rs (getting it), model.rs (the model in
// the worker), session.rs, levels.rs, passes.rs, whole.rs and recording.rs (a recording heard), names.rs, routes.rs;
// the worker's own side: worker/, whisper/, parakeet.rs.
mod download;
mod engine;
mod fetch;
mod files;
mod levels;
mod model;
mod names;
pub mod parakeet;
mod passes;
mod recording;
mod routes;
mod session;
#[cfg(test)]
pub mod tests;
pub mod whisper;
mod whole;
pub mod worker;

use crate::base::*;
use serde::Serialize;

pub use download::{engine_unused, fetching_engine};
pub use engine::{add_engine_user, engine_here, engine_library, engine_size};
pub use fetch::{fetch_engine, get, save};
pub use files::read_json;
pub use routes::handle_voice;
pub use worker::client::end_all;
pub use worker::main::worker_main;

/// A download as it goes on (Settings shows it).
#[derive(Clone, Debug, Default, Serialize)]
pub struct Download {
    pub stage: String,
    pub received: i64,
    pub total: i64,
}
/// A part of Archmarshal that uses the voice engine (onnxruntime): it stays as long as one does.
#[derive(Clone)]
pub struct EngineUser {
    pub here: Rc<dyn Fn() -> bool>,
    pub let_go: Rc<dyn Fn()>,
    pub fetching_engine: Rc<dyn Fn() -> bool>,
}
