// What the person chose for conversation mode (Settings → Conversation mode), kept in the browser: read once, cleaned,
// saved on every change, and told to every part of the page that shows it.
import { useSyncExternalStore } from "react";
import { ADDRESS_MOST, MANNERS, NAME_MOST, OWN_COUNT, OWN_MOST } from "../../../shared/manner";

export interface TalkPrefs {
  /** The model that talks; "" for the chat's own. */
  model: string;
  /** The microphone stays open while the mode is on (off: push to talk). */
  always: boolean;
  /** While a reply is spoken, nothing is listened to (open speakers the echo canceller can't keep out). */
  deaf: boolean;
  /** The manner it speaks in (shared/manner.ts): a preset's id, or "own:<id>" for one of the person's own. */
  manner: string;
  /** How it addresses the person ("sir", a name; "" for nothing). Every manner uses it. */
  address: string;
  /** The person's own manners. */
  own: OwnManner[];
  /** What's said is sent without its "um"s and words said twice (tidy.ts). */
  tidy: boolean;
  /** The model thinks before it answers (off: it's told not to, and what it thinks is left out of the chat). */
  think: boolean;
  /** What it replies to: everything, what needs a reply, or hardly anything (server/src/talk/turn.rs). */
  replies: Replies;
  /** How long a pause sends what was said. */
  wait: Wait;
  /** How much of the conversation the model keeps in mind, in thousands of tokens (0: as much as any chat). */
  keeps: number;
}
/** What there is to pick for it. */
export const KEEPS = [8, 16, 32, 0];
export interface OwnManner {
  id: string;
  name: string;
  text: string;
}
const KEY = "portal-talk";
const cleanOwn = (v: unknown): OwnManner[] =>
  (Array.isArray(v) ? v : [])
    .filter((m) => m && typeof m.id === "string" && typeof m.name === "string" && typeof m.text === "string")
    .slice(0, OWN_COUNT)
    .map((m) => ({ id: m.id.slice(0, 40), name: m.name.slice(0, NAME_MOST), text: m.text.slice(0, OWN_MOST) }));
export type Wait = "quick" | "normal" | "patient";
/** The waits: its name, what it means, and how far it stretches the listener's pauses (listen.ts, endAfter). */
export const WAITS: [Wait, string, string, number][] = [
  ["quick", "talkSettings.waitOptions.quick", "talkSettings.waitOptions.quickHint", 0.65],
  ["normal", "talkSettings.waitOptions.normal", "talkSettings.waitOptions.normalHint", 1],
  ["patient", "talkSettings.waitOptions.patient", "talkSettings.waitOptions.patientHint", 2],
];
export type Replies = "always" | "needed" | "rarely";
/** How often it replies: its name and what it means. */
export const REPLIES: [Replies, string, string][] = [
  ["always", "talkSettings.replyOptions.always", "talkSettings.replyOptions.alwaysHint"],
  ["needed", "talkSettings.replyOptions.needed", "talkSettings.replyOptions.neededHint"],
  ["rarely", "talkSettings.replyOptions.rarely", "talkSettings.replyOptions.rarelyHint"],
];
const clean = (v: Partial<TalkPrefs> | null): TalkPrefs => {
  const own = cleanOwn(v?.own),
    m = typeof v?.manner === "string" ? v.manner : "";
  const manner = MANNERS.some((x) => x.id === m) || own.some((x) => `own:${x.id}` === m) ? m : "plain";
  return {
    model: typeof v?.model === "string" ? v.model : "",
    always: v?.always !== false,
    deaf: v?.deaf === true,
    tidy: v?.tidy !== false,
    think: v?.think !== false,
    keeps: KEEPS.includes(v?.keeps as number) ? v!.keeps! : 16,
    wait: WAITS.some((w) => w[0] === v?.wait) ? v!.wait! : "normal",
    replies: REPLIES.some((r) => r[0] === v?.replies) ? v!.replies! : "needed",
    manner,
    address: typeof v?.address === "string" ? v.address.slice(0, ADDRESS_MOST) : "",
    own,
  };
};
/** The person's own manner in use, if it's one of theirs. */
export const ownInUse = (p: TalkPrefs) => p.own.find((x) => `own:${x.id}` === p.manner);
/** The manner in use, by its name (a preset's, or the person's own). */
export const mannerName = (p: TalkPrefs) =>
  ownInUse(p)?.name || MANNERS.find((x) => x.id === p.manner)?.name || "Plain";
const readPrefs = () => {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return clean(null);
  }
};
let prefs = readPrefs();
const subs = new Set<() => void>();
export const talkPrefs = () => prefs;
export function setTalkPrefs(next: Partial<TalkPrefs>) {
  prefs = clean({ ...prefs, ...next });
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: kept for this page */
  }
  for (const f of subs) f();
}
export const useTalkPrefs = () =>
  useSyncExternalStore((f) => {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  }, talkPrefs);
