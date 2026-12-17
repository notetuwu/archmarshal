// Reading aloud, in the page: text goes to the server sentence by sentence (server/speech/ makes the sound on this
// computer), and each sentence is played as soon as its sound is there, while the next ones are being made. One queue
// for the whole page: a second speak() is said after the first, unless it interrupts. It plays through the page's own
// AudioContext, so the browser's echo canceller has it as its reference while conversation mode listens.
//
// Also what of an answer's Markdown is worth saying (speakable), the person's choices (the voice, how fast, whether
// answers are read by themselves: useSpeech), and which answer is being read (readAnswer, useReading).
//
// The parts: setup.ts (what's set up and picked), state.ts (the queue's state), sentences.ts, queue.ts (speak,
// speakLines), play.ts (the player), stop.ts (hold, go on, stop), errors.ts, markdown.ts (speakable), reading.ts and
// reading-state.ts (which answer is read). talkSpeech.ts loads this folder by its index, and checks it gives what
// conversation mode needs.
export { setSpeechState, speakReady, speechState, useSpeech, type SpeechState } from "./setup";
export { isPaused, isSpeaking, onSpeaking, type LineTiming, type LineToSay } from "./state";
/** Where a sentence ends (shared/sayable/, the same as the server's): not in "1.964,55 €", "am 3. Oktober", "z. B.". */
export { SENTENCE_END } from "../../../shared/sayable";
export { firstCut, sentences } from "./sentences";
export { onSpeechError, speechError } from "./errors";
export { speak, speakLines } from "./queue";
export { pauseSpeaking, resumeSpeaking, stopSpeaking } from "./stop";
export { speakable } from "./markdown";
export { followAnswer, readAnswer, useReading } from "./reading";
