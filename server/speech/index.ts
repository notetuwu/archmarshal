// Reading aloud: text turned into speech on this computer, the mirror of voice input (voice.ts).
//
// The voice is Supertone's Supertonic 3 (the ONNX export Supertone published, 31 languages with English and German
// among them, ten preset voices that each speak all of them), run with onnxruntime-node on the processor's cores, in a
// thread of its own that stays loaded between sentences. It needs no dictionary of pronunciations: the model reads the
// letters themselves. Its files are a download (Settings → Voice, kept in data/voice/supertonic-3/), and so is the
// engine it runs on, the same one voice input uses: nothing of it comes with the app, and once it's here nothing is
// sent anywhere.
//
// Kokoro (server/kokoro/) is the second engine, another download: the more natural voice, English only. With both, each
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
import { kokoroHere, letGoKokoro } from "../kokoro";
import { engineUsers } from "../voice";
import { download } from "./download";
import { letGo } from "./thread";
import { here } from "./voices";

export { handleSpeech } from "./routes";
export type { SpeechVoice } from "./voices";

engineUsers.push({
  here: () => here() || kokoroHere(),
  letGo: () => {
    letGo();
    letGoKokoro();
  },
  fetchingEngine: () => download?.stage === "engine" && !download.error,
});
