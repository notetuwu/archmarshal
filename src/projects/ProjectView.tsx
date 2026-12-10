// A project: its folder and files at the left (CodeSpace), and at the right its chats, as tabs across the top of the
// chat column, one shown or two side by side. Each chat is a whole chat with its own model and mode; they work at the
// same time. Follow mode follows the chat that has the focus. A chat that works in a copy of its own says so in a bar
// above it, with what it changed and the ways back (merge into the folder, or throw it away).
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Columns2, FileDiff, FolderKanban, GitBranch, GitMerge, LoaderCircle, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import type { CodeAllow } from "../../shared/code";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import type { Theme } from "../../shared/theme";
import type { AppInfo, ModelList } from "../../shared/types";
import { api, post } from "../api";
import { ChatView } from "../ChatView";
import { CodeSpace, type CodeSpaceProps } from "../code/CodeSpace";
import { count } from "../code/StepsDiff";
import { ModelMenu } from "../ModelMenu";
import { chatColor, Projects } from "./runs";

type PChat = ProjectSummary["chats"][number];
type Activity = CodeSpaceProps["activity"];
type Opened = NonNullable<CodeSpaceProps["open"]>;

/** What a chat is doing, as a mark: a spinner while it works, an amber dot when it waits for the person, a red one
 *  when its turn failed, nothing when it's idle. */
export function RunDot({ run }: { run?: ChatRun }) {
  const s = run?.state || "idle";
  if (s === "idle") return null;
  const why = s === "working" ? `Working${run?.doing ? `: ${run.doing}` : "…"}` : s === "waiting" ? `Waiting for you${run?.doing ? `: ${run.doing}` : ""}` : `It ended with an error${run?.doing ? `: ${run.doing}` : ""}`;
  return s === "working" ? <LoaderCircle className="run-dot spin" aria-label={why}><title>{why}</title></LoaderCircle> : <span className={`run-dot ${s}`} title={why} role="img" aria-label={why} />;
}

interface Props {
  hidden: boolean; project: ProjectSummary; theme: Theme; models: ModelList; model: string; apps: AppInfo[];
  /** A chat to bring to the front (a click in the left bar); a new `n` each time. */
  show?: { chat: string; n: number } | null;
  /** "New chat" was asked for from the left bar: a new `n` each time. */
  fresh?: number;
  onOpenApp: (id: string, target?: unknown) => void; onOpenSettings: () => void; onAppChanged: (id: string) => void;
  /** The chat in front changed (for the left bar's mark). */
  onFront: (chatId: string) => void;
}

const kept = (key: string) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } };

export function ProjectView({ hidden, project, theme, models, model, apps, show, fresh, onOpenApp, onOpenSettings, onAppChanged, onFront }: Props) {
  const { runs, refresh } = useContext(Projects);
  const chats = project.chats, byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  /** The chats open as tabs (in their order), the one in front, and the one beside it when two are shown. */
  const [tabs, setTabs] = useState<string[]>(() => (kept(`portal-pj-tabs:${project.id}`) as string[] | null) || chats.slice(0, 1).map((c) => c.id));
  const [front, setFront] = useState<string>(() => (kept(`portal-pj-front:${project.id}`) as string | null) || chats[0]?.id || "");
  const [beside, setBeside] = useState<string>("");
  /** Which of the two shown has the focus: what's clicked in the tabs goes there, and follow mode follows it. */
  const [focus, setFocus] = useState<"front" | "beside">("front");
  const open = tabs.filter((t) => byId.has(t)), inFront = byId.has(front) ? front : open[0] || "", second = beside && byId.has(beside) && beside !== inFront ? beside : "";
  const focused = focus === "beside" && second ? second : inFront;
  useEffect(() => { localStorage.setItem(`portal-pj-tabs:${project.id}`, JSON.stringify(open)); localStorage.setItem(`portal-pj-front:${project.id}`, JSON.stringify(inFront)); }, [project.id, open.join("|"), inFront]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focused) onFront(focused); }, [focused]); // eslint-disable-line react-hooks/exhaustive-deps
  const bring = useCallback((id: string) => {
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    if (focus === "beside" && beside && id !== inFront) setBeside(id); else { setFront(id); if (id === beside) setBeside(""); }
  }, [focus, beside, inFront]);
  const shown = useRef(show?.n || 0);
  useEffect(() => { if (show && show.n !== shown.current) { shown.current = show.n; bring(show.chat); } }, [show, bring]);
  // A chat another chat started shows up as a tab by itself, behind the one in front.
  const known = useRef(new Set(chats.map((c) => c.id)));
  useEffect(() => {
    const added = chats.filter((c) => !known.current.has(c.id));
    for (const c of added) known.current.add(c.id);
    if (added.length) { setTabs((t) => [...t, ...added.map((c) => c.id).filter((id) => !t.includes(id))]); if (!inFront) setFront(added[0].id); }
  }, [chats, inFront]);
  const close = (id: string) => {
    const at = open.indexOf(id), rest = open.filter((t) => t !== id);
    setTabs(rest);
    if (id === second) { setBeside(""); setFocus("front"); }
    if (id === inFront) { setFront(second || rest[Math.min(at, rest.length - 1)] || ""); if (second) { setBeside(""); setFocus("front"); } }
  };
  const split = () => {
    if (second) { setBeside(""); setFocus("front"); return; }
    const other = open.find((t) => t !== inFront) || chats.find((c) => c.id !== inFront)?.id;
    if (other) { setTabs((t) => (t.includes(other) ? t : [...t, other])); setBeside(other); setFocus("beside"); }
  };

  // Each chat has its own model: the one it was started with, until another is picked for it here.
  const [picked, setPicked] = useState<Record<string, string>>(() => (kept(`portal-pj-models:${project.id}`) as Record<string, string> | null) || {});
  const modelOf = (c: PChat) => { const m = picked[c.id] || c.model || model; return models.models.some((x) => x.id === m) ? m : model; };
  const pick = (id: string, m: string) => setPicked((p) => { const next = { ...p, [id]: m }; localStorage.setItem(`portal-pj-models:${project.id}`, JSON.stringify(next)); return next; });

  // What each chat does to a file, and which file it wants shown: the folder's place gets the focused chat's.
  const [acts, setActs] = useState<Record<string, Activity>>({});
  const [opened, setOpened] = useState<Opened | null>(null);
  const opens = useRef(0);
  const tell = useMemo(() => new Map<string, { onActivity: (a: Activity) => void; onOpen: (o: Opened) => void }>(), []);
  const told = (id: string) => {
    if (!tell.has(id)) tell.set(id, { onActivity: (a) => setActs((now) => (now[id] === a ? now : { ...now, [id]: a })), onOpen: (o) => setOpened({ ...o, n: ++opens.current }) });
    return tell.get(id)!;
  };
  const here = byId.get(focused), place = here?.place;
  const folder = place && place.kind === "worktree" && !place.ended ? place.path : project.folder;
  const working = (id: string) => { const s = runs[id]?.state; return s === "working" || s === "waiting"; };

  const [adding, setAdding] = useState(false);
  const asked = useRef(fresh || 0);
  useEffect(() => { if (fresh && fresh !== asked.current) { asked.current = fresh; setAdding(true); } }, [fresh]);

  const column = (id: string, which: "front" | "beside") => {
    const c = byId.get(id)!, isShown = id === inFront || id === second, own = c.place.kind === "worktree";
    return (
      <div key={id} className={`pj-chat${second && focused === id ? " focus" : ""}${id === second ? " beside" : ""}`} hidden={!isShown} style={{ order: id === second ? 2 : 1, "--chat": chatColor(c.color) } as React.CSSProperties}
        onPointerDownCapture={() => setFocus(which)} onFocusCapture={() => setFocus(which)}>
        {own && <OwnCopy project={project.id} chat={c} busy={working(id)} onChanged={refresh} />}
        <ChatView hidden={hidden || !isShown} chatId={id} theme={theme} models={models} model={modelOf(c)} onModel={(m) => pick(id, m)} apps={apps} run={runs[id]}
          project={{ id: project.id, folder: own && !c.place.ended ? c.place.path : project.folder, ...told(id) }}
          onChat={() => {}} onChanged={refresh} onOpenApp={onOpenApp} onOpenSettings={onOpenSettings} onAppChanged={onAppChanged} />
      </div>
    );
  };

  return (
    <div className="pj steps-space" hidden={hidden}>
      <CodeSpace folder={folder} onFolder={() => {}} locked activity={acts[focused] || null} open={opened} busy={working(focused)}>
        <div className="pj-col">
          <div className="pj-tabs" role="tablist" aria-label={`The chats of ${project.name}`}>
            <div className="pj-tabs-list">
              {open.map((id) => {
                const c = byId.get(id)!, on = id === inFront || id === second;
                return (
                  <div key={id} role="tab" tabIndex={0} aria-selected={on} className={`pj-tab${on ? " on" : ""}${second && id === focused ? " focus" : ""}`} title={`${c.title}${c.place.kind === "worktree" ? ` · in its own copy (${c.place.branch || "a branch"})` : ""}`}
                    onClick={() => bring(id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); bring(id); } }} onAuxClick={(e) => { if (e.button === 1) close(id); }}>
                    <i className="pj-color" style={{ background: chatColor(c.color) }} />
                    <span className="pj-tab-name">{c.title || "New chat"}</span>
                    {c.place.kind === "worktree" && !c.place.ended && <GitBranch className="pj-own" />}
                    <RunDot run={runs[id]} />
                    <button type="button" className="icon-btn" title="Close this tab (the chat stays in the project, in the left bar)" onClick={(e) => { e.stopPropagation(); close(id); }}><X /></button>
                  </div>
                );
              })}
            </div>
            <button type="button" className="icon-btn" title="New chat in this project" onClick={() => setAdding(true)}><Plus /></button>
            <button type="button" className={`icon-btn${second ? " on" : ""}`} disabled={chats.length < 2} title={second ? "Show one chat again" : "Show two chats side by side"} onClick={split}><Columns2 /></button>
          </div>
          <div className={`pj-chats${second ? " split" : ""}`}>
            {open.map((id) => column(id, id === second ? "beside" : "front"))}
            {!inFront && (
              <div className="empty pj-none">
                <FolderKanban />
                <span>{chats.length ? "Pick a chat of this project in the left bar." : "This project has no chat yet."}</span>
                <button type="button" className="btn small" onClick={() => setAdding(true)}><Plus /> New chat</button>
              </div>
            )}
          </div>
        </div>
      </CodeSpace>
      {adding && <NewChat project={project} models={models} model={model} onOpenSettings={onOpenSettings} onClose={() => setAdding(false)}
        onMade={(id, m) => { pick(id, m); setAdding(false); refresh(); setTabs((t) => [...t, id]); known.current.add(id); setFront(id); setFocus("front"); }} />}
    </div>
  );
}

/** "New chat" in a project: which model it's started with, and whether it works in the project's folder itself or in
 *  a copy of its own (so it can't get in the way of the others). */
function NewChat({ project, models, model, onOpenSettings, onClose, onMade }: { project: ProjectSummary; models: ModelList; model: string; onOpenSettings: () => void; onClose: () => void; onMade: (chatId: string, model: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const able = useMemo(() => ({ ...models, models: models.models.filter((m) => m.code) }), [models]);
  const [m, setM] = useState(() => (able.models.some((x) => x.id === model) ? model : able.models[0]?.id || ""));
  const [place, setPlace] = useState<"folder" | "worktree">("folder");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // (What a new chat of the project starts with, when the project says.)
  useEffect(() => { api<{ defaults?: { model: string; allow: CodeAllow } }>(`/api/projects/${project.id}`).then((p) => { const d = p.defaults?.model; if (d && able.models.some((x) => x.id === d)) setM(d); }).catch(() => {}); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    if (busy || !m) return;
    setBusy(true); setError("");
    try { const r = await post<{ chatId: string }>(`/api/projects/${project.id}/chats`, { model: m, place, ...(title.trim() ? { title: title.trim() } : {}) }); onMade(r.chatId, m); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <dialog ref={dialog} className="dialog pj-new" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog-in" onSubmit={(e) => { e.preventDefault(); make(); }}>
        <div className="dialog-head"><h3>New chat in {project.name}</h3><button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button></div>
        <label className="field"><span>Its name (it names itself after your first message if you leave this empty)</span>
          <input autoFocus value={title} maxLength={80} placeholder="For example: Tests" onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="field"><span>The model that answers in it</span>
          {able.models.length ? <div className="pj-new-model"><ModelMenu models={able} value={m} onChange={setM} onOpenSettings={onOpenSettings} /></div>
            : <span className="cp-note">None of your models can work in a folder. Pick a Claude model of your plan, a Strata or Ollama model, or one of an Anthropic or OpenRouter key.</span>}
        </div>
        <div className="field"><span>Where it works</span>
          <div className="pj-places" role="radiogroup">
            <button type="button" role="radio" aria-checked={place === "folder"} className={`pj-place${place === "folder" ? " on" : ""}`} onClick={() => setPlace("folder")}>
              <FolderKanban /><span><b>In the folder</b><small>It changes the project's files directly, like the other chats that work there.</small></span>
            </button>
            <button type="button" role="radio" aria-checked={place === "worktree"} className={`pj-place${place === "worktree" ? " on" : ""}`} onClick={() => setPlace("worktree")}>
              <GitBranch /><span><b>In its own copy</b><small>A copy on a branch of its own (the folder must be under git). Its changes come into the folder when you merge them.</small></span>
            </button>
          </div>
        </div>
        {error && <div className="msg-error"><TriangleAlert /> <span>{error}</span></div>}
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy || !m}>{busy ? "Starting…" : "Start the chat"}</button>
        </div>
      </form>
    </dialog>
  );
}

interface Diff { files: { path: string; git: "M" | "A" | "D"; added: number; removed: number }[]; patch: string }

/** Above a chat that works in a copy of its own: that it does, on which branch, and the ways on from there. */
function OwnCopy({ project, chat, busy, onChanged }: { project: string; chat: PChat; busy: boolean; onChanged: () => void }) {
  const [diff, setDiff] = useState<Diff | null>(null);
  const [doing, setDoing] = useState<"" | "diff" | "merge" | "discard">("");
  const [note, setNote] = useState("");
  const at = `/api/projects/${project}/chats/${chat.id}`, ended = chat.place.ended;
  const act = async (what: "diff" | "merge" | "discard") => {
    if (doing) return;
    if (what === "discard" && !confirm(`Throw away everything "${chat.title}" changed in its own copy? The copy and its branch are removed. This can't be undone.`)) return;
    setDoing(what); setNote("");
    try {
      if (what === "diff") setDiff(await api<Diff>(`${at}/diff`));
      else if (what === "merge") { const r = await post<{ merged?: string[] }>(`${at}/merge`, {}); setNote(`Merged into the folder: ${count(r.merged?.length || 0, "file")}.`); onChanged(); }
      else { await post(`${at}/discard`, {}); onChanged(); }
    } catch (e) { setNote((e as Error).message); }
    setDoing("");
  };
  return (
    <div className={`pj-own-bar${ended ? " ended" : ""}`}>
      <GitBranch />
      <span className="pj-own-what">{ended === "merged" ? "Its copy was merged into the folder" : ended === "discarded" ? "Its copy was thrown away" : <>Works in its own copy{chat.place.branch && <> (branch <code>{chat.place.branch}</code>)</>}</>}</span>
      {note && <span className="pj-own-note" title={note}>{note}</span>}
      {!ended && <span className="pj-own-acts">
        <button type="button" className="link-btn" disabled={!!doing} title="What this chat changed in its copy, against where it started" onClick={() => act("diff")}>{doing === "diff" ? <LoaderCircle className="spin" /> : <FileDiff />} View changes</button>
        <button type="button" className="link-btn" disabled={!!doing || busy} title={busy ? "It's still working: merge when it's done" : "Bring its changes into the project's folder; the copy is then removed"} onClick={() => act("merge")}>{doing === "merge" ? <LoaderCircle className="spin" /> : <GitMerge />} Merge into the folder</button>
        <button type="button" className="link-btn quiet" disabled={!!doing || busy} title="Throw its changes away: the copy and its branch are removed" onClick={() => act("discard")}><Trash2 /> Discard</button>
      </span>}
      {diff && <Changes title={chat.title} diff={diff} onClose={() => setDiff(null)} />}
    </div>
  );
}

/** A patch (git's unified diff) as its files, each with its lines: kept, added, removed, numbered as in the new file
 *  (removed lines as in the old). */
function filesOf(patch: string) {
  const files: { path: string; rows: { kind: "same" | "add" | "del" | "skip"; text: string; no: string }[] }[] = [];
  let cur: (typeof files)[number] | null = null, o = 0, n = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) { cur = { path: (/ b\/(.+)$/.exec(line)?.[1] || line.slice(11)).trim(), rows: [] }; files.push(cur); continue; }
    if (!cur) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) { o = +hunk[1]; n = +hunk[2]; if (cur.rows.length) cur.rows.push({ kind: "skip", text: hunk[3].trim(), no: "" }); continue; }
    if (/^(---|\+\+\+|index |new file|deleted file|similarity|rename |old mode|new mode|Binary |\\ )/.test(line)) { if (line.startsWith("Binary ")) cur.rows.push({ kind: "skip", text: "Not text: not shown", no: "" }); continue; }
    if (line.startsWith("+")) cur.rows.push({ kind: "add", text: line.slice(1), no: String(n++) });
    else if (line.startsWith("-")) cur.rows.push({ kind: "del", text: line.slice(1), no: String(o++) });
    else if (line.startsWith(" ")) { cur.rows.push({ kind: "same", text: line.slice(1), no: String(n++) }); o++; }
  }
  return files;
}

/** What a chat changed in its copy: every file as a card, like an edit's in the chat. */
function Changes({ title, diff, onClose }: { title: string; diff: Diff; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const files = useMemo(() => filesOf(diff.patch || ""), [diff.patch]);
  const added = diff.files.reduce((n, f) => n + f.added, 0), removed = diff.files.reduce((n, f) => n + f.removed, 0);
  return (
    <dialog ref={dialog} className="dialog wide pj-changes" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-in">
        <div className="dialog-head"><h3>What {title} changed</h3><button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button></div>
        <div className="pj-changes-sum">{diff.files.length ? <>{count(diff.files.length, "file")} <span className="steps-delta"><b className="add">+{added}</b><b className="del">−{removed}</b></span></> : "Nothing is changed in its copy yet."}</div>
        <div className="pj-changes-list">
          {diff.files.map((f) => {
            const rows = files.find((x) => x.path === f.path)?.rows || [];
            return (
              <div key={f.path} className="steps-card steps-diff">
                <div className="steps-card-head"><FileDiff /><span className="steps-card-name">{f.path}</span>
                  <span className="pj-git" data-git={f.git}>{f.git === "A" ? "new" : f.git === "D" ? "removed" : "changed"}</span>
                  <span className="steps-delta">{!!f.added && <b className="add">+{f.added}</b>}{!!f.removed && <b className="del">−{f.removed}</b>}</span></div>
                {rows.length > 0 && (
                  <div className="steps-diff-in"><div className="steps-hunk nums">
                    {rows.slice(0, 600).map((r, i) => (r.kind === "skip"
                      ? <div key={i} className="steps-dl skip"><span className="steps-no" /><span className="steps-sign" /><span>{r.text}</span></div>
                      : <div key={i} className={`steps-dl ${r.kind}`}><span className="steps-no">{r.no}</span><span className="steps-sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span><code>{r.text || " "}</code></div>))}
                    {rows.length > 600 && <div className="steps-dl skip"><span className="steps-no" /><span className="steps-sign" /><span>{count(rows.length - 600, "more line")} not shown</span></div>}
                  </div></div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
