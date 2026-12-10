// Code mode as the chat sees it (ChatView.tsx): the Code switch in the message box, the row above the text that names
// the working folder and says how much is allowed without asking, the to-do list pinned above the box while an answer
// is written, and the place the chat sits in while Code is on (CodeSpace: the folder and its files beside the chat).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, Folder, FolderOpen, ListChecks, ShieldQuestion, SquareTerminal, TriangleAlert } from "lucide-react";
import type { CodeAllow, CodeInfo, CodeState, CodeStep } from "../../shared/code";
import type { ChatMessage, ModelInfo, Part } from "../../shared/types";
import { api } from "../api";
import { CodeSpace, type CodeSpaceProps } from "./CodeSpace";
import { useStepsAsk } from "./StepsAsk";
import { StepsChecklist } from "./StepsCode";
import { nameOf } from "./StepsDiff";
import { StepsHost, type StepsHostValue } from "./StepsHost";
import "./steps.css";

const FOLDER = "portal-code-folder", ALLOW = "portal-code-allow";
const ALLOWS: { id: CodeAllow; name: ReactNode; title: string }[] = [
  { id: "ask", name: "Ask first", title: "Ask first: it only reads by itself. You're asked before every change to a file and every command." },
  { id: "edits", name: <>Edits<span className="steps-long"> allowed</span></>, title: "Edits allowed: it changes files in this folder without asking. You're asked before every command." },
  { id: "all", name: <>Everything<span className="steps-long"> allowed</span></>, title: "Everything allowed: it changes files and runs any command without asking. Only for a folder and a task you trust." },
];
const isCode = (p: Part): p is CodeStep => p.type === "code";

/** Whether code mode can be used at all (Claude Code is on this computer): asked once for the page. */
let asked: Promise<CodeInfo> | null = null, known: CodeInfo | null = null;
const codeInfo = () => (asked ||= api<CodeInfo>("/api/code").then((i) => (known = i), (e) => { asked = null; throw e; }));

type Shown = ChatMessage & { live?: boolean };
interface Args {
  /** The small chat beside something else: no code mode there. */
  side: boolean; picked?: ModelInfo; messages: Shown[]; busy: boolean; chatId: string | null;
  text: string; setText: (t: string) => void; box: RefObject<HTMLTextAreaElement | null>;
  /** Code was switched on (deep research goes off: the two exclude each other). */
  onOn: () => void;
}

export function useStepsMode({ side, picked, messages, busy, chatId, text, setText, box, onOn }: Args) {
  const [info, setInfo] = useState<CodeInfo | null>(known);
  useEffect(() => { if (!side) codeInfo().then(setInfo, () => {}); }, [side]);
  const [want, setWant] = useState(false);
  const [folder, setFolderState] = useState<string | null>(() => localStorage.getItem(FOLDER) || null);
  const [allow, setAllowState] = useState<CodeAllow>(() => { const a = localStorage.getItem(ALLOW); return a === "ask" || a === "all" ? a : "edits"; });
  /** The chat has worked in its folder: it stays there. */
  const [locked, setLocked] = useState(false);
  const available = !!info?.available && !side, on = want && available, can = !!picked?.code;
  const setFolder = useCallback((f: string | null) => { setFolderState(f); if (f) localStorage.setItem(FOLDER, f); }, []);
  const setAllow = (a: CodeAllow) => { setAllowState(a); localStorage.setItem(ALLOW, a); };
  /** A saved chat that worked in a folder opens with Code on, in that folder, with what it was allowed. */
  const adopt = useCallback((c?: CodeState) => { if (c) { setWant(true); setFolderState(c.folder); setAllowState(c.allow); setLocked(true); } }, []);
  // (The chat moves into, or out of, the folder's place: the cursor goes back into the box.)
  const toggle = () => { if (!on && !can) return; if (!on) onOn(); setWant(!on); setTimeout(() => box.current?.focus(), 0); };

  // The answer being written: what it's doing to a file right now (for follow mode), its to-do list, what it asks.
  const last = messages[messages.length - 1], live = busy && last?.role === "assistant" && !!last.live ? last : null;
  const steps = useMemo(() => (live?.parts || []).filter(isCode), [live?.parts]);
  const act = useRef<{ key: string; n: number; made: CodeSpaceProps["activity"] }>({ key: "", n: 0, made: null });
  const activity = useMemo(() => {
    const s = [...steps].reverse().find((x) => x.file);
    if (!s?.file) return null;
    const key = `${s.id}|${s.file}|${s.line || 0}`, isLive = s.status === "running" || s.status === "asking", was = act.current;
    if (key === was.key && was.made && was.made.live === isLive) return was.made;
    const n = key === was.key ? was.n : was.n + 1;
    act.current = { key, n, made: { n, file: s.file, line: s.line, kind: s.kind, live: isLive } };
    return act.current.made;
  }, [steps]);
  const todos = useMemo(() => [...steps].reverse().find((s) => s.todos?.length)?.todos || null, [steps]);
  const waitsOk = steps.some((s) => s.status === "asking" && s.kind !== "question");
  const question = steps.find((s) => s.status === "asking" && s.kind === "question" && s.questions?.length) || null;
  const ask = useStepsAsk({ step: question, chatId, text, setText, box });

  // A file's name clicked in a step: it opens beside the chat.
  const [open, setOpen] = useState<CodeSpaceProps["open"]>(null);
  const openFile = useCallback((file: string, line?: number, diff?: boolean) => setOpen((o) => ({ n: (o?.n || 0) + 1, file, line, diff })), []);
  const host = useMemo<StepsHostValue>(() => ({ chatId, open: on ? openFile : undefined }), [chatId, on, openFile]);

  const name = folder ? nameOf(folder) : "";
  const button = available && (
    <button type="button" className={`cp-tool cp-mode cp-code${on ? " on" : ""}${can || on ? "" : " cant"}`} aria-pressed={on} aria-disabled={!can && !on} onClick={toggle}
      title={!can && !on ? `Code: the model works in a folder on this computer. ${picked?.name || "This model"} can't do that: pick a Claude model of your plan, a Strata or Ollama model, or one of an Anthropic or OpenRouter key.`
        : on ? "Code is on: the model works in a folder on this computer. It reads, changes and runs things there, and you see every step. Click to switch off."
        : "Code: let the model work in a folder on this computer. It reads, changes and runs things there, and you see every step."}>
      <SquareTerminal /><span className="cp-label">Code</span>
    </button>
  );
  const row = on && (
    <div className="steps-row">
      <FolderPick folder={folder} locked={locked} recent={info?.recent || []} onFolder={setFolder} />
      {!can && <span className="steps-row-warn" title={`${picked?.name || "This model"} can't work in a folder. Pick a Claude model of your plan, a Strata or Ollama model, or one of an Anthropic or OpenRouter key.`}><TriangleAlert /> Pick another model</span>}
      <span className="steps-fill" />
      <div className="seg steps-allow" role="radiogroup" aria-label="What it may do without asking">
        {ALLOWS.map((a) => <button type="button" key={a.id} role="radio" aria-checked={allow === a.id} className={`${allow === a.id ? "on" : ""}${a.id === "all" ? " all" : ""}`} title={a.title} onClick={() => setAllow(a.id)}>{a.name}</button>)}
      </div>
    </div>
  );
  const pin = live && (todos || waitsOk) ? <StepsPin todos={todos} asking={waitsOk} /> : null;

  return {
    /** Code is on for this chat; and whether a message can be sent with it (a folder is picked, the model can). */
    on, ready: !on || (!!folder && can), folder, name, button, row, pin, ask,
    /** What `streamChat` is sent as `code`. */
    body: on && folder ? { folder, allow } : undefined,
    placeholder: !folder ? "Pick a folder to work in first" : `What should be done in ${name}?`,
    why: !folder ? "Pick a folder to work in first (at the left)" : !can ? "Pick a model that can work in a folder" : "",
    adopt, off: () => setWant(false),
    /** A message went out with Code on: the chat's folder is settled. */
    sent: () => setLocked(true),
    /** The chat in its place: beside the folder and its files while Code is on. */
    wrap: (chat: ReactNode, hidden: boolean) => (
      <StepsHost.Provider value={host}>
        {on ? <div className="steps-space" hidden={hidden}><CodeSpace folder={folder} onFolder={setFolder} locked={locked} activity={activity} open={open} busy={busy}>{chat}</CodeSpace></div> : chat}
      </StepsHost.Provider>
    ),
  };
}

/** The working folder in the message box: its name, and (until the chat has worked in it) a menu to change it. */
function FolderPick({ folder, locked, recent, onFolder }: { folder: string | null; locked: boolean; recent: string[]; onFolder: (f: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(recent);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // (The folders used lately, as they are now.)
    api<CodeInfo>("/api/code").then((i) => setList(i.recent), () => {});
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  if (!folder) return <span className="steps-folder none" title="Code works in one folder on this computer. Pick it in the bar at the left."><Folder /> <b>No folder yet</b></span>;
  if (locked) return <span className="steps-folder" title={`${folder}: this chat works in this folder. Start a new chat for another one.`}><FolderOpen /> <b>{nameOf(folder)}</b></span>;
  const others = [...new Set([folder, ...list])];
  return (
    <div className="menu-wrap steps-folder-wrap" ref={wrap}>
      <button type="button" className={`steps-folder can${open ? " open" : ""}`} title={`${folder}: the folder this chat will work in. Click to pick another.`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <FolderOpen /> <b>{nameOf(folder)}</b><ChevronDown />
      </button>
      {open && (
        <div className="menu up" role="listbox">
          <div className="menu-head"><span>Work in</span></div>
          <div className="menu-list">
            {others.map((f) => (
              <button type="button" key={f} role="option" aria-selected={f === folder} className={`menu-item${f === folder ? " on" : ""}`} title={f} onClick={() => { onFolder(f); setOpen(false); }}>
                <span className="grow">{nameOf(f)} <small className="steps-path">{f}</small></span>{f === folder ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
          <button type="button" className="menu-item foot" onClick={() => { onFolder(null); setOpen(false); }}><Folder /> <span className="grow">Another folder…</span></button>
        </div>
      )}
    </div>
  );
}

/** Pinned above the message box while an answer is written: the harness's to-do list as it stands (it folds by itself
 *  once everything is done), and a line when a step higher up waits to be allowed. */
function StepsPin({ todos, asking }: { todos: CodeStep["todos"] | null; asking: boolean }) {
  const [open, setOpen] = useState(true);
  const n = todos?.length || 0, done = todos?.filter((t) => t.status === "completed").length || 0, doing = todos?.find((t) => t.status === "in_progress");
  const allDone = n > 0 && done === n;
  useEffect(() => { if (allDone) setOpen(false); }, [allDone]);
  return (
    <div className="steps-pin">
      {asking && (
        <button type="button" className="steps-pin-ask" title="Show the step that waits for you" onClick={() => document.querySelector(".steps-step.asking")?.scrollIntoView({ block: "center", behavior: "smooth" })}>
          <ShieldQuestion /> Waiting for your OK above
        </button>
      )}
      {todos && n > 0 && <>
        <button type="button" className="steps-pin-head" aria-expanded={open} title={open ? "Fold the to-do list" : "Show the whole to-do list"} onClick={() => setOpen((o) => !o)}>
          <ListChecks />
          <span className={`grow${doing && !allDone ? " dots" : ""}`}>{allDone ? `All ${n} done` : doing ? doing.text : "To do"}</span>
          <span className="steps-pin-bar" aria-hidden="true"><i style={{ width: `${(done / n) * 100}%` }} /></span>
          <b>{done} of {n}</b>
          <ChevronDown className={open ? "open" : ""} />
        </button>
        {open && <StepsChecklist todos={todos} live />}
      </>}
    </div>
  );
}
