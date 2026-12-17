// Conversation mode's microphone when it listens all the time (Talk.tsx): it stays open, hears when the person starts
// and stops talking, and hands each thing they say to the server's recogniser (server/voice/) as a recording of its
// own: the same recordings the message box's microphone makes, so the sound never leaves this computer.
//
// Telling talk from everything else, in frames of 20 ms at 16 kHz:
//   - loud enough: above the room's own level (followed as it changes: down at once, up slowly) by a margin, and above
//     a least level that is low enough for a quiet microphone;
//   - speech, by a voice activity model run in the page (vad.ts: Silero VAD, worked out in plain code, its numbers
//     fetched when the microphone opens): every 32 ms, how likely that is someone speaking. Its last three pieces
//     (96 ms) all speech, and some of the last 200 ms loud. Stricter while a reply is being spoken (`strict`): four
//     pieces, more of 240 ms loud, a larger margin. A fan, typing, a click, a knock, a door, breathing don't start it
//     (measured: noise that started the plain rule 2 to 15 times a minute starts it none), a voice under a loud fan
//     does, and sooner;
//   - without the model (its numbers couldn't be fetched): voiced, the frame repeating itself at a voice's pitch, 80 to
//     400 Hz (normalised autocorrelation), most of the last 200 ms loud and some of it voiced.
// Half a second from before that moment goes along, so the first word isn't cut. What starts this way is only
// "maybe talk" until the recogniser's text has a word that isn't the reply's own (`echo`), or there has been over a
// second of speech; a maybe that ends is dropped (`nothing`). The recording runs until the person has been quiet for a
// while (by the model: typing or a fan going on doesn't keep it open), and how long depends on what was heard so far
// (endAfter): shorter after a whole sentence, longer after a fragment or a trailing "and".
//
// The model can't tell the reply's own voice coming back through the microphone from the person's: the browser's echo
// canceller, the larger margin while it speaks, and the recogniser's words (`echo`) do that.
//
// The parts: Listener.ts (the listener), open.ts (opening the microphone), frame.ts (what each frame is),
// utterance.ts (recording what's said), words.ts, tuning.ts, server.ts, log.ts (talkLog), types.ts.
export type { Hearing, ListenHooks, ListenOpts } from "./types";
export { endAfter, noWords } from "./words";
export { talkLog } from "./log";
export { vadFile } from "./server";
export { Listener } from "./Listener";
