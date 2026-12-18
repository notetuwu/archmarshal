// Reading aloud: text turned into speech on this computer, the mirror of voice input (voice).
//
// The voice is Supertone's Supertonic 3 (the ONNX export Supertone published, 31 languages with English and German
// among them, ten preset voices that each speak all of them), run in the voice worker on the processor's cores, loaded
// between sentences. It needs no dictionary of pronunciations: the model reads the letters themselves. Its files are a
// download (Settings → Voice, kept in data/voice/supertonic-3/), and so is the engine it runs on, the same one voice
// input uses: nothing of it comes with the app, and once it's here nothing is sent anywhere.
//
// Kokoro (kokoro) is the second engine, another download: the more natural voice, English only. With both, each
// sentence is read by the voice picked for its language (one for English, one for German), and a sentence in a
// language its voice doesn't speak goes to the other engine.
//
//   GET    /api/voice/speech                 → {installed, ready, voice, voiceDe, rate, auto, size, kokoro, …the download}
//   PUT    /api/voice/speech                 {voice?, voiceDe?, rate?, auto?}   what's picked (data/voice/speech.json);
//                                            voice: English's (either engine's), voiceDe: German's (Supertonic's)
//   POST   /api/voice/supertonic|kokoro      downloads it (and the engine, when it isn't here)
//   DELETE /api/voice/supertonic|kokoro      stops its download, or removes it (and the engine, when nothing else uses it)
//   GET    /api/voice/voices                 → [{id, name, engine, languages, accent?, gender, installed}]
//   POST   /api/voice/speak                  {text, voice?, rate?, lang?} → audio/wav (16-bit, one channel) of that text:
//                                            a sentence or a few; asked while another is made, it waits its turn;
//                                            lang ("en"/"de"): the language around it, for a sentence too short to tell;
//                                            voice: for the sentences in a language it speaks (else the picked one's)
mod download;
pub mod model;
mod prefs;
mod routes;
mod say;
mod sound;
mod synthesize;
#[cfg(test)]
mod tests;
mod thread;
mod voices;

use crate::base::*;

/// Sound made of text.
#[derive(Clone, Debug, Default)]
pub struct Sound {
    pub pcm: Vec<f32>,
    pub rate: u32,
    pub ms: i64,
}

/// Reading aloud runs on the voice engine (registered when first asked, by voice or here): it stays while either of its models is here, its models are let go before
/// the engine is replaced, and only one download fetches the engine at a time.
pub fn register() {
    thread_local! {
        static DONE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }
    if DONE.replace(true) {
        return;
    }
    crate::voice::add_engine_user(crate::voice::EngineUser {
        here: Rc::new(|| voices::here() || crate::kokoro::kokoro_here()),
        let_go: Rc::new(|| {
            thread::let_go();
            crate::kokoro::let_go_kokoro();
        }),
        fetching_engine: Rc::new(|| {
            download::download().is_some_and(|d| d.d.borrow().stage == "engine" && d.error.is_none())
        }),
    });
}

pub async fn handle_speech(req: &Rc<Req>) -> Handled {
    register();
    routes::handle_speech(req).await
}
