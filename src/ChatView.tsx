// The chat: the conversation, and the message box under it (or, in a new chat, in the middle of the page).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, Bot, FileText, LoaderCircle, MessageCircle, Paperclip, Shrink, Square, Swords, Sparkles, Telescope, TriangleAlert, X } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Theme } from "../shared/theme";
import type { AppInfo, Chat, ChatMessage, ContextUse, Focus, ModelList, Part, Picture, Research, WebSource } from "../shared/types";
import { api, post, streamChat } from "./api";
import { ARTIFACT_WIDE, Artifacts, Fence, fileKey, FilePanel, isPage, projectOf, type ArtifactHost, type OpenHow, type PanelShow } from "./Artifact";
import { act, CardView, type CardHost } from "./cards";
import { AppIcon } from "./icons";
import { isSkillNotice, noticeDone, noticesDone, SkillNotice } from "./SkillNotice";
import { sizeOf, TextReader } from "./TextReader";
import { isStep, Trail, type Step } from "./Trail";
import { StepsFiles } from "./code/StepsCode";
import { useStepsMode } from "./code/StepsMode";
import { ModelMenu } from "./ModelMenu";
import { UsageBanner } from "./UsageBanner";

interface Props {
  hidden: boolean; chatId: string | null; theme: Theme; models: ModelList; model: string; apps: AppInfo[];
  onModel: (id: string) => void; onChat: (id: string) => void; onChanged: () => void;
  onOpenApp: (id: string, target?: unknown) => void; onOpenSettings: () => void; onAppChanged: (id: string) => void;
  /** Something picked elsewhere in the portal to talk about (an email in Mail): pinned above the message box. */
  ask?: { focus: Focus; n: number } | null;
  /** As a panel beside something else (the conversation open in Mail): a new chat that starts out about `focus`, with
   *  a few things to ask in place of the welcome. */
  side?: { focus: Focus; hints: string[] };
}
type Shown = ChatMessage & { error?: string; live?: boolean };
/** Something attached to the message being written: a picture (made small enough to send), or a text file's contents
 *  (`pasted`: a long text that was pasted into the box, kept out of it as a file). */
type Attached = { name: string } & ({ picture: Picture } | { text: string; pasted?: boolean });

const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|ics|log|ini|toml|js|ts|tsx|jsx|py|css|sql|sh)$/i;
/** A text file goes into the message as a named block; the bubble shows it as a chip (see `split`). */
const fileBlock = (name: string, text: string) => `\n\n[File: ${name}]\n\`\`\`\n${text.replace(/```/g, "'''")}\n\`\`\``;
const FILE_BLOCK = /\n*\[File: ([^\]\n]+)\]\n```\n([\s\S]*?)\n```/g;
const split = (text: string) => ({ said: text.replace(FILE_BLOCK, "").trim(), files: [...text.matchAll(FILE_BLOCK)].map((m) => ({ name: m[1], text: m[2] })) });
/** A pasted text this long becomes an attachment instead of filling the box: more than 2,000 characters, or more than
 *  40 lines. */
/** A chat's title as the name of a file (the zip of the chat's files): without what a file name can't have. */
const zipNameOf = (title: string) => title.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "files";
const longPaste =(t: string) => t.length > 2000 || t.split("\n").length > 40;
const MOST_FILES = 8, MOST_TEXT = 300_000, MOST_TYPED = 20_000;

/** A picture as JPEG, at most 1568 px on its longer side: what vision models take, and small enough to keep. */
async function shrink(file: File): Promise<Picture> {
  const img = await createImageBitmap(file), scale = Math.min(1, 1568 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { type: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
}

export function ChatView({ hidden, chatId, theme, models, model, apps, onModel, onChat, onChanged, onOpenApp, onOpenSettings, onAppChanged, ask, side }: Props) {
  const [messages, setMessages] = useState<Shown[]>([]);
  const [text, setText] = useState("");
  const [attached, setAttached] = useState<Attached[]>([]);
  const [fileNote, setFileNote] = useState("");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  /** How full the model's context is with this chat (the ring in the message box), and whether it's being summarized. */
  const [context, setContext] = useState<ContextUse | null>(null);
  const [squeezing, setSqueezing] = useState(false);
  /** What the chat is about for now ("Ask about this trip" on a trip in the list): the trip tools take it as the one meant. */
  const [focus, setFocus] = useState<Focus | null>(side?.focus || null);
  const [agent, setAgent] = useState(() => localStorage.getItem("portal-agent") !== "off");
  /** Deep research, for the next message only: it's researched on the web and answered with a report and its sources. */
  const [deep, setDeep] = useState(false);
  const id = useRef(chatId);
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  /** The artifact (a big code block of an answer) open in the panel beside the conversation, and the panel's element.
   *  The small chat has no room for one: there, code stays in the text. */
  const [art, setArt] = useState<string | null>(null);
  const [artPanel, setArtPanel] = useState<HTMLElement | null>(null);
  /** For the answer being written: the artifacts the panel opened on by itself, and whether the person closed it. */
  const artAuto = useRef({ opened: new Set<string>(), closed: false });
  /** What the panel is asked to show of the file besides the file itself (the preview, the lines an edit changed);
   *  the page last looked at in the preview; and the chat's name, for the download of all its files. */
  const [artShow, setArtShow] = useState<PanelShow | null>(null);
  const shows = useRef(0), lastPage = useRef(""), title = useRef("");
  /** Code is on (code/StepsMode.tsx): the files are beside the chat already, so no artifact opens by itself. */
  const coding = useRef(false);
  const sawPage = useCallback((fileId: string) => { lastPage.current = fileId; }, []);
  /** By itself (an artifact started to be written): once each in an answer, only in a wide window, and not after the
   *  person closed the panel during this answer. An edit that starts opens the page it changes, in the preview: the
   *  edited file if it is a page, else the page last looked at. A click on an edit shows the lines it changed. */
  const openArt = useCallback((key: string, byItself?: boolean, how?: OpenHow) => {
    const auto = artAuto.current;
    let to = key, show: PanelShow | null = null;
    if (byItself) {
      if (coding.current || auto.closed || auto.opened.has(key) || window.innerWidth <= ARTIFACT_WIDE) return;
      auto.opened.add(key);
      if (how?.edit) {
        const files = projectNow.current.files, own = files.find((f) => fileKey(f.id) === key);
        const page = own && isPage(own) ? own : files.find((f) => f.id === lastPage.current);
        if (page) { to = fileKey(page.id); show = { preview: true, n: ++shows.current }; }
      }
    } else if (how?.marks?.length) show = { preview: false, marks: how.marks, n: ++shows.current };
    setArtShow(show);
    setArt(to);
  }, []);
  const closeArt = useCallback(() => { artAuto.current.closed = true; setArt(null); }, []);
  /** The chat's project: the code blocks the answers gave a file name, by name (the latest block of a name is the
   *  file). The panel goes from file to file, and a page's preview takes its styles, scripts and links from them. */
  const scanned = useRef<Parameters<typeof projectOf>[1]>(new Map());
  const project = useMemo(() => projectOf(side ? [] : messages, scanned.current), [side, messages]);
  const projectNow = useRef(project);
  projectNow.current = project;
  const openFile = useCallback((fileId: string) => setArt(fileKey(fileId)), []);
  const artFile = art ? project.files.find((f) => fileKey(f.id) === art) : undefined;
  const arts = useMemo(() => (side ? null : { ...project, shown: art, panel: artPanel, open: openArt, close: closeArt }), [side, project, art, artPanel, openArt, closeArt]);
  /** The suggestions of a skill (the notice above the message box) that were dismissed or acted on. */
  const [noticed, setNoticed] = useState(noticesDone);

  // Opened on a saved chat: its messages. (A new chat gets its id while its first answer streams; nothing to load.)
  useEffect(() => {
    if (chatId) api<Chat & { context?: ContextUse }>(`/api/chats/${chatId}?model=${encodeURIComponent(model)}`).then((c) => { title.current = c.title || ""; setMessages(c.messages); setContext(c.context || null); setFocus(c.focus || null); code.adopt(c.code); }).catch(() => {});
    return () => stop.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (!hidden) box.current?.focus(); }, [hidden]);
  const asked = useRef(ask?.n || 0);
  useEffect(() => { if (ask && ask.n !== asked.current) { asked.current = ask.n; setFocus(ask.focus); } }, [ask]);
  // The box grows with what's typed, up to its limit.
  useLayoutEffect(() => { const el = box.current; if (el) { el.style.height = "26px"; el.style.height = `${Math.min(200, el.scrollHeight)}px`; } }, [text, hidden]);
  // The log follows the answer as it grows, unless they scrolled up to read.
  useLayoutEffect(() => { const el = log.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [messages]);

  const usable = apps.filter((a) => a.enabled && a.running);
  const picked = models.models.find((m) => m.id === model);
  /** Code mode: the switch, the row with the folder, the folder's place around the chat (code/StepsMode.tsx). */
  const code = useStepsMode({ side: !!side, picked, messages, busy, chatId: id.current, text, setText, box, onOn: () => setDeep(false) });
  coding.current = code.on;
  const toggleAgent = () => setAgent((a) => { localStorage.setItem("portal-agent", a ? "off" : "on"); return !a; });
  /** Web search is set up (Settings → Web search): what deep research, and looking things up, go through. */
  const web = !!apps.find((a) => a.id === "web" && a.builtIn)?.running;

  /** Pictures and text files, picked, pasted or dropped. Anything else is said, not sent. */
  async function attach(list: Iterable<File>) {
    const add: Attached[] = [], skipped: string[] = [];
    for (const f of list) {
      try {
        if (f.type.startsWith("image/")) add.push({ name: f.name || "picture", picture: await shrink(f) });
        else if ((f.type.startsWith("text/") || TEXT_FILE.test(f.name)) && f.size <= 300_000) add.push({ name: f.name, text: await f.text() });
        else skipped.push(f.name);
      } catch { skipped.push(f.name); }
    }
    setAttached((now) => [...now, ...add].slice(0, MOST_FILES));
    setFileNote(skipped.length ? `Not added: ${skipped.join(", ")}. Pictures and text files (up to 300 KB) can be attached for now.` : "");
  }
  /** A long text pasted into the box: attached as a text file ("Pasted text", "Pasted text 2"…) instead. Says so when
   *  it can't be, and then nothing is pasted (the box would cut it off without a word). */
  function attachPaste(pasted: string) {
    const t = pasted.replace(/\r\n?/g, "\n");
    if (t.length > MOST_TEXT) return setFileNote("Not added: the pasted text is longer than 300,000 characters. Paste a part of it, or attach it as a file in pieces.");
    setAttached((now) => {
      const full = now.length >= MOST_FILES, names = new Set(now.map((f) => f.name));
      setFileNote(full ? `Not added: the pasted text would be attachment ${MOST_FILES + 1}, and ${MOST_FILES} is the most. Remove one first.` : "");
      if (full) return now;
      let n = 1; while (names.has(n === 1 ? "Pasted text" : `Pasted text ${n}`)) n++;
      return [...now, { name: n === 1 ? "Pasted text" : `Pasted text ${n}`, text: t, pasted: true }];
    });
  }
  /** The attachment being read (its place in `attached`), in the reader. */
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : attached[reading];
  /** Back into the box as typed text, at the end of what's there, and the chip goes. */
  function unattach(i: number) {
    const f = attached[i];
    if (!f || !("text" in f)) return;
    setText((now) => (now && !now.endsWith("\n") ? `${now}\n` : now) + f.text);
    setAttached((now) => now.filter((_, n) => n !== i));
    setReading(null);
    box.current?.focus();
  }

  /** Changes the answer being written (always the last message). */
  const edit = (fn: (m: Shown) => Shown) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
  const addDelta = (type: "text" | "thinking", delta: string) => edit((m) => {
    const parts = [...(m.parts || [])], last = parts[parts.length - 1];
    if (last?.type === type) parts[parts.length - 1] = { ...last, text: last.text + delta }; else parts.push({ type, text: delta });
    return { ...m, parts };
  });

  /** Counts the answers finished here: the usage warning in the message box is asked for again after each. */
  const [answered, setAnswered] = useState(0);
  async function send(what = text, files = attached) {
    // While it asks a question, what's sent is the answer to it, not a new message.
    if (what === text && code.ask.submit()) return;
    const images = files.flatMap((f) => ("picture" in f ? [f.picture] : []));
    const q = what.trim() + files.map((f) => ("text" in f ? fileBlock(f.name, f.text) : "")).join("");
    if ((!q && !images.length) || busy || !model || !code.ready) return;
    const research = deep && web && !code.on;
    if (code.on) code.sent();
    setText(""); setAttached([]); setReading(null); setFileNote(""); setBusy(true); setDeep(false); stick.current = true; artAuto.current = { opened: new Set(), closed: false };
    setMessages((all) => [...all, { role: "user", text: q, ...(images.length ? { images } : {}), at: Date.now() }, { role: "assistant", parts: [], model, at: Date.now(), live: true }]);
    const ctrl = (stop.current = new AbortController());
    try {
      await streamChat({ chatId: id.current, text: q, images, model, tools: agent, focus, research, ...(code.body ? { code: code.body } : {}) }, (ev) => {
        if (ev.type === "chat") { title.current = ev.title || title.current; if (!id.current) { id.current = ev.id; onChat(ev.id); } }
        else if (ev.type === "text" || ev.type === "thinking") addDelta(ev.type, ev.delta);
        else if (ev.type === "notice") addDelta("text", `> ${ev.text}\n\n`);
        else if (ev.type === "tool" || ev.type === "research" || ev.type === "code") edit((m) => {
          const parts = [...(m.parts || [])], at = parts.findIndex((p) => p.type === ev.type && p.id === ev.part.id);
          if (at >= 0) parts[at] = ev.part; else parts.push(ev.part);
          return { ...m, parts };
        });
        else if (ev.type === "summary") edit((m) => ({ ...m, parts: [...(m.parts || []), { type: "summary", text: ev.text }] }));
        else if (ev.type === "done") { if (ev.context) setContext(ev.context); }
        else if (ev.type === "error") edit((m) => ({ ...m, error: ev.error }));
      }, ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) edit((m) => ({ ...m, error: (e as Error).message }));
    }
    edit((m) => ({ ...m, live: false, parts: (m.parts || []).map((p) => ((p.type === "tool" || p.type === "research") && p.status === "running" ? { ...p, status: "error", note: "Stopped" }
      : p.type === "code" && (p.status === "running" || p.status === "asking") ? { ...p, status: "error", note: "Stopped" } : p)) }));
    stop.current = null;
    setBusy(false);
    setAnswered((n) => n + 1);
    onChanged();
  }

  /** Summarizes the older messages now, instead of when the context is full. */
  async function squeeze() {
    if (!id.current || busy || squeezing) return;
    setSqueezing(true);
    try {
      const r = await post<{ done: boolean; summary: string; context: ContextUse }>(`/api/chats/${id.current}/compact`, { model });
      setContext(r.context);
      if (r.done) setMessages((all) => (all.at(-1)?.role === "assistant" ? [...all.slice(0, -1), { ...all.at(-1)!, parts: [...(all.at(-1)!.parts || []), { type: "summary", text: r.summary }] }] : all));
    } catch { /* stays as it was */ }
    setSqueezing(false);
  }
  const fill = context ? Math.min(1, context.used / context.budget) : 0;
  /** "Ask about this trip": the chat is about it from the next message on, and the box is ready to type in. */
  const pick = (f: Focus) => { setFocus(f); box.current?.focus(); };

  // A skill the model suggested in the latest answer: a notice above the message box, once the answer is whole.
  const latest = messages[messages.length - 1];
  const suggested = !busy && latest?.role === "assistant" && !latest.live ? [...(latest.parts || [])].reverse().find(isSkillNotice) : undefined;
  const settle = (partId: string) => { noticeDone(partId); setNoticed((now) => new Set(now).add(partId)); };
  const notice = suggested && !noticed.has(suggested.id) && (
    <SkillNotice card={suggested.card} onDismiss={() => settle(suggested.id)}
      onAction={(a) => { settle(suggested.id); act(a, { appId: suggested.app, title: suggested.card.title, host: { onOpenApp, onFocus: pick, onSay: (t) => send(t, []) } }); }} />
  );

  const composer = (
    <form className={`cp-box${over ? " over" : ""}`} onSubmit={(e) => { e.preventDefault(); send(); }} onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus(); }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); attach(e.dataTransfer.files); }}>
      {code.ask.dock}
      <UsageBanner model={model} after={answered} />
      {(attached.length > 0 || fileNote) && (
        <div className="cp-attach">
          {attached.map((f, i) => ("picture" in f ? (
            <span key={i} className="cp-file pic" title={f.name}>
              <img src={`data:${f.picture.type};base64,${f.picture.data}`} alt={f.name} />
              <button type="button" title="Remove" onClick={() => setAttached((now) => now.filter((_, n) => n !== i))}><X /></button>
            </span>
          ) : (
            <span key={i} className="cp-file text" role="button" tabIndex={0} title={`${f.name} (${sizeOf(f.text)}): click to read it`}
              onClick={() => setReading(i)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setReading(i); } }}>
              <FileText /> {f.name}{f.pasted && <small> · {sizeOf(f.text).split(",")[0]}</small>}
              <button type="button" title="Remove" onClick={(e) => { e.stopPropagation(); setReading(null); setAttached((now) => now.filter((_, n) => n !== i)); }}><X /></button>
            </span>
          )))}
          {fileNote && <span className="cp-note">{fileNote}</span>}
          {attached.some((f) => "picture" in f) && picked?.vision === false && <span className="cp-note">{picked.name} doesn't say it can look at pictures; pick another model if it can't.</span>}
        </div>
      )}
      {focus && (
        <span className="cp-focus" title={`Questions are about "${focus.label}" until you take this away`}>
          <AppIcon name={apps.find((a) => a.id === focus.app)?.icon} /> About <b>{focus.label}</b>
          <button type="button" title="Not about this any more" onClick={() => setFocus(null)}><X /></button>
        </span>
      )}
      {code.row}
      <textarea ref={box} rows={1} maxLength={20000} value={text} placeholder={code.ask.open ? "Or write your own answer…" : code.on ? code.placeholder : deep && web ? "What should be researched?" : `Message ${theme.brand}…`}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files], pasted = files.length ? "" : e.clipboardData.getData("text/plain");
          if (files.length) { e.preventDefault(); attach(files); }
          else if (longPaste(pasted)) { e.preventDefault(); attachPaste(pasted); }
        }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <div className="cp-tools">
        <label className="cp-tool" title="Attach pictures or text files (you can also paste or drop them)"><Paperclip />
          <input type="file" multiple hidden accept="image/*,text/*,.md,.csv,.json,.yaml,.yml,.xml,.ics,.log" onChange={(e) => { attach([...(e.target.files || [])]); e.target.value = ""; }} /></label>
        {models.models.length
          ? <ModelMenu models={models} value={model} onChange={onModel} onOpenSettings={onOpenSettings} />
          : <button type="button" className="cp-tool" onClick={onOpenSettings}><TriangleAlert /> No models found: open Settings</button>}
        {context && fill >= 0.15 && !code.on && (
          <button type="button" className={`cp-tool cp-ring${fill >= 0.8 ? " full" : ""}`} onClick={squeeze} disabled={busy || squeezing}
            title={`This chat fills about ${Math.round(fill * 100)}% of what the model reads at once. When it's full the older messages are summarized by themselves; click to do it now.`}>
            {squeezing ? <LoaderCircle className="spin" /> : (
              <svg viewBox="0 0 20 20" className="ring"><circle cx="10" cy="10" r="7.5" className="track" /><circle cx="10" cy="10" r="7.5" className="used" strokeDasharray={`${fill * 47.1} 47.1`} transform="rotate(-90 10 10)" /></svg>
            )}
            <span>{Math.round(fill * 100)}%</span>
          </button>
        )}
        <span className="cp-tools-fill" />
        <button type="button" className={`cp-tool cp-mode cp-deep${deep && web ? " on" : ""}`} aria-pressed={deep && web} onClick={() => { if (!web) return onOpenSettings(); if (!deep) code.off(); setDeep((d) => !d); }}
          title={!web ? "Deep research needs web search, which isn't set up yet: click to open Settings (Web search)."
            : deep ? "Deep research is on for your next message: it's researched on the web (a few minutes) and answered with a report that lists every source. Click to switch off."
            : "Deep research: have your next message researched on the web and answered with a report that lists every source it used."}>
          <Telescope /><span className="cp-label">Deep research</span>
        </button>
        {code.button}
        <button type="button" className={`cp-tool cp-mode${agent ? " on" : ""}`} onClick={toggleAgent}
          title={agent ? "Agent: the model can use your apps' tools. Click for plain chat." : "Chat: the model only talks. Click to let it use your apps."}>
          {agent ? <><Bot /><span className="cp-label">Agent</span></> : <><MessageCircle /><span className="cp-label">Chat</span></>}
        </button>
        {busy && <button type="button" className="rc-send stop" title="Stop" onClick={() => stop.current?.abort()}><Square /></button>}
        {code.ask.open ? <button type="submit" className="rc-send" title="Send your answer (Enter)" disabled={!code.ask.canSend}><ArrowUp /></button>
          : !busy && <button type="submit" className="rc-send" title={code.on && code.why ? code.why : "Send (Enter) · new line with Shift+Enter"} disabled={(!text.trim() && !attached.length) || !model || !code.ready}><ArrowUp /></button>}
      </div>
      {read && "text" in read && (
        <TextReader title={read.name} text={read.text} onClose={() => setReading(null)}
          actions={text.length + read.text.length + 1 <= MOST_TYPED && (
            <button type="button" className="btn small" title="Put this text into the message box as if you had typed it, and drop the attachment" onClick={() => unattach(reading!)}>Put it in the message</button>
          )} />
      )}
    </form>
  );

  if (!messages.length && side) return (
    <div className="chat side" hidden={hidden}>
      <div className="chat-log side-empty"><div className="side-hints">
        <div className="side-intro">
          <span className="side-badge"><Sparkles /></span>
          <b>Ask about this conversation</b>
          <span className="muted">Anything about <i>{side.focus.label}</i>. It's kept under Chats like any other chat.</span>
        </div>
        {side.hints.map((h) => <button key={h} onClick={() => send(h, [])} disabled={!model}><span>{h}</span><ArrowRight /></button>)}
      </div></div>
      <div className="chat-foot">{composer}</div>
    </div>
  );
  if (!messages.length) return code.wrap(
    <div className={`chat${code.on ? " coding" : ""}`} hidden={hidden}>
      <div className="welcome">
        <div className="mark"><Swords /> {theme.brand}</div>
        <p className="tagline">{code.on ? "Works in a folder on this computer: it reads, changes and runs things there, and you see every step." : theme.tagline}</p>
        {composer}
        <div className="suggest">
          {!code.on && agent && usable.flatMap((a) => a.examples).slice(0, 4).map((e) => <button key={e} onClick={() => send(e, [])}>{e}</button>)}
          {!code.on && agent && !usable.length && <span className="muted">No app is running right now, so there are no tools to use.</span>}
        </div>
      </div>
    </div>, hidden,
  );

  return code.wrap(
    <div className={`chat${side ? " side" : ""}${art ? " with-art" : ""}${code.on ? " coding" : ""}`} hidden={hidden}>
      <div className="chat-main">
        <div className="chat-log" ref={log} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
          <div className="chat-col">
            {messages.map((m, i) => (m.role === "user" ? <Asked key={i} m={m} /> : <Answer key={i} at={i} m={m} apps={apps} arts={arts} host={id.current ? { chatId: id.current, model, onOpenApp, onAppChanged, onFocus: pick, onSay: (t) => send(t, []) } : null} />))}
          </div>
        </div>
        <div className="chat-foot">{code.pin}{notice}{composer}</div>
      </div>
      {art && <aside className="art-panel" ref={setArtPanel}>{artFile && <FilePanel file={artFile} files={project.files} show={artShow} onFile={openFile} onPreviewed={sawPage} onClose={closeArt}
        zipName={zipNameOf(title.current)} />}</aside>}
    </div>, hidden,
  );
}

/** What they sent: the pictures, the text files as chips, and what they wrote. */
function Asked({ m }: { m: Shown }) {
  const { said, files } = split(m.text || "");
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : files[reading];
  return (
    <div className="rc-msg me">
      {(m.images?.length || files.length) ? (
        <div className="sent-files">
          {(m.images || []).map((p, i) => <img key={i} src={`data:${p.type};base64,${p.data}`} alt="" />)}
          {files.map((f, i) => <button key={i} type="button" className="chip sent-file" title={`${f.name} (${sizeOf(f.text)}): click to read it`} onClick={() => setReading(i)}><FileText /> {f.name}</button>)}
        </div>
      ) : null}
      {said}
      {read && <TextReader title={read.name} text={read.text} onClose={() => setReading(null)} />}
    </div>
  );
}

type Host = Omit<CardHost, "partId" | "app"> | null;
/** What the chat knows about its artifacts; each text part adds its own text to it (see ArtifactHost). */
type Arts = Omit<ArtifactHost, "part" | "source" | "live"> | null;
function Answer({ m, at, apps, arts, host }: { m: Shown; at: number; apps: AppInfo[]; arts: Arts; host: Host }) {
  const parts = m.parts || [];
  // Deep research: its sources number the report's citations, and are all listed under it.
  const research = parts.find((p): p is Research => p.type === "research");
  // What it did (thought, used a tool, researched) is a trail of steps; a text or a tool's card ends the trail, and
  // the next step starts a new one.
  const shown: ReactNode[] = [];
  let run: Step[] = [];
  const trail = () => { if (run.length) shown.push(<Trail key={`t${run[0].at}`} steps={run} live={!!m.live} apps={apps} />); run = []; };
  parts.forEach((p, i) => {
    const last = !!m.live && i === parts.length - 1;
    if (!isStep(p)) { trail(); shown.push(<PartView key={i} p={p} at={`${at}.${i}`} open={last} arts={arts} sources={research?.sources} />); return; }
    run.push({ p, at: i, now: p.type === "thinking" ? last : p.status === "running" || p.status === "asking" });
    if (p.type === "tool" && p.card && !isSkillNotice(p)) { trail(); if (host) shown.push(<CardView key={`c${i}`} card={p.card} host={{ ...host, partId: p.id, app: apps.find((a) => a.id === p.app) }} />); }
  });
  trail();
  return (
    <div className="rc-msg ai">
      {shown}
      {m.live && !parts.length && <span className="muted dots">Thinking</span>}
      {m.error && <div className="msg-error"><TriangleAlert /> <span>{m.error}</span></div>}
      {research && <Sources r={research} />}
      {!m.live && <StepsFiles parts={parts} />}
    </div>
  );
}

/** Links in an answer open in a new tab (the chat stays where it is); a fenced code block gets its strip, colours and
 *  line numbers, or, when it's big, becomes an artifact. */
const MD = { a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />, pre: Fence as any };
/** A report's citations ("[3]", "[1, 4]") as links to the sources they number. */
function cite(text: string, sources: WebSource[]) {
  const by = new Map(sources.map((s) => [s.n, s.url.replace(/[<>\s]/g, encodeURIComponent)]));
  return text.replace(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\](?!\()/g, (all, list: string) => {
    const ns = list.split(/\s*[,;]\s*/).map(Number);
    return ns.every((n) => by.has(n)) ? ns.map((n) => `[[${n}]](<${by.get(n)}>)`).join("") : all;
  });
}

/** Under a researched answer: every page it was written from, by its number in the text, and the pages that were
 *  opened but gave nothing. */
function Sources({ r }: { r: Research }) {
  if (!r.sources.length && !r.skipped.length) return null;
  const done = r.status === "done", uncited = done ? r.sources.filter((s) => !s.cited).length : 0;
  return (
    <div className="sources">
      {r.sources.length > 0 && <>
        <h4>Sources <span>{r.sources.length} page{r.sources.length === 1 ? "" : "s"} read{uncited ? ` · ${uncited} not cited in the text` : ""}</span></h4>
        <ol>
          {r.sources.map((s) => (
            <li key={s.n} value={s.n} className={done && !s.cited ? "uncited" : ""}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>
              <small>{[s.site, s.date].filter(Boolean).join(" · ")}{done && !s.cited ? " · read, not cited" : ""}</small>
            </li>
          ))}
        </ol>
      </>}
      {r.skipped.length > 0 && (
        <details>
          <summary>{r.skipped.length} more page{r.skipped.length === 1 ? "" : "s"} opened, not used</summary>
          <ul>{r.skipped.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a><small>{s.why}</small></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** The text of an answer. Its code blocks are told where they are (which part, its text, whether it's still being
 *  written), so the big ones can be artifacts. */
function TextPart({ text, at, live, arts }: { text: string; at: string; live: boolean; arts: Arts }) {
  const host = useMemo(() => (arts ? { ...arts, part: at, source: text, live } : null), [arts, at, text, live]);
  return <div className="md"><Artifacts.Provider value={host}><Markdown remarkPlugins={[remarkGfm]} components={MD}>{text}</Markdown></Artifacts.Provider></div>;
}

/** A part of an answer that isn't a step (Trail.tsx has those): its text, or the note that older messages were
 *  summarized. */
function PartView({ p, at, open, arts, sources }: { p: Part; at: string; open: boolean; arts: Arts; sources?: WebSource[] }) {
  if (p.type === "text") return <TextPart text={sources?.length ? cite(p.text, sources) : p.text} at={at} live={open} arts={arts} />;
  if (p.type === "summary") return (
    <details className="thinking summary">
      <summary><Shrink /> Earlier messages summarized to make room</summary>
      <pre>{p.text.trim()}</pre>
    </details>
  );
  return null;
}
