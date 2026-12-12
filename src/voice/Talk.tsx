// Conversation mode: talking with a chat while it has the work done in the background. A switch in the message box
// (`AudioLines`, beside the microphone) or "Talk with this chat" in the palette turns it on for the chat. Then:
//   - The person talks with the microphone as for dictation (click it, or hold Ctrl+Space); when they stop, what they
//     said is sent as their message. "Keep listening after it speaks" (Settings → Conversation mode) listens again by
//     itself once a reply has been spoken, until they pause; it never listens while something is being spoken.
//   - The reply is the chat's answer as always (shown as text), and is spoken (talkSpeech.ts). Talking again cuts it off.
//   - The chat's turns are answered by the conversation model (Settings; the chat's own by default), told to speak
//     briefly and to hand the work to background tasks run by the chat's model (server/talk.ts).
//   - When a task finishes, fails, asks something or wants an OK, the conversation is told at a quiet moment (not
//     while the person talks, nor while a reply is written or spoken), and says so.
// A quiet bar over the message box says what it's doing (listening, thinking, speaking), lists the tasks, and leaves.
// What isn't here yet: talking hands-free with interruption by voice (docs/ui.md says what that would need).
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AudioLines, Check, CircleHelp, LoaderCircle, Mic, ShieldQuestion, TriangleAlert, Volume2, X } from "lucide-react";
import type { ChatMessage, ModelList } from "../../shared/types";
import type { ChatRun } from "../../shared/projects";
import { api } from "../api";
import { Projects } from "../projects/runs";
import { ModelPick } from "../code/settings/AiSettings";
import { isSpeaking, onSpeaking, speak, speakable, stopSpeaking, voiceReady } from "./talkSpeech";
import "../code/css/inlineai.css";

// ---- What the person chose (Settings → Conversation mode), kept in the browser -------------------------------------
export interface TalkPrefs {
  /** The model that talks; "" for the chat's own. */
  model: string;
  /** After a reply has been spoken, listen again by itself (until a pause). */
  keep: boolean;
}
const KEY = "portal-talk";
const clean = (v: Partial<TalkPrefs> | null): TalkPrefs => ({ model: typeof v?.model === "string" ? v.model : "", keep: v?.keep === true });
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
    <p className="lead">Talk with a chat while it has the work done in the background. Switch it on in the message box (Talk, beside the microphone). What you say is sent when you stop; the reply is spoken and shown as text. The chat's own model does the tasks; another model can do the talking, so a local model can work while you talk.</p>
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
      <label className="check" title="After a reply has been spoken, it listens again by itself until you pause, so you can go back and forth without the key. It never listens while it speaks, so it doesn't hear itself."><input type="checkbox" checked={p.keep} onChange={(e) => { setTalkPrefs({ keep: e.target.checked }); onNote("Saved"); }} /> Keep listening after it speaks</label>
      <span className="muted small">Off: you click the microphone or hold Ctrl+Space each time you talk. Talking while it speaks cuts it off.</span>
    </div>
  </>;
}

// ---- The mode, in a chat --------------------------------------------------------------------------------------------
/** What a task the conversation started is doing (GET /api/talk/:chat/tasks). */
interface Task { chatId: string; title: string; state: ChatRun["state"]; doing: string }
/** What the microphone part (voice/Voice.tsx) gives. */
interface VoiceLike { state: string; start: (held?: boolean) => void; stop: () => void; cancel: () => void }
/** A turn about a task's news: which task, and its title (the message is shown as coming from it). */
export interface News { taskId: string; title: string }

/** How loud counts as talking (the microphone's level, 0..1), how long a pause ends what's said, and how long it
 *  listens for a first word before it gives up. */
/** The chats it's on in, for this page: a chat shown again (in a project's tile, after the Overview made it) is still in
 *  it. */
const onIn = new Set<string>();
/** Which view of a chat speaks and passes on its tasks' news, when it's shown twice: the one shown last. */
const speaker = new Map<string, symbol>();

const LOUD = 0.12, PAUSE_MS = 1300, FIRST_WORD_MS = 9000;
/** A task's news waits this long once everything is quiet, so it doesn't cut in the moment a reply has ended. */
const SETTLE_MS = 800;

export function useTalk({ chatId, model, models, busy, messages, voice, send, onOpenSettings }: {
  chatId: string | null; model: string; models: ModelList; busy: boolean; messages: (ChatMessage & { live?: boolean; error?: string })[]; voice: VoiceLike;
  send: (text: string, news?: News) => void; onOpenSettings: () => void;
}) {
  const p = useTalkPrefs();
  const [on, setOn] = useState(() => !!chatId && onIn.has(chatId));
  const talker = p.model && models.models.some((m) => m.id === p.model) ? p.model : model;
  const [speaking, setSpeaking] = useState(isSpeaking());
  useEffect(() => onSpeaking(setSpeaking), []);
  /** No voice to speak with: the replies are text, said once in the bar. */
  const [mute, setMute] = useState(false);
  /** The answers from this one on are spoken (those before the mode was on aren't). A chat shown again in the mode
   *  starts with the answer being written when it's loaded, if one is. */
  const from = useRef(on ? -1 : 0), spoken = useRef(new Set<number>());
  if (from.current < 0 && messages.length) { const last = messages[messages.length - 1]; from.current = last.role === "assistant" && (last.live || last.writing) ? messages.length - 1 : messages.length; }
  const me = useRef(Symbol("talk")).current;
  useEffect(() => {
    if (!on || !chatId) return;
    onIn.add(chatId); speaker.set(chatId, me);
    return () => { if (speaker.get(chatId) === me) speaker.delete(chatId); };
  }, [on, chatId, me]);
  /** This view is the one that speaks (a new chat has no other). */
  const mine = () => !chatId || !speaker.has(chatId) || speaker.get(chatId) === me;
  const now = useRef({ on, busy, voice, speaking, keep: p.keep, chatId, send });
  now.current = { on, busy, voice, speaking, keep: p.keep, chatId, send };

  const toggle = (want = !on) => {
    if (want === on) return;
    if (want) {
      from.current = messages.length; spoken.current.clear(); seen.current = null;
      void voiceReady(true).then((ok) => setMute(!ok));
    } else { if (chatId) onIn.delete(chatId); stopSpeaking(); if (auto.current) { auto.current = null; voice.cancel(); } setNews([]); }
    setOn(want);
  };

  // ---- Listening by itself (Keep listening), until a pause ----
  const auto = useRef<{ at: number; loud: number } | null>(null);
  const listen = () => {
    const n = now.current;
    if (!n.on || !n.keep || n.busy || isSpeaking() || n.voice.state !== "idle") return;
    auto.current = { at: Date.now(), loud: 0 };
    n.voice.start(false);
  };
  const level = (v: number) => { const a = auto.current; if (a && v > LOUD) a.loud = Date.now(); };
  useEffect(() => {
    if (!on || voice.state !== "recording" || !auto.current) return;
    const t = window.setInterval(() => {
      const a = auto.current;
      if (!a) return;
      if (a.loud && Date.now() - a.loud > PAUSE_MS) { auto.current = null; now.current.voice.stop(); }
      else if (!a.loud && Date.now() - a.at > FIRST_WORD_MS) { auto.current = null; now.current.voice.cancel(); }
    }, 150);
    return () => window.clearInterval(t);
  }, [on, voice.state]);
  // Talking cuts off what's being said (the key, or the microphone's button).
  useEffect(() => { if (on && (voice.state === "asking" || voice.state === "recording") && isSpeaking()) stopSpeaking(); }, [on, voice.state]);
  useEffect(() => { if (voice.state === "idle") auto.current = null; }, [voice.state]);

  // ---- The replies, spoken ----
  useEffect(() => {
    if (!on) return;
    const at = messages.length - 1, last = messages[at];
    if (!mine() || from.current < 0 || at < from.current || last?.role !== "assistant" || last.live || spoken.current.has(at)) return;
    spoken.current.add(at);
    // (What it said last: a sentence it wrote before a tool and again after says the same thing twice.)
    const text = ((last.parts || []).flatMap((x) => (x.type === "text" && x.text.trim() ? [x.text] : [])).at(-1) || "").trim();
    const say = text ? speakable(text) : last.error ? "That didn't work. The reason is in the chat." : "";
    const then = () => window.setTimeout(listen, 250);
    if (say) speak(say, { interrupt: true }).then(then, then); else then();
  }, [on, messages]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const quiet = on && mine() && !busy && voice.state === "idle" && !speaking;
  useEffect(() => {
    if (!quiet || !news.length || !chatId) return;
    const t = window.setTimeout(async () => {
      const n = now.current;
      if (!n.on || n.busy || n.voice.state !== "idle" || isSpeaking() || n.chatId !== chatId) return;
      const task = news[0];
      setNews((l) => l.filter((x) => x !== task));
      const said = await api<{ text: string; title: string }>(`/api/talk/${chatId}/news/${task}`).catch(() => null);
      if (said?.text && now.current.on && !now.current.busy) now.current.send(said.text, { taskId: task, title: said.title });
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [quiet, news, chatId]);

  // ---- What a turn is sent with ----
  /** The part of a message's body that makes it a turn of the conversation. */
  const turn = (n?: News) => ({ model: talker, tools: true, research: false, talk: { work: model, ...(n ? { news: n.taskId } : {}) } });
  /** What was said (voice/Voice.tsx, or `talk:heard` for a test): sent as the person's message. */
  const heard = (text: string) => { const t = text.trim(); if (t) now.current.send(t); };
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => { const t = (e as CustomEvent<{ chatId?: string; text: string }>).detail; if (t?.text && (!t.chatId || t.chatId === now.current.chatId)) heard(t.text); };
    window.addEventListener("talk:heard", h);
    return () => window.removeEventListener("talk:heard", h);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- What shows ----
  const dictate = "Ctrl+Space";
  const button = (
    <button type="button" className={`cp-tool cp-mode cp-talk${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle()}
      title={on ? "Conversation mode is on: what you say is sent when you stop, and the reply is spoken; the work goes to tasks in the background. Click to leave it."
        : `Conversation mode: talk with this chat (click the microphone or hold ${dictate}), hear its replies, and let it have the work done in the background while you go on talking.`}>
      <AudioLines /><span className="cp-label">Talk</span>
    </button>
  );
  const listening = voice.state === "recording" || voice.state === "asking";
  const [Icon, words] = listening ? [Mic, voice.state === "asking" ? "Opening the microphone…" : auto.current ? "Listening… it sends when you pause" : `Listening… let go or click the microphone when you're done`]
    : voice.state === "wrapping" ? [LoaderCircle, "Getting your words…"]
    : busy ? [LoaderCircle, "Thinking…"]
    : speaking ? [Volume2, "Speaking… talk to cut it off"]
    : [AudioLines, `Talk: click the microphone or hold ${dictate}`];
  const nameOf = (id: string) => models.models.find((m) => m.id === id)?.name || id.slice(id.indexOf("::") + 2) || "no model";
  const shownTasks = tasks.filter((t) => t.state !== "idle" || touched.current.has(t.chatId)).slice(-4);
  const bar = on && (
    <div className="talk-bar" role="status" aria-live="polite">
      <span className={`talk-now${listening ? " rec" : ""}`} title={`You talk with ${nameOf(talker)}; the tasks are done by ${nameOf(model)} (the chat's model). Settings → Conversation mode picks the one you talk with.`}><Icon className={Icon === LoaderCircle ? "spin" : undefined} /> {words}</span>
      {shownTasks.length > 0 && <span className="talk-tasks">{shownTasks.map((t) => {
        const T = t.state === "working" ? LoaderCircle : t.state === "waiting" ? (/your answer/i.test(t.doing) ? CircleHelp : ShieldQuestion) : t.state === "error" ? TriangleAlert : Check;
        const state = t.state === "working" ? `working${t.doing ? `: ${t.doing}` : ""}` : t.state === "waiting" ? t.doing || "waits for you" : t.state === "error" ? `failed: ${t.doing}` : "done";
        return <button key={t.chatId} type="button" className={`talk-task ${t.state}`} title={`${t.title}: ${state}. Click to show it${t.state === "waiting" ? " and answer there" : ""}.`} onClick={() => openChat(t.chatId)}><T className={t.state === "working" ? "spin" : undefined} /> <span>{t.title}</span></button>;
      })}</span>}
      {mute && <button type="button" className="link-btn talk-mute" title="There's no voice on this computer to speak the replies, so they're shown as text only. Open Settings to install one." onClick={() => { setMute(false); onOpenSettings(); }}>Replies are text only: install a voice in Settings</button>}
      <span className="fill" />
      <button type="button" className="btn small" title="Leave conversation mode: the chat goes on as before, and the tasks keep working" onClick={() => toggle(false)}><X /> Leave</button>
    </div>
  );
  return { on, toggle, button, bar, turn, heard, level, whole: on };
}
