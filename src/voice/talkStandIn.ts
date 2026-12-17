// The stand-in conversation mode speaks with when there's no voice (talkSpeech.ts): it says nothing, only writes down
// what would have been said (`window.__talkSaid`), and takes as long as speaking would when asked to.
import type { SpeakModule } from "./talkSpeech";

declare global {
  interface Window {
    __talkSaid?: string[];
  }
}
const fans = new Set<(on: boolean) => void>();
let talking = false,
  end: (() => void) | null = null,
  timer = 0,
  due = 0,
  left = 0;
const queue: { text: string; done: () => void }[] = [];
const msPerWord = () => {
  try {
    return Math.max(0, Number(localStorage.getItem("talk-stand-in-ms")) || 0);
  } catch {
    return 0;
  }
};
const set = (on: boolean) => {
  if (talking === on) return;
  talking = on;
  for (const f of fans) f(on);
};
const wait = (ms: number) => {
  due = Date.now() + ms;
  timer = window.setTimeout(() => {
    end?.();
    next();
  }, ms);
};
function next() {
  const q = queue.shift();
  if (!q) {
    set(false);
    return;
  }
  (window.__talkSaid ||= []).push(q.text);
  const ms = msPerWord() * q.text.split(/\s+/).filter(Boolean).length;
  if (!ms) {
    q.done();
    return next();
  }
  set(true);
  end = () => {
    end = null;
    clearTimeout(timer);
    q.done();
  };
  wait(ms);
}
export const standIn: SpeakModule = {
  speakReady: async () => false,
  speak: (text, opts) =>
    new Promise<void>((done) => {
      if (opts?.interrupt) standIn.stopSpeaking();
      queue.push({ text, done });
      if (!talking) next();
    }),
  // (Lines are said as one text: nothing is told when each starts, as nothing is drawn by them without a voice.)
  speakLines: (items, opts) => standIn.speak(items.map((x) => x.text).join(" "), opts),
  stopSpeaking: () => {
    left = 0;
    for (const q of queue.splice(0)) q.done();
    end?.();
    set(false);
  },
  pauseSpeaking: () => {
    if (!end || left) return;
    clearTimeout(timer);
    left = Math.max(1, due - Date.now());
  },
  resumeSpeaking: () => {
    if (!left) return;
    const ms = left;
    left = 0;
    if (end) wait(ms);
  },
  isSpeaking: () => talking,
  onSpeaking: (fn) => {
    fans.add(fn);
    return () => {
      fans.delete(fn);
    };
  },
  // Markdown as it would be read: no marks, no code, links as their words.
  speakable: (md) =>
    md
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
      .replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/\s+/g, " ")
      .trim(),
};
