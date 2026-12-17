// What conversation mode (Talk.tsx) speaks with: the speech module (./speak/: text to speech on this computer) when
// it's there and ready, else a stand-in that speaks nothing and only writes down what would have been said. So the mode
// works without a voice (the replies are text then), and can be tried without one: the stand-in's record is
// `window.__talkSaid`, and `localStorage["talk-stand-in-ms"]` (milliseconds a word) makes it take as long as speaking
// would, so the panel shows "Speaking" meanwhile. Nothing else here knows which of the two answers.
//
// The speech module is looked for at build time (import.meta.glob finds nothing when the file isn't there, and the
// build doesn't fail), and loaded the first time it's needed.
import { standIn } from "./talkStandIn";

/** A line to say as one sound, and who's told when its sound starts (when it began and how long it lasts, by the clock
 *  it plays to) and when it's over (said, or skipped). As ./speak/ has it. */
export interface LineToSay {
  text: string;
  begin?: (t: { start: number; dur: number; clock: () => number }) => void;
  end?: () => void;
}

/** What ./speak/ gives. */
export interface SpeakModule {
  speakReady(): Promise<boolean>;
  speak(text: string, opts?: { voice?: string; rate?: number; interrupt?: boolean; lang?: "en" | "de" }): Promise<void>;
  speakLines(
    items: LineToSay[],
    opts?: { voice?: string; rate?: number; interrupt?: boolean; lang?: "en" | "de" },
  ): Promise<void>;
  stopSpeaking(): void;
  pauseSpeaking(): void;
  resumeSpeaking(): void;
  isSpeaking(): boolean;
  onSpeaking(fn: (speaking: boolean) => void): () => void;
  speakable(markdown: string): string;
}

const found = import.meta.glob<SpeakModule>("./speak/index.ts");
const load = found["./speak/index.ts"];
let real: SpeakModule | null = null,
  asked: Promise<boolean> | null = null;
const whole = (m: Partial<SpeakModule> | null): m is SpeakModule =>
  !!m &&
  (
    [
      "speakReady",
      "speak",
      "speakLines",
      "stopSpeaking",
      "pauseSpeaking",
      "resumeSpeaking",
      "isSpeaking",
      "onSpeaking",
      "speakable",
    ] as const
  ).every((k) => typeof m[k] === "function");

/** Whether a real voice speaks (the speech module is there and says it's ready). Asked once; `again` asks anew. */
export function voiceReady(again = false): Promise<boolean> {
  if (asked && !again) return asked;
  asked = (async () => {
    try {
      const m = load ? await load() : null;
      if (!whole(m) || !(await m.speakReady())) {
        real = null;
        return false;
      }
      real = m;
      return true;
    } catch {
      real = null;
      return false;
    }
  })();
  return asked;
}
/** The one that speaks now: the module once it's ready, the stand-in until then. */
const now = (): SpeakModule => real || standIn;

export const speak: SpeakModule["speak"] = (text, opts) => now().speak(text, opts);
export const speakLines: SpeakModule["speakLines"] = (items, opts) => now().speakLines(items, opts);
/** A real voice speaks (its lines say when they start, so the reply can be drawn in step: pace/). */
export const voiceIsReal = () => !!real;
/** Stops both (the stand-in may still be "speaking" from before the module was ready). */
export const stopSpeaking = () => {
  standIn.stopSpeaking();
  real?.stopSpeaking();
};
/** Holds what's being said (someone may be starting to talk), and goes on with it. */
export const pauseSpeaking = () => {
  standIn.pauseSpeaking();
  real?.pauseSpeaking();
};
export const resumeSpeaking = () => {
  standIn.resumeSpeaking();
  real?.resumeSpeaking();
};
export const isSpeaking = () => standIn.isSpeaking() || !!real?.isSpeaking();
export const onSpeaking: SpeakModule["onSpeaking"] = (fn) => {
  const offs = [standIn.onSpeaking(() => fn(isSpeaking()))];
  let gone = false;
  // (The module's own, once it's known.)
  void voiceReady().then(() => {
    if (!gone && real) offs.push(real.onSpeaking(() => fn(isSpeaking())));
  });
  return () => {
    gone = true;
    offs.forEach((f) => f());
  };
};
export const speakable = (md: string) => (real ? real.speakable(md) : standIn.speakable(md));
