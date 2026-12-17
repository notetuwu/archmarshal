// The queue of lines to say, and what plays them (the page's AudioContext): the one state every part of reading aloud
// shares, and who's told when speaking starts and stops.
import type { Lang } from "../../../shared/sayable";

/** When a line's sound began and how long it lasts, by the clock it plays to (the AudioContext's, which stands still
 *  while the voice is held): what conversation mode draws the reply's words by (pace.ts). */
export interface LineTiming {
  start: number;
  dur: number;
  clock: () => number;
}
/** A line to say, and who wants to know when its sound starts and when it's over (said, or skipped). */
export interface LineToSay {
  text: string;
  begin?: (t: LineTiming) => void;
  end?: () => void;
}
export interface Line extends LineToSay {
  voice?: string;
  rate?: number;
  lang?: Lang;
  audio?: Promise<AudioBuffer | null>;
  stop?: AbortController;
  last?: () => void;
}
/** The queue and its player. `lastLang`: the language of what was said last (a line with too few words to tell,
 *  "1.964,55 € netto.", is said in it). `gen`: raised by stopSpeaking, what was under way before it is dropped.
 *  `paused`: held on purpose (pauseSpeaking). */
export const q = {
  lastLang: undefined as Lang | undefined,
  lines: [] as Line[],
  gen: 0,
  ctx: null as AudioContext | null,
  playing: null as AudioBufferSourceNode | null,
  pumping: false,
  speaking: false,
  paused: false,
};
const listeners = new Set<(speaking: boolean) => void>();
/** What's waited for (each speak()'s promise), resolved when it's said or stopped. */
export const waiting = new Set<() => void>();
/** How many sentences are being made ahead of the one that plays. */
export const AHEAD = 2;

export function setSpeaking(on: boolean) {
  if (on === q.speaking) return;
  q.speaking = on;
  for (const f of listeners) f(on);
}
export const isSpeaking = () => q.speaking;
export function onSpeaking(fn: (speaking: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Who waits for the voice to go on after it was held. */
export const unpause = new Set<() => void>();
export const isPaused = () => q.paused;
