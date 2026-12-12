// What conversation mode (Talk.tsx) speaks with: the speech module (./speak.ts: text to speech on this computer) when
// it's there and ready, else a stand-in that speaks nothing and only writes down what would have been said. So the mode
// works without a voice (the replies are text then), and can be tried without one: the stand-in's record is
// `window.__talkSaid`, and `localStorage["talk-stand-in-ms"]` (milliseconds a word) makes it take as long as speaking
// would, so the panel shows "Speaking" meanwhile. Nothing else here knows which of the two answers.
//
// The speech module is looked for at build time (import.meta.glob finds nothing when the file isn't there, and the
// build doesn't fail), and loaded the first time it's needed.

/** What ./speak.ts gives. */
export interface SpeakModule {
  speakReady(): Promise<boolean>;
  speak(text: string, opts?: { voice?: string; rate?: number; interrupt?: boolean }): Promise<void>;
  stopSpeaking(): void;
  isSpeaking(): boolean;
  onSpeaking(fn: (speaking: boolean) => void): () => void;
  speakable(markdown: string): string;
}

const found = import.meta.glob<SpeakModule>("./speak.ts");
const load = found["./speak.ts"];
let real: SpeakModule | null = null, asked: Promise<boolean> | null = null;
const whole = (m: Partial<SpeakModule> | null): m is SpeakModule => !!m && (["speakReady", "speak", "stopSpeaking", "isSpeaking", "onSpeaking", "speakable"] as const).every((k) => typeof m[k] === "function");

// ---- The stand-in ----------------------------------------------------------------------------------------------------
declare global { interface Window { __talkSaid?: string[] } }
const fans = new Set<(on: boolean) => void>();
let talking = false, end: (() => void) | null = null, timer = 0;
const queue: { text: string; done: () => void }[] = [];
const msPerWord = () => { try { return Math.max(0, Number(localStorage.getItem("talk-stand-in-ms")) || 0); } catch { return 0; } };
const set = (on: boolean) => { if (talking === on) return; talking = on; for (const f of fans) f(on); };
function next() {
  const q = queue.shift();
  if (!q) { set(false); return; }
  (window.__talkSaid ||= []).push(q.text);
  const ms = msPerWord() * q.text.split(/\s+/).filter(Boolean).length;
  if (!ms) { q.done(); return next(); }
  set(true);
  end = () => { end = null; clearTimeout(timer); q.done(); };
  timer = window.setTimeout(() => { end?.(); next(); }, ms);
}
const standIn: SpeakModule = {
  speakReady: async () => false,
  speak: (text, opts) => new Promise<void>((done) => { if (opts?.interrupt) standIn.stopSpeaking(); queue.push({ text, done }); if (!talking) next(); }),
  stopSpeaking: () => { for (const q of queue.splice(0)) q.done(); end?.(); set(false); },
  isSpeaking: () => talking,
  onSpeaking: (fn) => { fans.add(fn); return () => { fans.delete(fn); }; },
  // Markdown as it would be read: no marks, no code, links as their words.
  speakable: (md) => md.replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "").replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, "$2").replace(/\s+/g, " ").trim(),
};

/** Whether a real voice speaks (the speech module is there and says it's ready). Asked once; `again` asks anew. */
export function voiceReady(again = false): Promise<boolean> {
  if (asked && !again) return asked;
  asked = (async () => {
    try {
      const m = load ? await load() : null;
      if (!whole(m) || !(await m.speakReady())) { real = null; return false; }
      real = m; return true;
    } catch { real = null; return false; }
  })();
  return asked;
}
/** The one that speaks now: the module once it's ready, the stand-in until then. */
const now = (): SpeakModule => real || standIn;

export const speak: SpeakModule["speak"] = (text, opts) => now().speak(text, opts);
/** Stops both (the stand-in may still be "speaking" from before the module was ready). */
export const stopSpeaking = () => { standIn.stopSpeaking(); real?.stopSpeaking(); };
export const isSpeaking = () => standIn.isSpeaking() || !!real?.isSpeaking();
export const onSpeaking: SpeakModule["onSpeaking"] = (fn) => {
  const offs = [standIn.onSpeaking(() => fn(isSpeaking()))];
  let gone = false;
  // (The module's own, once it's known.)
  void voiceReady().then(() => { if (!gone && real) offs.push(real.onSpeaking(() => fn(isSpeaking()))); });
  return () => { gone = true; offs.forEach((f) => f()); };
};
export const speakable = (md: string) => (real ? real.speakable(md) : standIn.speakable(md));
