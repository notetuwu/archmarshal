// The island for chats: a pill at the top of the window that says when a chat other than the one in view has finished,
// waits for an OK or an answer, or failed; and, when chosen in Settings, a notification on the desktop while the window
// isn't in front. Drawn from what the page already hears of every chat (projects/runs.ts, Keep going's loops counted
// in, loop/loop.ts); a click shows the chat.
//
// The conversation (conversation mode, voice/Talk.tsx) has the island while its chat is out of sight: who the person
// talks with and what it's doing (listening with its level, hearing them with their words, thinking, speaking with the
// sentence being said), the last thing it said, its tasks, Stop and Mute; a click goes back to its chat. Meanwhile the
// other chats' notices aren't a second pill beside it: they're counted on it ("+2", the same menu of them all), and the
// conversation's own tasks aren't notices at all (it says their news, and lists them).
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Check, ChevronDown, CircleHelp, LoaderCircle, Map as MapIcon, Mic, MicOff, ShieldQuestion, Square, TriangleAlert, Volume2, X } from "lucide-react";
import { conversationNow as shownNow, onTalkLevel, talkingChats, useConversation, type Conversation } from "./voice/Talk";
import { useSaidLine } from "./voice/pace";
import type { ChatRun } from "../shared/projects";
import type { ChatSummary } from "../shared/types";
import { desktopAlerts, setChatAlerts, useChatAlerts, type ChatAlerts } from "./chatAlerts";
import { loopRun, useLoops } from "./loop/loop";
import { Projects } from "./projects/runs";

/** done: finished its answer; ok, question, plan: waits for the person; failed: ended with an error. */
type Kind = "done" | "ok" | "question" | "plan" | "failed";
interface Notice { chatId: string; kind: Kind; at: number; /** The command or file it wants to touch, or why it failed. */ detail: string }

/** How long "finished" stays (the pointer on the island holds it). */
const FINISHED_MS = 7000;
const ICON = { done: Check, ok: ShieldQuestion, question: CircleHelp, plan: MapIcon, failed: TriangleAlert };
const TONE = { done: "done", failed: "error", ok: "ask", question: "ask", plan: "ask" };

/** A waiting chat's notice, from what the server says it waits for (server/runs.ts). */
function waiting(chatId: string, doing: string): Notice {
  const at = Date.now();
  if (/your answer/i.test(doing)) return { chatId, kind: "question", at, detail: "" };
  if (/look at its plan/i.test(doing)) return { chatId, kind: "plan", at, detail: "" };
  return { chatId, kind: "ok", at, detail: doing.replace(/^(waiting for your ok|keep going waits for your ok)\s*:?\s*/i, "").trim() };
}

/** What happened, in a few words ("wants to run a command"), and the rest ("npm test"). */
function wordsOf(n: Notice): { words: string; more: string } {
  switch (n.kind) {
    case "done": return { words: "finished", more: "" };
    case "failed": return { words: "failed", more: n.detail };
    case "question": return { words: "asks you something", more: "" };
    case "plan": return { words: "has a plan for you to look at", more: "" };
    case "ok": {
      const run = /^Run\s+/.exec(n.detail), file = /^(Edit|Write)\s+/.exec(n.detail);
      if (run) return { words: "wants to run a command", more: n.detail.slice(run[0].length) };
      if (file) return { words: "wants to change a file", more: n.detail.slice(file[0].length) };
      return { words: "wants your OK", more: n.detail };
    }
  }
}
const sentence = (n: Notice) => { const { words, more } = wordsOf(n); return `${words[0].toUpperCase()}${words.slice(1)}${more ? `: ${more}` : ""}`; };

/** Whether the chat's conversation is on screen (its page, a tile in front, the panel beside Mail). */
const onScreen = (chatId: string) => [...document.querySelectorAll(`[data-chat="${CSS.escape(chatId)}"]`)].some((el) => el.getClientRects().length > 0);
/** The conversation's chat is on screen: its chat, or a new chat in front that has no id yet (the conversation's, as
 *  only the chat in front can have been put into conversation mode before its first message). */
const talkOnScreen = (chatId: string | null) => (chatId ? onScreen(chatId) : [...document.querySelectorAll(".chat:not(.side):not([data-chat])")].some((el) => el.getClientRects().length > 0));
/** Another window or tab is in front of this one. */
const away = () => document.hidden || !document.hasFocus();

export function ChatIsland({ chats }: { chats: ChatSummary[] }) {
  const { runs, byChat, projects, openChat } = useContext(Projects);
  const loops = useLoops(), mode = useChatAlerts();
  const [notices, setNotices] = useState<Record<string, Notice>>({});
  const names = (chatId: string) => {
    const c = byChat.get(chatId), p = c && projects.find((x) => x.id === c.project);
    return { title: c?.title || chats.find((x) => x.id === chatId)?.title || "A chat", project: p?.name || "" };
  };
  const now = useRef({ names, openChat, loops });
  now.current = { names, openChat, loops };

  // What each chat is doing, a loop between two turns counted as working (so its turns don't each say "finished").
  const merged = useMemo(() => {
    const out: Record<string, ChatRun> = {};
    for (const id of new Set([...Object.keys(runs), ...Object.keys(loops)])) { const r = loopRun(id, runs[id], loops[id]); if (r) out[id] = r; }
    return out;
  }, [runs, loops]);

  // A chat's state changed: what it said before is over (answered, allowed, started again), and what it is now may be
  // news. A chat first seen waiting is news too (the page was opened, or loaded again, while it waited).
  const was = useRef(new Map<string, string>());
  useEffect(() => {
    const add: Notice[] = [], over = new Set<string>();
    for (const [id, r] of Object.entries(merged)) {
      const state = r.state === "waiting" ? `waiting\n${r.doing || ""}` : r.state, before = was.current.get(id);
      was.current.set(id, state);
      if (state === before) continue;
      over.add(id);
      const prev = before?.split("\n")[0], loop = now.current.loops[id];
      const n: Notice | null = r.state === "waiting" ? waiting(id, r.doing || "")
        : r.state === "error" && before !== undefined ? { chatId: id, kind: "failed", at: Date.now(), detail: r.doing || "" }
        : r.state === "idle" && (prev === "working" || prev === "waiting") ? (loop?.status === "failed" ? { chatId: id, kind: "failed", at: Date.now(), detail: loop.why || "" } : { chatId: id, kind: "done", at: Date.now(), detail: "" })
        : null;
      if (!n || mode === "off") continue;
      // (A task of the conversation: it says the news itself, and lists the task.)
      if (r.startedBy && talkingChats().has(r.startedBy)) continue;
      // (A chat that keeps going tells the desktop by itself: loop/loop.ts.)
      if (away() && desktopAlerts() && !loop) desktop(n);
      if (!onScreen(id)) add.push(n);
    }
    if (add.length || over.size) setNotices((ns) => { const next = { ...ns }; for (const id of over) delete next[id]; for (const n of add) next[n.chatId] = n; return next; });
  }, [merged]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mode === "off") setNotices({}); }, [mode]);

  const desktop = (n: Notice) => {
    const who = now.current.names(n.chatId);
    try {
      const shown = new Notification(who.project ? `${who.project} · ${who.title}` : who.title, { body: sentence(n), tag: `portal-chat-${n.chatId}` });
      shown.onclick = () => { window.focus(); now.current.openChat(n.chatId); shown.close(); };
    } catch { /* the browser wouldn't */ }
  };

  const list = Object.values(notices).sort((a, b) => b.at - a.at), top = list[0];
  const drop = (chatId: string, at?: number) => setNotices((ns) => { if (!ns[chatId] || (at && ns[chatId].at !== at)) return ns; const { [chatId]: _gone, ...rest } = ns; return rest; });
  const go = (chatId: string) => { setMenu(false); drop(chatId); now.current.openChat(chatId); };

  // A chat that came into view by another way (the left bar, a tab) has been seen.
  useEffect(() => {
    if (!list.length) return;
    const t = window.setInterval(() => {
      if (away()) return;
      const seen = list.filter((n) => onScreen(n.chatId));
      if (seen.length) setNotices((ns) => { const next = { ...ns }; for (const n of seen) if (next[n.chatId]?.at === n.at) delete next[n.chatId]; return next; });
    }, 700);
    return () => window.clearInterval(t);
  }, [notices]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Finished" goes by itself after some seconds, not while the pointer is on the island or its menu is open (and
  // not at once after the pointer leaves).
  const [menu, setMenu] = useState(false), [held, setHeld] = useState(false), left = useRef(0);
  useEffect(() => {
    if (held || menu) return;
    const t = Date.now(), timers = list.filter((n) => n.kind === "done").map((n) => window.setTimeout(() => drop(n.chatId, n.at), Math.max(n.at + FINISHED_MS, left.current + 3000) - t));
    return () => timers.forEach(clearTimeout);
  }, [notices, held, menu]); // eslint-disable-line react-hooks/exhaustive-deps

  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !wrap.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close, true); document.addEventListener("keydown", close, true);
    return () => { document.removeEventListener("mousedown", close, true); document.removeEventListener("keydown", close, true); };
  }, [menu]);
  useEffect(() => { if (!list.length) setMenu(false); }, [list.length]);

  // The last one, kept a moment as it eases out.
  const [gone, setGone] = useState<Notice | null>(null), last = useRef<Notice | null>(null);
  useEffect(() => {
    if (top) { last.current = top; setGone(null); return; }
    if (!last.current) return;
    setGone(last.current); last.current = null;
    const t = window.setTimeout(() => setGone(null), 220);
    return () => window.clearTimeout(t);
  }, [top]);

  // Said to a screen reader as it comes, politely.
  const [said, setSaid] = useState("");
  useEffect(() => { if (top) { const who = now.current.names(top.chatId); setSaid(`${who.title}${who.project ? `, in ${who.project},` : ""} ${wordsOf(top).words}.`); } }, [top?.chatId, top?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- The conversation, out of sight ----
  const conv = useConversation(), c = conv.now;
  const [out, setOut] = useState(false);
  // (Whether its chat is on screen is known once the page shows what it shows now, and looked at again now and then.
  // Back in sight it goes at once; out of sight it comes after a moment, so a chat that's just getting its id, or a
  // view that's changing, doesn't make it flicker.)
  const outSoon = useRef(0);
  const look = () => {
    const o = !!shownNow() && !talkOnScreen(shownNow()!.chatId);
    if (!o) { window.clearTimeout(outSoon.current); outSoon.current = 0; setOut(false); }
    else if (!outSoon.current) outSoon.current = window.setTimeout(() => { outSoon.current = 0; const s = shownNow(); setOut(!!s && !talkOnScreen(s.chatId)); }, 350);
  };
  useLayoutEffect(look);
  useEffect(() => { if (!c) return; const t = window.setInterval(look, 700); return () => window.clearInterval(t); }, [c?.chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(outSoon.current), []);
  const talkEl = useRef<HTMLDivElement>(null);
  useEffect(() => onTalkLevel((v) => talkEl.current?.style.setProperty("--level", v.toFixed(3))), []);
  // How a conversation ended, for a while.
  useEffect(() => { if (!conv.ended) return; const t = window.setTimeout(conv.seen, Math.max(0, conv.ended.at + 10_000 - Date.now())); return () => window.clearTimeout(t); }, [conv.ended?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = <span className="ci-said" role="status" aria-live="polite">{said}</span>;
  if (c && out) return <TalkIsland c={c} line={conv.line} el={talkEl} onOpen={() => c.chatId && now.current.openChat(c.chatId)} onStop={conv.stop} onMute={conv.mute}
    title={c.chatId ? now.current.names(c.chatId).title : ""} list={list} menu={menu} setMenu={setMenu} wrap={wrap} go={go} names={names} live={live} onDismissAll={() => { setMenu(false); setNotices({}); }} />;
  if (!c && conv.ended && !top) return (
    <div className="ci-wrap">{live}
      <div className="island chat-island talk-island ended" role="status">
        <span className="island-main"><span className="island-icon"><AudioLines /></span><span className="island-text"><b>Conversation ended</b><small>{conv.ended.text}</small></span></span>
        <button type="button" className="ci-x" title="Dismiss" onClick={conv.seen}><X /></button>
      </div>
    </div>
  );

  const shown = top || gone;
  if (!shown) return live;
  const who = names(shown.chatId), { words, more } = wordsOf(shown), Icon = ICON[shown.kind], others = list.length - 1;
  return (
    <div className="ci-wrap" ref={wrap} onPointerEnter={() => setHeld(true)} onPointerLeave={() => { left.current = Date.now(); setHeld(false); }}>
      {live}
      <div className={`island chat-island ${TONE[shown.kind]}${top ? "" : " leaving"}`}>
        <button type="button" className="island-main" tabIndex={top ? 0 : -1} onClick={() => go(shown.chatId)}
          title={`Show ${who.title}${who.project ? ` (${who.project})` : ""}${more ? `\n${sentence(shown)}` : ""}`}>
          <span className="island-icon"><Icon /></span>
          <span className="island-text"><b>{who.title} · {words}</b>{who.project && <small>{who.project}</small>}</span>
        </button>
        {others > 0 && <button type="button" className={`ci-more${menu ? " on" : ""}`} aria-haspopup="menu" aria-expanded={menu} title={`${others} more chat${others === 1 ? "" : "s"} with something for you: show them all`} onClick={() => setMenu((m) => !m)}>+{others}<ChevronDown /></button>}
        <button type="button" className="ci-x" title={shown.kind === "done" ? "Dismiss" : "Dismiss (the chat itself still shows it)"} onClick={() => { setMenu(false); drop(shown.chatId); }}><X /></button>
      </div>
      {menu && (
        <div className="menu down ci-menu" role="menu">
          <div className="menu-head"><span>Chats with something for you</span></div>
          {list.map((n) => {
            const w = names(n.chatId), I = ICON[n.kind];
            return (
              <button key={n.chatId} type="button" role="menuitem" className={`menu-item ci-item ${TONE[n.kind]}`} title={`Show ${w.title}${n.detail ? `\n${sentence(n)}` : ""}`} onClick={() => go(n.chatId)}>
                <I /><span className="grow"><b>{w.title}</b> · {wordsOf(n).words}{w.project && <small>{w.project}</small>}</span>
              </button>
            );
          })}
          <button type="button" role="menuitem" className="menu-item foot" onClick={() => { setMenu(false); setNotices({}); }}><X /><span className="grow">Dismiss all</span></button>
        </div>
      )}
    </div>
  );
}

/** What the conversation is doing, in a word or two, with its icon. */
const TALK: Record<Conversation["kind"], [typeof Mic, string]> = {
  opening: [LoaderCircle, "Opening the microphone…"], listening: [Mic, "Listening"], hearing: [Mic, "Hearing you"], getting: [LoaderCircle, "Getting your words…"],
  thinking: [LoaderCircle, "Thinking…"], speaking: [Volume2, "Speaking"], muted: [MicOff, "Muted"], warn: [TriangleAlert, ""], push: [AudioLines, "Hold Ctrl+Space to talk"], paused: [AudioLines, "Paused"],
};
const TASK = { working: LoaderCircle, waiting: ShieldQuestion, error: TriangleAlert, idle: Check };

/** The island while the person talks with a chat that's out of sight. */
function TalkIsland({ c, line, el, title, onOpen, onStop, onMute, list, menu, setMenu, wrap, go, names, live, onDismissAll }: {
  c: Conversation; line: string; el: React.RefObject<HTMLDivElement | null>; title: string; onOpen: () => void; onStop: () => void; onMute: () => void;
  list: Notice[]; menu: boolean; setMenu: (f: (m: boolean) => boolean) => void; wrap: React.RefObject<HTMLDivElement | null>; go: (chatId: string) => void;
  names: (chatId: string) => { title: string; project: string }; live: React.ReactNode; onDismissAll: () => void;
}) {
  const [Icon, state] = TALK[c.kind], metered = c.kind === "listening" || c.kind === "hearing";
  const said = line ? `“${line}”` : "";
  // (While a real voice speaks, the line shows as it's said, word by word, as the chat draws it: voice/pace.ts.)
  const spoken = useSaidLine();
  const second = c.kind === "hearing" ? c.heard || "…" : c.kind === "warn" ? "" : c.kind === "speaking" ? spoken ?? line : said || (title ? `In ${title}` : "");
  const top = list[0], TopIcon = top ? ICON[top.kind] : null;
  return (
    <div className="ci-wrap" ref={wrap}>
      {live}
      <div ref={el} className={`island chat-island talk-island ${c.kind}`}>
        <button type="button" className="island-main" onClick={onOpen}
          title={`You're talking with ${c.talker}${title ? ` in "${title}"` : ""}: talk any time, it hears you here too. Click to go back to the chat.${said ? `\nLast said: ${said}` : ""}`}>
          <span className="island-icon">{metered ? <span className="cp-voice-meter" aria-hidden="true"><i /><i /><i /><i /></span> : <Icon className={Icon === LoaderCircle ? "spin" : undefined} />}</span>
          <span className="island-text"><b>{c.talker} · {state || c.words}</b>{second && <small>{second}</small>}</span>
        </button>
        {c.tasks.length > 0 && <span className="ti-tasks">{c.tasks.map((t) => {
          const T = t.state === "waiting" && /your answer/i.test(t.doing) ? CircleHelp : TASK[t.state];
          const what = t.state === "working" ? `working${t.doing ? `: ${t.doing}` : ""}` : t.state === "waiting" ? t.doing || "waits for you" : t.state === "error" ? `failed: ${t.doing}` : "done";
          return <button key={t.chatId} type="button" className={`ti-task ${t.state}`} title={`${t.title}: ${what}. Click to show it${t.state === "waiting" ? " and answer there" : ""}.`} onClick={() => go(t.chatId)}><T className={t.state === "working" ? "spin" : undefined} /></button>;
        })}</span>}
        {top && TopIcon && <button type="button" className={`ci-more ${TONE[top.kind]}${menu ? " on" : ""}`} aria-haspopup="menu" aria-expanded={menu}
          title={`${list.length} other chat${list.length === 1 ? "" : "s"} with something for you (the newest: ${names(top.chatId).title}, ${wordsOf(top).words}): show them`} onClick={() => setMenu((m) => !m)}><TopIcon />{list.length}<ChevronDown /></button>}
        {c.replying && <button type="button" className="ci-x" title="Stop the reply: it stops talking and writing. Its tasks keep working." onClick={onStop}><Square /></button>}
        {c.always && c.kind !== "warn" && <button type="button" className={`ci-x${c.muted ? " on" : ""}`} aria-pressed={c.muted} title={c.muted ? "Unmute: the microphone opens again" : "Mute: the microphone closes and nothing is heard until you unmute. The conversation stays on."} onClick={onMute}>{c.muted ? <MicOff /> : <Mic />}</button>}
      </div>
      {menu && list.length > 0 && (
        <div className="menu down ci-menu" role="menu">
          <div className="menu-head"><span>Chats with something for you</span></div>
          {list.map((n) => {
            const w = names(n.chatId), I = ICON[n.kind];
            return (
              <button key={n.chatId} type="button" role="menuitem" className={`menu-item ci-item ${TONE[n.kind]}`} title={`Show ${w.title}${n.detail ? `\n${sentence(n)}` : ""}`} onClick={() => go(n.chatId)}>
                <I /><span className="grow"><b>{w.title}</b> · {wordsOf(n).words}{w.project && <small>{w.project}</small>}</span>
              </button>
            );
          })}
          <button type="button" role="menuitem" className="menu-item foot" onClick={onDismissAll}><X /><span className="grow">Dismiss all</span></button>
        </div>
      )}
    </div>
  );
}

const OPTIONS: [ChatAlerts, string][] = [["off", "Off"], ["app", "In the app"], ["desktop", "In the app and on the desktop"]];
/** The setting (Settings → How it answers). The desktop asks the browser first; `onNote` says why it can't. */
export function ChatAlertsSetting({ onNote }: { onNote: (note: string) => void }) {
  const mode = useChatAlerts();
  const pick = async (v: ChatAlerts) => {
    if (v === "desktop") {
      if (typeof Notification === "undefined") return onNote("This browser can't show notifications on the desktop.");
      const may = Notification.permission === "default" ? await Notification.requestPermission().catch(() => "denied" as const) : Notification.permission;
      if (may !== "granted") return onNote("The browser blocks notifications for this page. Allow them in the site's settings (the icon before the address), then pick this again.");
    }
    setChatAlerts(v);
    onNote("Saved");
  };
  return (
    <div className="row">
      <span title="When a chat other than the one you're looking at finishes, waits for your OK or an answer, or fails, a pill at the top of the window says which; a click shows the chat. On the desktop too: a notification while this window isn't in front (the browser asks you once).">Tell me when a chat needs me</span>
      <div className="seg">
        {OPTIONS.map(([v, label]) => <button key={v} type="button" className={mode === v ? "on" : ""} onClick={() => pick(v)}>{label}</button>)}
      </div>
    </div>
  );
}
