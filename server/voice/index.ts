// Voice input: what the person says into the microphone, turned into text on this computer, while they speak.
//
// The page sends the sound as it records it (16 kHz, one channel), and gets back the text so far, again and again. The
// text is Whisper's (the "base" model, which knows English and German among others, run by transformers.js) or
// Parakeet's, on the processor's cores, in a thread of its own so the server goes on answering. Both are downloads
// (Settings → Voice input, kept in data/voice/), and so is the engine they run on: nothing of it comes with the app.
// The sound itself never leaves the computer.
//
// So that a long dictation stays quick and what's shown doesn't change under the reader, the text *settles* as it
// goes: the recording is cut at the speaker's pauses (found by loudness), a stretch that ended with a pause is
// transcribed once as a whole and then left alone, and only the stretch still being spoken (the "tail", a few seconds)
// is worked out again on every pass. That is what shows while they speak. When they stop, the whole recording is heard
// once more at once (ten seconds of it in a third of a second, a minute in two), and that is the text: pieces heard
// one by one each come out as a sentence of their own ("how much would That cost", a word lost or doubled where two
// met), which the model hearing it all doesn't do (measured on a bench of spoken sentences; the joins that are left
// are in shared/voicetext.ts). Names it should know are put right in it last.
//
//   GET    /api/voice                 → {model, ready, loading?: 0..1, available, …what's downloaded}
//   PUT    /api/voice/engine          {engine}                 which model is used (one that's downloaded)
//   POST   /api/voice/whisper|parakeet|ultra                   downloads it (and the engine, when it isn't here)
//   DELETE /api/voice/whisper|parakeet|ultra                   stops its download, or removes it (the last one: the engine too)
//   GET    /api/voice/warm            → {ready}                the model is loaded now (the pointer is on the microphone)
//   POST   /api/voice/start           → {id, ready}            a recording begins (and the model is loaded)
//   POST   /api/voice/:id/audio       raw 16-bit samples, 16 kHz, one channel, little-endian; every quarter second or so
//   GET    /api/voice/:id/text        server-sent events: {text, settled} whenever it changes (text: all of it; settled:
//                                     the part that won't change), {loading: 0..1} while the model is fetched, {error}
//   POST   /api/voice/:id/stop        → {text, language}       all of it is heard once more, and that's the text
//   GET|PUT /api/voice/words          {words} → {words, known} the person's names to know, and the ones it knows anyway
//   DELETE /api/voice/:id             → {ok}                   thrown away
//
// The parts: files.ts (what's on disk), fetch.ts and download.ts (getting it), threads.ts and model.ts (the model's
// thread), session.ts, levels.ts, passes.ts and recording.ts (a recording heard), names.ts, and routes.ts.
export { VOICE_MODEL, ENGINE_SIZE, engineHere, engineUsers } from "./files";
export type { VoiceEngine } from "./files";
export { fetchEngine, save } from "./fetch";
export { engineUnused, fetchingEngine } from "./download";
export { lib } from "./model";
export { speechFrames } from "./levels";
export { knownNames } from "./names";
export { handleVoice } from "./routes";
