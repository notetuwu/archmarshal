// Conversation mode: talking with a chat while it has the work done in the background. A switch in the message box
// (`AudioLines`, beside the microphone) or "Talk with this chat" in the palette turns it on for the chat. Then:
//   - "Listen all the time" (Settings → Conversation mode, on by default): the microphone stays open (listen.ts). It
//     hears when the person starts and stops talking, and what they said is sent when they've paused: sooner after a
//     whole sentence, later after a fragment or a trailing "and". More said before the answer has begun goes into the
//     same message (the turn is stopped and the message said again, longer). Off: push to talk, as for dictation
//     (click the microphone, or hold Ctrl+Space).
//   - The reply is the chat's answer as always, spoken sentence by sentence as it's written (talkSpeech.ts), and drawn
//     in step with the voice (pace.ts): its words show as they're said. A sentence written before a tool is said once.
//     Talking over it holds it at once, and once
//     the recogniser has words that aren't the reply's own, stops it, and stops the reply being written (the
//     conversation's turn only: its tasks go on). A cough or a knock only holds it for a moment. "Don't listen while it
//     speaks" is for open speakers that the echo canceller can't keep out: then it's stopped by Stop or Ctrl+Space.
//   - The chat's turns are answered by the conversation model (Settings; the chat's own by default), told to speak
//     briefly and to hand the work to background tasks run by the chat's model (server/talk.ts).
//   - When a task finishes, fails, asks something or wants an OK, the conversation is told at a quiet moment (not
//     while the person talks, nor while a reply is written or spoken), and says so.
// One conversation at a time holds the microphone and speaks (in this page, and across the page's tabs): turning it
// on in a second chat pauses the first, whose bar offers to take it back.
// A quiet bar over the message box says what it's doing, lists the tasks, has Stop, Mute and Leave.
// Out of sight the conversation goes on: the person goes to an app, Mail, a project or another chat, and it keeps
// listening, sending and speaking from where it is (its chat stays loaded behind the other views, App.tsx), shown in the
// island at the top (ChatIsland.tsx, from `useConversation`). It takes them places from there too (go_to, an app's
// tool that shows its page). When its chat can't stay (deleted, its tab closed), it ends, and the island says so.
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AudioLines, Check, CircleHelp, LoaderCircle, Mic, MicOff, ShieldQuestion, Square, TriangleAlert, Volume2, X } from "lucide-react";
import type { ChatMessage, ModelList } from "../../shared/types";
import type { ChatRun } from "../../shared/projects";
import { api } from "../api";
import { Projects } from "../projects/runs";
import { ModelPick } from "../code/settings/AiSettings";
import { isSpeaking, onSpeaking, pauseSpeaking, resumeSpeaking, speak, speakable, speakLines, stopSpeaking, voiceIsReal, voiceReady } from "./talkSpeech";
import { Pace, segsOf, type Seg } from "./pace";
import { Listener, noWords, talkLog, type Hearing } from "./listen";
import "../code/css/inlineai.css";

// ---- What the person chose (Settings → Conversation mode), kept in the browser -------------------------------------
export interface TalkPrefs {
  /** The model that talks; "" for the chat's own. */
  model: string;
  /** The microphone stays open while the mode is on (off: push to talk). */
  always: boolean;
  /** While a reply is spoken, nothing is listened to (open speakers the echo canceller can't keep out). */
  deaf: boolean;
}
const KEY = "portal-talk";
const clean = (v: Partial<TalkPrefs> | null): TalkPrefs => ({ model: typeof v?.model === "string" ? v.model : "", always: v?.always !== false, deaf: v?.deaf === true });
const readPrefs = () => { try { return clean(JSON.parse(localStorage.getItem(KEY) || "null")); } catch { return clean(null); } };
let prefs = readPrefs();
const subs = new Set<() => void>();
export const talkPrefs = () => prefs;
export function setTalkPrefs(next: Partial<TalkPrefs>) {
  prefs = clean({ ...prefs, ...next });
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* storage blocked: kept for this page */ }
  for (const f of subs) f();
}
export const useTalkPrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, talkPrefs);

/** Settings → Conversation mode. */
export function TalkSettings({ onNote }: { onNote: (note: string) => void }) {
  const p = useTalkPrefs();
  const [models, setModels] = useState<ModelList | null>(null), [failed, setFailed] = useState("");
  useEffect(() => { api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message)); }, []);
  const picked = models?.models.find((m) => m.id === p.model);
  return <>
    <p className="lead">Talk with a chat while it has the work done in the background. Switch it on in the message box (Talk, beside the microphone). The reply is spoken as it's written and shown as text. The chat's own model does the tasks; another model can do the talking, so a local model can work while you talk.</p>
    <div className="box ai-set">
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>Model for conversation</span>
          <ModelPick models={models} failed={failed} value={p.model} onChange={(model) => { setTalkPrefs({ model }); onNote("Saved"); }} none="The chat's own model" what="talks"
            about="The model you talk with. It answers in a sentence or two and hands the work to tasks that the chat's own model does. A quick model over the internet answers fastest while a local model works." />
        </div>
      </div>
      {p.model && models && !picked && <span className="ai-set-warn"><TriangleAlert />That model isn't among the ones that answer right now: the chat's own model talks until it's back.</span>}
      {picked?.starts && <span className="ai-set-warn"><TriangleAlert />Strata isn't running {picked.name}: talking would start it, in place of the model it runs (the one that may be doing the work).</span>}
      <label className="check" title="The microphone stays on while conversation mode is on: it hears when you start and stop talking, sends what you said when you pause, and stops talking when you talk over it. Mute in the bar closes the microphone."><input type="checkbox" checked={p.always} onChange={(e) => { setTalkPrefs({ always: e.target.checked }); onNote("Saved"); }} /> Listen all the time</label>
      <span className="muted small">{p.always ? "Talk whenever you like; talking over a reply stops it. What you say is turned into text on this computer." : "Off: you hold Ctrl+Space or click the microphone each time you talk. Talking while it speaks cuts it off."}</span>
      {p.always && <>
        <label className="check" title="For speakers it hears itself through: while a reply is spoken, the microphone hears nothing, and you stop the reply with Stop in the bar or Ctrl+Space. With headphones, leave this off."><input type="checkbox" checked={p.deaf} onChange={(e) => { setTalkPrefs({ deaf: e.target.checked }); onNote("Saved"); }} /> Don't listen while it speaks</label>
        <span className="muted small">Only if it cuts itself off when you use speakers. Then Stop or Ctrl+Space interrupts it.</span>
      </>}
    </div>
  </>;
}

// ---- Who holds the microphone ---------------------------------------------------------------------------------------
/** The one conversation (a view of a chat) that listens and speaks; null: none. */
let holder: symbol | null = null;
const holders = new Set<() => void>();
/** Every view in conversation mode, and its chat (a chat shown twice hands over to its other view when one goes). */
const views = new Map<symbol, string | null>();
const tab = Math.random().toString(36).slice(2);
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("archmarshal-talk") : null;
function hold(me: symbol | null, tell = true) {
  if (holder === me) return;
  holder = me;
  for (const f of holders) f();
  // (Another tab's conversation lets go.)
  if (me && tell) channel?.postMessage({ claim: tab });
}
if (channel) channel.onmessage = (e) => { if (e.data?.claim && e.data.claim !== tab) hold(null, false); };
const useHolder = () => useSyncExternalStore((f) => { holders.add(f); return () => { holders.delete(f); }; }, () => holder);

// ---- The conversation as the rest of the page sees it ---------------------------------------------------------------
/** The chats it's on in, for this page: a chat shown again (in a project's tile, after the Overview made it; back from
 *  another view) is still in it. */
const onIn = new Set<string>();
/** What the island shows of the conversation that holds the microphone (ChatIsland.tsx). */
export interface Conversation {
  chatId: string | null;
  /** The model talked with, by name. */
  talker: string;
  kind: "opening" | "listening" | "hearing" | "getting" | "thinking" | "speaking" | "muted" | "warn" | "push" | "paused";
  /** What the bar says ("Listening", "Hearing you: …"). */
  words: string;
  /** What's being heard so far. */
  heard: string;
  tasks: Task[];
  muted: boolean;
  /** It listens all the time (so it can be muted). */
  always: boolean;
  /** A reply is being written or said (so it can be stopped). */
  replying: boolean;
}
let version = 0, shown: Conversation | null = null, shownBy: symbol | null = null;
/** How it ended, when it couldn't go on (its chat was closed): said in the island for a while. */
let ended: { text: string; at: number } | null = null;
const fans = new Set<() => void>();
const changed = () => { version++; for (const f of fans) f(); };
const useVersion = () => useSyncExternalStore((f) => { fans.add(f); return () => { fans.delete(f); }; }, () => version);
/** What the holder does when the island's buttons are pressed. */
const acts = { stop: () => {}, mute: () => {} };
/** The microphone's level, for the island's meter. */
const levelFans = new Set<(v: number) => void>();
export const onTalkLevel = (f: (v: number) => void) => { levelFans.add(f); return () => { levelFans.delete(f); }; };
/** What was handed to the voice and isn't said yet (the first is being said), and the last thing handed. */
const saying: { text: string }[] = [];
let lastSaid = "";
function sayAloud(text: string) {
  const e = { text };
  saying.push(e); lastSaid = text; changed();
  void speak(text).finally(() => { const i = saying.indexOf(e); if (i >= 0) saying.splice(i, 1); changed(); });
}
/** Pieces of a reply (pace.ts) said by a real voice, and drawn as they're said: `at` is where the first of them is
 *  among the reply's pieces. A short piece goes with the next one, as speak.ts joins short sentences. */
function sayPaced(pace: Pace, at: number, segs: Seg[]) {
  const lines: { first: number; last: number; text: string }[] = [];
  let held: { first: number; last: number; text: string } | null = null;
  segs.forEach((s, i) => {
    const k = at + i;
    if (!s.say) { if (held) { lines.push(held); held = null; } return; }
    const l = held ? { first: held.first, last: k, text: `${held.text} ${s.say}` } : { first: k, last: k, text: s.say };
    held = null;
    if (l.text.length < 24 && i < segs.length - 1) held = l; else lines.push(l);
  });
  if (held) lines.push(held);
  if (!lines.length) return;
  const text = lines.map((l) => l.text).join(" "), e = { text }, last = lines[lines.length - 1].last;
  saying.push(e); lastSaid = text; changed();
  // (The log has when each line's sound starts, how long it lasts, and when it's over: what the drawing keeps to.)
  void speakLines(lines.map((l) => ({ text: l.text, begin: (t) => { talkLog("line-on", `${t.dur.toFixed(2)}s ${l.text}`); pace.begin(l.first, l.last, l.text, t); }, end: () => { talkLog("line-off", l.text); pace.end(l.last); } })))
    // (Said, or stopped: what was handed to the voice shows whole either way.)
    .finally(() => { pace.end(last); const i = saying.indexOf(e); if (i >= 0) saying.splice(i, 1); changed(); });
}
/** The chats in conversation mode (App.tsx keeps them loaded when another view takes their place). */
export function useTalking(): ReadonlySet<string> { useVersion(); return onIn; }
export const talkingChats = (): ReadonlySet<string> => onIn;
/** The conversation that holds the microphone, as the island shows it (null: none). */
export const conversationNow = () => shown;
/** The conversation that holds the microphone, the line being said (or the last one said), how one ended, and the
 *  island's buttons. */
export function useConversation() {
  useVersion();
  const now = shown;
  return { now, line: saying[0]?.text || lastSaid, ended, stop: () => acts.stop(), mute: () => acts.mute(), seen: () => { if (ended) { ended = null; changed(); } } };
}

// ---- The mode, in a chat --------------------------------------------------------------------------------------------
/** What a task the conversation started is doing (GET /api/talk/:chat/tasks). */
interface Task { chatId: string; title: string; state: ChatRun["state"]; doing: string }
/** What the microphone part (voice/Voice.tsx) gives. */
interface VoiceLike { state: string; start: (held?: boolean) => void; stop: () => void; cancel: () => void }
/** A turn about a task's news: which task, and its title (the message is shown as coming from it). */
export interface News { taskId: string; title: string }

/** A task's news waits this long once everything is quiet, so it doesn't cut in the moment a reply has ended. */
const SETTLE_MS = 800;
/** After a reply has been spoken, it's still strict (or deaf) this long: the room's echo of the last word. */
const AFTER_MS = 400;

const wordsOf = (s: string) => s.toLowerCase().match(/\p{L}{3,}/gu) || [];
const sameLine = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** An answer that has begun: any text, or a tool or step. */
const begun = (m?: ChatMessage) => !!m && m.role === "assistant" && (m.parts || []).some((p) => (p.type === "text" ? !!p.text.trim() : p.type !== "thinking"));

export function useTalk({ chatId, paceKey, model, models, busy, messages, voice, send, redo, stopReply, onOpenSettings }: {
  chatId: string | null; model: string; models: ModelList; busy: boolean; messages: (ChatMessage & { live?: boolean; error?: string })[]; voice: VoiceLike;
  /** What the view knows its answers by: the answer at `i` is drawn paced under `${paceKey}:${i}` (pace.ts). */
  paceKey: string;
  /** Sends it; a sentence saying why not, when it can't be sent now. */
  send: (text: string, news?: News) => string | void;
  /** Says the message at `at` again, as `text` (what follows it goes): false when that can't be done now. */
  redo: (at: number, text: string) => boolean;
  /** Stops the turn being written (this chat's only). */
  stopReply: () => void;
  onOpenSettings: () => void;
}) {
  const p = useTalkPrefs();
  const [on, setOn] = useState(() => !!chatId && onIn.has(chatId));
  const talker = p.model && models.models.some((m) => m.id === p.model) ? p.model : model;
  const [speaking, setSpeaking] = useState(isSpeaking());
  const spokeAt = useRef(0);
  useEffect(() => onSpeaking((s) => { if (!s) spokeAt.current = Date.now(); setSpeaking(s); }), []);
  // (In the log, for the times from what was heard to the first word spoken and to the end of the turn.)
  useEffect(() => { if (on && active) talkLog(speaking ? "voice-on" : "voice-off", "", lis.current?.at); }, [speaking]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasBusy = useRef(busy);
  useEffect(() => { if (wasBusy.current && !busy && on && active) talkLog("turn-end", "", lis.current?.at); wasBusy.current = busy; }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  /** No voice to speak with: the replies are text, said once in the bar. */
  const [textOnly, setTextOnly] = useState(false);
  /** The microphone closed by the person, the mode still on. */
  const [muted, setMuted] = useState(false);
  /** The answers from this one on are spoken (those before the mode was on aren't). A chat shown again in the mode
   *  starts with the answer being written when it's loaded, if one is. */
  const from = useRef(on ? -1 : 0);
  if (from.current < 0 && messages.length) { const last = messages[messages.length - 1]; from.current = last.role === "assistant" && (last.live || last.writing) ? messages.length - 1 : messages.length; }
  const me = useRef(Symbol("talk")).current;
  const held = useHolder();
  const active = on && held === me;
  // While it's on, this view is one of the chat's; shown last, it takes the microphone from another view of the same chat.
  useEffect(() => {
    if (!on) return;
    if (chatId && !onIn.has(chatId)) { onIn.add(chatId); changed(); }
    views.set(me, chatId);
    if (!holder || (chatId && views.get(holder) === chatId)) hold(me);
    return () => {
      views.delete(me);
      if (holder === me) { const other = [...views].find(([, c]) => c === chatId)?.[0]; hold(other || null, false); }
    };
  }, [on, chatId, me]);

  // ---- What it says, and holding or stopping it ----
  /** The answer being followed: where it is, how many of its pieces were handed to the voice (pace.ts), its sentences
   *  said, all of it as said (to know the reply's own words when they come back through the microphone), whether it
   *  was stopped, and how it's drawn (null: not paced, there's no real voice). */
  const follow = useRef<{ at: number; n: number; lines: Set<string>; all: string; hushed: boolean; pace: Pace | null } | null>(null);
  /** The rest of the answer isn't said, and all of it shows. */
  const silence = () => { const f = follow.current; if (f) { f.hushed = true; f.pace?.reveal(); } };
  /** Said recently (this reply and the one before), for telling an echo from the person. */
  const recentSaid = useRef("");
  /** It holds what it says because someone may be starting to talk. */
  const paused = useRef(false);
  /** Stops what's being said, and the rest of this answer isn't said. */
  const hush = () => {
    silence();
    paused.current = false;
    stopSpeaking();
    talkLog("hush", "", lis.current?.at);
  };
  const recently = (ms: number) => isSpeaking() || Date.now() - spokeAt.current < ms;
  const echo = (text: string) => {
    if (!recently(2000)) return false;
    const w = wordsOf(text);
    if (!w.length) return false;
    const known = new Set(wordsOf(recentSaid.current));
    return w.filter((x) => known.has(x)).length / w.length >= 0.7;
  };

  // ---- Sending what was said ----
  /** The person's last message sent by talking: where it is and what it says (more said before the answer begins goes
   *  into it). */
  const lastSent = useRef<{ at: number; text: string } | null>(null);
  /** It'll be said again with what's being said now. */
  const merge = useRef<{ at: number; text: string } | null>(null);
  /** The person is talking over the reply (or into the turn before it answered): what's said is stopped. */
  const cutIn = () => {
    const n = now.current;
    if (paused.current || isSpeaking()) hush();
    if (!n.busy) return;
    const ls = lastSent.current, last = n.messages[n.messages.length - 1];
    // (Nothing of the answer yet: what they say now belongs to what they said.)
    if (ls && !begun(last) && ls.at === n.messages.length - 2) merge.current = ls;
    talkLog(merge.current ? "merge" : "stop-reply", "", lis.current?.at);
    silence();
    n.stopReply();
  };
  const idle = async (ms: number) => { for (let t = 0; t < ms && now.current.busy; t += 50) await new Promise((r) => setTimeout(r, 50)); };
  /** The answer from `answerAt` on is followed afresh, also when it takes the place of the one that was stopped. */
  const fresh = (answerAt: number) => { if (follow.current) { recentSaid.current = `${recentSaid.current.slice(-2000)} ${follow.current.all}`; follow.current.pace?.reveal(); } follow.current = null; from.current = answerAt; };
  /** What was said, sent: into the message it adds to, or as a new one. */
  const deliver = async (text: string) => {
    const t = text.trim();
    talkLog("deliver", `${t} | busy=${now.current.busy} on=${now.current.on} merge=${!!merge.current}`, lis.current?.at);
    if (!t) return;
    setNote("");
    const m = merge.current;
    merge.current = null;
    if (m) {
      const all = `${m.text} ${t}`;
      for (let i = 0; i < 60; i++) {
        if (now.current.redo(m.at, all)) { fresh(m.at + 1); lastSent.current = { at: m.at, text: all }; talkLog("redo", all, lis.current?.at); return; }
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await idle(3000);
    const n = now.current;
    lastSent.current = n.busy ? null : { at: n.messages.length, text: t };
    talkLog("send", t, lis.current?.at);
    fresh(n.messages.length + 1);
    const why = n.send(t);
    if (why) { talkLog("not-sent", why, lis.current?.at); setNote(`${why} (You said: “${t}”)`); }
  };
  /** Something to say in the bar (a recording that heard nothing, say). */
  const [note, setNote] = useState("");

  const now = useRef({ on, busy, voice, speaking, chatId, send, redo, stopReply, messages, active, deaf: p.deaf });
  now.current = { on, busy, voice, speaking, chatId, send, redo, stopReply, messages, active, deaf: p.deaf };

  const toggle = (want = !on) => {
    if (want === on) { if (want && !active) { stopSpeaking(); hold(me); } return; }
    if (want) {
      follow.current?.pace?.reveal();
      from.current = messages.length; follow.current = null; seen.current = null; setMuted(false); setNote("");
      void voiceReady(true).then((ok) => setTextOnly(!ok));
      stopSpeaking(); hold(me);
    } else {
      if (chatId) { onIn.delete(chatId); changed(); }
      if (holder === me) { stopSpeaking(); hold(null, false); }
      if (voice.state === "recording" || voice.state === "asking") voice.cancel();
      setNews([]);
    }
    setOn(want);
  };

  // ---- Listening all the time ----
  const [hear, setHear] = useState<{ s: Hearing; note?: string; fix?: "settings" | "retry" } | null>(null);
  /** Something is being heard ("maybe" until it's sure it's talk), and what of it so far. */
  const [phase, setPhase] = useState<"" | "maybe" | "sure">("");
  const [heardText, setHeardText] = useState("");
  const [wrapping, setWrapping] = useState(false);
  const [retry, setRetry] = useState(0);
  const lis = useRef<Listener | null>(null);
  const barEl = useRef<HTMLDivElement>(null), micEl = useRef<HTMLButtonElement>(null);
  const level = (v: number) => { const s = v.toFixed(3); barEl.current?.style.setProperty("--level", s); micEl.current?.style.setProperty("--level", s); if (shownBy === me) for (const f of levelFans) f(v); };
  const listening = active && p.always && !muted;
  useEffect(() => {
    if (!listening) { setHear(null); setPhase(""); setHeardText(""); setWrapping(false); level(0); return; }
    const l: Listener = new Listener({
      state: (s, n, fix) => { talkLog("state", `${s}${n ? `: ${n}` : ""}`, l.at); if (lis.current === l) setHear({ s, note: n, fix }); },
      level: (v) => { if (lis.current === l) level(v); },
      start: () => {
        if (lis.current !== l) return;
        setPhase("maybe");
        if (isSpeaking()) { paused.current = true; pauseSpeaking(); talkLog("pause", "", l.at); }
      },
      sure: () => { if (lis.current !== l) return; setPhase("sure"); cutIn(); },
      text: (t) => { if (lis.current === l) setHeardText(t); },
      nothing: () => {
        talkLog("nothing", "", l.at);
        if (lis.current !== l) return;
        setPhase(""); setHeardText("");
        if (paused.current) { paused.current = false; resumeSpeaking(); talkLog("resume", "", l.at); }
        // (The turn was stopped for more that then didn't come: what they had said is asked again.)
        const m = merge.current;
        if (m) { merge.current = null; void (async () => { for (let i = 0; i < 60; i++) { if (now.current.redo(m.at, m.text)) { fresh(m.at + 1); return; } await new Promise((r) => setTimeout(r, 50)); } })(); }
      },
      wrapping: (w) => { if (lis.current !== l) return; setWrapping(w); if (w) { setPhase(""); setHeardText(""); } },
      said: (t) => {
        talkLog("said", `${t}${lis.current !== l ? " (not the listener in use: dropped)" : ""}`, l.at);
        if (lis.current !== l) return;
        setPhase(""); setHeardText("");
        if (paused.current) cutIn();
        void deliver(t);
      },
    }, {
      strict: () => recently(AFTER_MS),
      deaf: () => now.current.deaf && recently(AFTER_MS),
      echo,
    });
    lis.current = l;
    void l.open();
    return () => { l.close(); if (lis.current === l) lis.current = null; if (paused.current) { paused.current = false; resumeSpeaking(); } };
  }, [listening, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Push to talk ----
  // Talking cuts off what's being said and what's being written (the key, or the microphone's button).
  const pushing = on && (voice.state === "asking" || voice.state === "recording");
  useEffect(() => { if (pushing && active) { setNote(""); cutIn(); } }, [pushing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Space anywhere on the page, while it listens all the time: stops the reply (and unmutes a muted microphone).
  const stopAll = () => { hush(); if (now.current.busy) { silence(); now.current.stopReply(); } };
  const keys = (e: ReactKeyboardEvent | KeyboardEvent): boolean => {
    if (!on || !active || !p.always || e.code !== "Space" || !e.ctrlKey || e.altKey || e.metaKey) return false;
    e.preventDefault();
    if (e.repeat) return true;
    if (muted) setMuted(false); else stopAll();
    return true;
  };
  useEffect(() => {
    if (!on || !active || !p.always) return;
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && e.ctrlKey && !e.defaultPrevented) keys(e); };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }); // (every render: `keys` sees the state of now)

  // ---- The replies, spoken as they're written, and drawn as they're said ----
  useEffect(() => {
    if (!on || !active) return;
    const at = messages.length - 1, last = messages[at];
    if (from.current < 0 || at < from.current || last?.role !== "assistant") return;
    let f = follow.current;
    if (!f || f.at !== at) { if (f) { recentSaid.current = f.all; f.pace?.reveal(); } f = follow.current = { at, n: 0, lines: new Set(), all: "", hushed: false, pace: voiceIsReal() ? new Pace() : null }; }
    if (f.hushed) return;
    f.pace?.attach(`${paceKey}:${at}`);
    const done = !last.live && !last.writing;
    // Its pieces as they'd be said (pace.ts): a text part followed by a tool is whole; the last one only up to its last
    // whole sentence. A tool the model called without a word first has a line of its own ("Opening Finance.",
    // server/chat.ts), so the person never waits in silence while it works.
    const segs = segsOf(last.parts || [], done, speakable);
    if (segs.length > f.n) {
      const at0 = f.n, fresh = segs.slice(at0);
      f.n = segs.length;
      // (A sentence it wrote before a tool and again after it is said once: the second time it shows, unsaid.)
      for (const s of fresh) {
        const unsaid = s.say.split(/(?<=[.!?…])\s+|\n+/).map((x) => x.trim()).filter((x) => x && !f.lines.has(sameLine(x)));
        for (const x of unsaid) f.lines.add(sameLine(x));
        s.say = unsaid.join(" ");
      }
      f.pace?.add(at0, fresh);
      const say = fresh.map((s) => s.say).filter(Boolean).join(" ");
      if (say) {
        f.all += ` ${say}`; recentSaid.current = `${recentSaid.current.slice(-2000)} ${say}`; talkLog("speak", say, lis.current?.at);
        if (f.pace) sayPaced(f.pace, at0, fresh); else sayAloud(say);
      }
    }
    if (done && !f.all && last.error && !f.lines.has("error")) { f.lines.add("error"); f.pace?.reveal(); sayAloud("That didn't work. The reason is in the chat."); }
  }, [on, active, messages]); // eslint-disable-line react-hooks/exhaustive-deps
  // (Another conversation took the microphone, or the mode was left: the rest of this one's answer isn't said, and shows.)
  useEffect(() => { if (on && !active && held && follow.current) silence(); }, [on, active, held]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!on || !active) follow.current?.pace?.reveal(); }, [on, active]);
  useEffect(() => () => follow.current?.pace?.reveal(), []);

  // ---- What the tasks do ----
  const { runs, openChat } = useContext(Projects);
  const ours = chatId ? Object.values(runs).filter((r) => r?.startedBy === chatId) : [];
  const mineKey = ours.map((r) => `${r.chatId}:${r.state}:${r.doing || ""}`).sort().join("|");
  const [tasks, setTasks] = useState<Task[]>([]);
  /** Tasks that changed while the mode was on (finished ones stay listed). */
  const touched = useRef(new Set<string>());
  useEffect(() => {
    if (!on || !chatId) return;
    const t = window.setTimeout(() => api<Task[]>(`/api/talk/${chatId}/tasks`).then((l) => { if (Array.isArray(l)) setTasks(l); }).catch(() => {}), 250);
    return () => window.clearTimeout(t);
  }, [on, chatId, mineKey]);
  // A change worth telling: finished, failed, or waiting for the person (each new thing it waits for). What they
  // were doing when the mode came on isn't news.
  const seen = useRef<Map<string, string> | null>(null);
  const [news, setNews] = useState<string[]>([]);
  useEffect(() => {
    if (!on) return;
    const first = !seen.current, was = seen.current || new Map<string, string>(), add: string[] = [];
    for (const r of ours) {
      const key = r.state === "waiting" ? `waiting\n${r.doing || ""}` : r.state, before = was.get(r.chatId);
      was.set(r.chatId, key);
      if (first || key === before) continue;
      touched.current.add(r.chatId);
      if (r.state === "waiting" || r.state === "error" || (r.state === "idle" && before !== undefined && before !== "idle")) add.push(r.chatId);
    }
    seen.current = was;
    if (add.length) setNews((n) => [...n.filter((x) => !add.includes(x)), ...add]);
  }, [on, mineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Told at a quiet moment: nothing being said, heard, written or spoken, for a little while.
  const quiet = on && active && !busy && voice.state === "idle" && !speaking && !phase && !wrapping;
  useEffect(() => {
    if (!quiet || !news.length || !chatId) return;
    const t = window.setTimeout(async () => {
      const n = now.current;
      if (!n.on || n.busy || n.voice.state !== "idle" || isSpeaking() || n.chatId !== chatId) return;
      const task = news[0];
      setNews((l) => l.filter((x) => x !== task));
      const said = await api<{ text: string; title: string }>(`/api/talk/${chatId}/news/${task}`).catch(() => null);
      if (said?.text && now.current.on && !now.current.busy) { lastSent.current = null; now.current.send(said.text, { taskId: task, title: said.title }); }
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [quiet, news, chatId]);

  // ---- What a turn is sent with ----
  /** The part of a message's body that makes it a turn of the conversation. */
  const turn = (n?: News) => ({ model: talker, tools: true, research: false, talk: { work: model, ...(n ? { news: n.taskId } : {}) } });
  /** What was said by push to talk (voice/Voice.tsx), or `talk:heard` for a test: sent as the person's message. */
  const heard = (text: string) => { talkLog("heard", `${text}${noWords(text) ? " (no words: dropped)" : ""}`); if (!noWords(text)) void deliver(text); };
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => { const t = (e as CustomEvent<{ chatId?: string; text: string }>).detail; if (t?.text && (!t.chatId || t.chatId === now.current.chatId)) heard(t.text); };
    window.addEventListener("talk:heard", h);
    return () => window.removeEventListener("talk:heard", h);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- What shows ----
  const button = (
    <button type="button" className={`cp-tool cp-mode cp-talk${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle()}
      title={on ? "Conversation mode is on: talk, and it answers aloud; the work goes to tasks in the background. Click to leave it (the microphone closes)."
        : p.always ? "Conversation mode: talk with this chat as with a person. The microphone stays on, it answers aloud, you can talk over it, and it has the work done in the background."
        : "Conversation mode: talk with this chat (click the microphone or hold Ctrl+Space), hear its replies, and let it have the work done in the background while you go on talking."}>
      <AudioLines /><span className="cp-label">Talk</span>
    </button>
  );
  const meter = <span className="cp-voice-meter" aria-hidden="true"><i /><i /><i /><i /></span>;
  /** The message box's microphone while it listens all the time: shows it's open and how loud, and mutes it. */
  const mic = on && active && p.always ? (
    <button type="button" ref={micEl} className={`cp-tool cp-voice${listening && hear?.s !== "error" ? " rec" : ""}`} aria-pressed={!muted} onClick={() => setMuted((m) => !m)}
      title={muted ? "The microphone is off. Click to listen again." : "The microphone is on while conversation mode is: just talk. Click to mute it (it closes; nothing is heard until you unmute)."}>
      {muted ? <MicOff /> : <Mic />}{listening && hear?.s === "listening" && meter}
    </button>
  ) : null;
  const ptt = voice.state === "recording" || voice.state === "asking";
  const err = hear?.s === "error";
  type Shown = [typeof Mic, string, boolean, Conversation["kind"]];
  const [Icon, words, metered, kind]: Shown = !active ? [AudioLines, "Paused: you're talking with another chat", false, "paused"]
    : p.always ? (
      err ? [TriangleAlert, hear!.note || "The microphone can't be used.", false, "warn"]
      : muted ? [MicOff, "Muted: the microphone is off", false, "muted"]
      : !hear || hear.s === "opening" ? [LoaderCircle, "Opening the microphone…", false, "opening"]
      : wrapping && !phase ? [LoaderCircle, "Getting your words…", false, "getting"]
      : phase ? [Mic, heardText ? `Hearing you: ${heardText}` : "Hearing you…", true, "hearing"]
      : speaking ? [Volume2, p.deaf ? "Speaking… Stop or Ctrl+Space cuts it off" : "Speaking… talk to cut it off", false, "speaking"]
      : busy ? [LoaderCircle, "Thinking…", false, "thinking"]
      : note ? [TriangleAlert, note, false, "warn"]
      : [Mic, "Listening", true, "listening"])
    : ptt ? [Mic, voice.state === "asking" ? "Opening the microphone…" : "Listening… let go or click the microphone when you're done", true, "hearing"]
    : voice.state === "wrapping" ? [LoaderCircle, "Getting your words…", false, "getting"]
    : busy ? [LoaderCircle, "Thinking…", false, "thinking"]
    : speaking ? [Volume2, "Speaking… talk to cut it off", false, "speaking"]
    : note ? [TriangleAlert, note, false, "warn"]
    : [AudioLines, "Talk: click the microphone or hold Ctrl+Space", false, "push"];
  const nameOf = (id: string) => models.models.find((m) => m.id === id)?.name || id.slice(id.indexOf("::") + 2) || "no model";
  const shownTasks = tasks.filter((t) => t.state !== "idle" || touched.current.has(t.chatId)).slice(-4);
  const device = lis.current?.device;
  // The model that talks, said in the bar and picked there: it's easy to take the chat's own model (in the message box,
  // which does the tasks) for the one that's talked with.
  const [pick, setPick] = useState(false);
  const withEl = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pick) return;
    const out = (e: Event) => { if (!withEl.current?.contains(e.target as Node)) setPick(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(false); };
    document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); };
  }, [pick]);
  const bar = on && (
    <div className="talk-bar" ref={barEl} role="status" aria-live="polite">
      <span className={`talk-now${metered || phase ? " rec" : ""}${err || (Icon === TriangleAlert) ? " warn" : ""}`}
        title={`You talk with ${nameOf(talker)}; the tasks are done by ${nameOf(model)} (the chat's model). Settings → Conversation mode picks the one you talk with${p.always ? ", and whether it listens all the time" : ""}.${device ? `\nMicrophone: ${device}` : ""}`}>
        <Icon className={Icon === LoaderCircle ? "spin" : undefined} />{metered && meter} <span className="talk-words">{words}</span>
      </span>
      {active && (
        <span className="talk-with" ref={withEl}>
          <button type="button" className="link-btn" aria-haspopup="menu" aria-expanded={pick} onClick={() => setPick(!pick)}
            title={`You talk with ${nameOf(talker)}. The tasks it hands out are done by ${nameOf(model)}, the chat's model in the message box. Click to pick the one you talk with.`}>with {nameOf(talker)}</button>
          {pick && (
            <div className="menu up" role="menu">
              <div className="menu-head"><span>The model you talk with</span></div>
              <button type="button" role="menuitem" className={`menu-item${!p.model ? " on" : ""}`} onClick={() => { setTalkPrefs({ model: "" }); setPick(false); }}><span className="grow">The chat's own ({nameOf(model)})</span></button>
              {models.models.map((m) => <button key={m.id} type="button" role="menuitem" className={`menu-item${p.model === m.id ? " on" : ""}`} onClick={() => { setTalkPrefs({ model: m.id }); setPick(false); }}><span className="grow">{m.name}</span></button>)}
            </div>
          )}
        </span>
      )}
      {!active && <button type="button" className="link-btn" title="Talk with this chat again: it takes the microphone and the voice back from the other one" onClick={() => { stopSpeaking(); hold(me); }}>Talk here</button>}
      {active && ((err && hear?.fix === "settings") || (!err && Icon === TriangleAlert && /Settings/.test(note))) && <button type="button" className="link-btn" onClick={onOpenSettings}>Open Settings</button>}
      {active && err && hear?.fix === "retry" && <button type="button" className="link-btn" onClick={() => setRetry((n) => n + 1)}>Try again</button>}
      {shownTasks.length > 0 && <span className="talk-tasks">{shownTasks.map((t) => {
        const T = t.state === "working" ? LoaderCircle : t.state === "waiting" ? (/your answer/i.test(t.doing) ? CircleHelp : ShieldQuestion) : t.state === "error" ? TriangleAlert : Check;
        const state = t.state === "working" ? `working${t.doing ? `: ${t.doing}` : ""}` : t.state === "waiting" ? t.doing || "waits for you" : t.state === "error" ? `failed: ${t.doing}` : "done";
        return <button key={t.chatId} type="button" className={`talk-task ${t.state}`} title={`${t.title}: ${state}. Click to show it${t.state === "waiting" ? " and answer there" : ""}.`} onClick={() => openChat(t.chatId)}><T className={t.state === "working" ? "spin" : undefined} /> <span>{t.title}</span></button>;
      })}</span>}
      {textOnly && <button type="button" className="link-btn talk-mute" title="There's no voice on this computer to speak the replies, so they're shown as text only. Settings → Voice downloads one (it runs on this computer)." onClick={() => { setTextOnly(false); onOpenSettings(); }}>Replies are text only: install a voice under Settings → Voice</button>}
      <span className="fill" />
      {active && (speaking || busy) && <button type="button" className="icon-btn" title={`Stop the reply${p.always ? " (Ctrl+Space)" : ""}: it stops talking and writing. Its tasks keep working.`} onClick={stopAll}><Square /></button>}
      {active && p.always && !err && <button type="button" className={`icon-btn${muted ? " on" : ""}`} aria-pressed={muted} title={muted ? "Unmute: the microphone opens again" : "Mute: the microphone closes (the browser's recording sign goes off) and nothing is heard until you unmute. Conversation mode stays on."} onClick={() => setMuted((m) => !m)}>{muted ? <MicOff /> : <Mic />}</button>}
      <button type="button" className="btn small" title="Leave conversation mode: the microphone closes, the chat goes on as before, and the tasks keep working" onClick={() => toggle(false)}><X /> Leave</button>
    </div>
  );
  // ---- What the island shows, while this one holds the microphone ----
  const pub: Conversation | null = on && active ? { chatId, talker: nameOf(talker), kind, words, heard: heardText, tasks: shownTasks, muted, always: p.always, replying: speaking || busy } : null;
  const pubKey = JSON.stringify(pub);
  const actsNow = useRef({ stopAll, setMuted });
  actsNow.current = { stopAll, setMuted };
  useEffect(() => {
    if (pub) { shown = pub; shownBy = me; ended = null; acts.stop = () => actsNow.current.stopAll(); acts.mute = () => actsNow.current.setMuted((m) => !m); changed(); }
    else if (shownBy === me) { shown = null; shownBy = null; changed(); }
  }, [pubKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its chat's view goes (a new chat or another chat took its place and it couldn't be kept, its tab was closed, it was
  // deleted): unless the chat is shown again in a moment (moved into a project's tile), the conversation ends, said in
  // the island.
  const was = useRef({ on, chatId, talker: nameOf(talker) });
  was.current = { on, chatId, talker: nameOf(talker) };
  useEffect(() => () => {
    if (shownBy === me) { shown = null; shownBy = null; changed(); }
    const w = was.current;
    if (!w.on) return;
    window.setTimeout(() => {
      if (w.chatId && [...views.values()].includes(w.chatId)) return;
      if (w.chatId) onIn.delete(w.chatId);
      if (!holder) stopSpeaking();
      ended = { text: `Its chat was closed, so ${w.talker} stopped listening.`, at: Date.now() };
      changed();
    }, 2000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { on, leads: on && active, toggle, button, bar, turn, heard, level, whole: on, mic, keys, note: (n: string) => setNote(n) };
}
