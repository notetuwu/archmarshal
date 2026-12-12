// A project's home, the Overview tab: what someone with several chats in one folder wants on arriving. Where was I
// (the chats and files opened last), what needs me (the chats that wait, failed or were cut off, first in the list),
// what happened since (a line that counts what finished meanwhile, and a dot on each chat that did). Its head names the
// project (renamed in place), its folders, the branch and what changed since the last commit, and how many chats work
// right now; the message box that starts a new chat stands under it (ChatView's), and under that the rest. It reads in
// a narrow tile (one column) and a wide one (cards side by side); the tab scrolls by itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Columns2, FileDiff, FileText, Folder, FolderKanban, GitBranch, LoaderCircle, Lock, Pencil, Search, Trash2, TriangleAlert, X } from "lucide-react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import type { GitState } from "../../shared/code";
import type { LoopState } from "../../shared/loop";
import type { ModelList } from "../../shared/types";
import { api } from "../api";
import { baseName, folderName, getGit, kept } from "../code/files";
import { loopLine } from "../loop/loop";
import { helpersOf, RunMark, shortAgo } from "./parts";
import { RenameField } from "./Rename";

type PChat = ProjectSummary["chats"][number];
type Family = ReturnType<typeof helpersOf>;

/** "just now", "5 min ago", "3 h ago", "on Tue", "on 3 Dec". */
export function agoWords(at?: number) {
  if (!at) return "";
  const s = shortAgo(at);
  return s === "now" ? "just now" : /^\d+m$/.test(s) ? `${s.slice(0, -1)} min ago` : /^\d+h$/.test(s) ? `${s.slice(0, -1)} h ago` : `on ${s}`;
}

/** Where a chat stands, in a word and a class: what it does, what it needs, or how it ended. */
function standing(c: PChat, run: ChatRun | undefined, loop: LoopState | undefined, unseen: boolean) {
  const s = run?.state || "idle", doing = loop ? loopLine(loop) : s !== "idle" ? run?.doing : "";
  if (s === "working") return { kind: "working", word: "Working", doing };
  if (s === "waiting") return { kind: "waiting", word: "Waits for you", doing };
  if (s === "error") return { kind: "error", word: "Stopped with an error", doing };
  if (c.last?.cut) return { kind: "cut", word: "Cut off", doing: "" };
  if (unseen) return { kind: "new", word: "Done, not seen yet", doing: "" };
  if (!c.last) return { kind: "empty", word: "Not started", doing: "" };
  return { kind: "done", word: "Done", doing: "" };
}
/** Whether a chat wants the person: it waits, failed, or was cut off (itself, or a chat it started). */
const needsYou = (kinds: string[]) => kinds.some((k) => k === "waiting" || k === "error" || k === "cut");

export interface HomeProps {
  project: ProjectSummary;
  runs: Record<string, ChatRun>; loops: Record<string, LoopState>; models: ModelList; family: Family;
  /** When each chat was last in sight, and when the person last left the page (what's new is counted from these). */
  opened: Record<string, number>; left?: number;
  /** The chats in sight in a tile now. */
  inSight: Set<string>;
  /** The files opened last in the project's folder, the last one first. */
  files: { path: string; at: number }[];
  /** Whether the Overview is in sight (the branch and changes are read again when it comes back). */
  shown: boolean;
  onOpen: (chat: string) => void; onBeside: (chat: string) => void; onOpenFile: (path: string) => void;
  onRename: (chat: string, title: string) => void; onDelete: (chat: string) => Promise<void>; onRenameProject: (name: string) => void;
}

/** The head: the project's name, then a line of facts (its folders, the branch and what changed, what works now) and
 *  a line of what happened since the person was last here. `lines`: the project's folders and what's kept from the
 *  model, with the ways to change them. */
export function OverviewHead({ project, runs, opened, left, shown, folders, hide, note, onAddFolder, onDropFolder, onKept, onRenameProject }: Pick<HomeProps, "project" | "runs" | "opened" | "left" | "shown" | "onRenameProject"> & {
  folders: { path: string; name?: string }[]; hide: string[]; note: string; onAddFolder: () => void; onDropFolder: (path: string) => void; onKept: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [git, setGit] = useState<GitState | null>(null);
  const working = project.chats.filter((c) => runs[c.id]?.state === "working").length;
  const waiting = project.chats.filter((c) => runs[c.id]?.state === "waiting").length;
  // (Read when it's shown, and again when a chat stops working: it may have changed files.)
  useEffect(() => { if (shown) getGit(project.folder).then(setGit, () => setGit(null)); }, [project.folder, shown, working]);
  const changed = git?.changes.length || 0;
  // What happened since the person was last here: chats that finished, or stopped to wait for them, meanwhile.
  const since = useMemo(() => {
    if (!left) return null;
    let done = 0, failed = 0;
    for (const c of project.chats) {
      const r = runs[c.id];
      if (!r || r.since <= Math.max(left, opened[c.id] || 0)) continue;
      if (r.state === "idle") done++; else if (r.state === "error") failed++;
    }
    return done || failed ? { done, failed } : null;
  }, [project.chats, runs, left, opened]);
  return (
    <div className="pj-ov-head">
      <div className="pj-ov-title">
        <FolderKanban />
        {naming ? <RenameField title={project.name} onDone={(n) => { setNaming(false); if (n) onRenameProject(n); }} />
          : <h1 title={`${project.name}\nDouble-click to rename the project`} onDoubleClick={() => setNaming(true)}>{project.name}</h1>}
        {!naming && <button type="button" className="icon-btn pj-ov-rename" title="Rename the project" onClick={() => setNaming(true)}><Pencil /></button>}
      </div>
      <div className="pj-ov-facts">
        <span className="pj-ov-fact" title={`${project.folder}\nThe project's main folder`}><Folder /><span>{folderName(project.folder)}</span></span>
        {folders.map((f) => (
          <span key={f.path} className="pj-ov-fact" title={`${f.path}\nAnother folder of the project`}><Folder /><span>{f.name || folderName(f.path)}</span>
            <button type="button" className="pj-line-x" title="Take this folder out of the project (nothing in it is deleted)" onClick={() => onDropFolder(f.path)}><X /></button></span>
        ))}
        <button type="button" className="link-btn" title="Another folder the project's chats can read and change (a library it uses, a client's copy)" onClick={onAddFolder}>Add a folder</button>
        {git?.repo && <span className="pj-ov-fact" title={`The folder's branch: ${git.branch}`}><GitBranch /><span>{git.branch || "no branch"}</span></span>}
        {git?.repo && <span className={`pj-ov-fact${changed ? "" : " quiet"}`} title={changed ? git.changes.slice(0, 12).map((c) => `${c.git} ${c.path}`).join("\n") + (changed > 12 ? `\n… and ${changed - 12} more` : "") : "Nothing changed since the last commit"}>
          <FileDiff /><span>{changed ? `${changed} ${changed === 1 ? "file" : "files"} changed` : "Nothing changed"}</span></span>}
        {git && !git.repo && <span className="pj-ov-fact quiet" title="The folder isn't a git repository: chats can't work in a copy of their own"><GitBranch /><span>Not a git repository</span></span>}
        {working > 0 && <span className="pj-ov-fact working" title="Chats of this project working right now"><LoaderCircle className="spin" /><span>{working} working</span></span>}
        {waiting > 0 && <span className="pj-ov-fact waiting" title="Chats of this project waiting for you"><span className="row-mark waiting"><i /></span><span>{waiting} {waiting === 1 ? "waits" : "wait"} for you</span></span>}
        <span className="pj-ov-fact quiet" title="Which files the model can't read or change"><Lock /><span>{hide.length ? "Some files kept from the model" : "No file kept from the model"}</span>
          <button type="button" className="link-btn" title="See and change which files the model can't read or change" onClick={onKept}>Change</button></span>
      </div>
      {since && <p className="pj-ov-since">Since you were last here ({agoWords(left)}): {[since.done && `${since.done} ${since.done === 1 ? "chat" : "chats"} finished`, since.failed && `${since.failed} stopped with an error`].filter(Boolean).join(", ")}.</p>}
      {note && <p className="pj-ov-note"><TriangleAlert /><span>{note}</span></p>}
    </div>
  );
}

type Sort = "opened" | "active" | "name";
const SORTS: [Sort, string, string][] = [["opened", "Last opened", "The chats you opened last first"], ["active", "Last active", "The chats that did something last first"], ["name", "Name", "By name, A to Z"]];
/** How many of the rest are listed before "Show all"; how many chats and files "Pick up" shows. */
const REST = 8, CARDS = 4, FILES = 8;

/** Under the message box: where you left off, then all the chats by what they need. */
export function Overview({ project, runs, loops, models, family, opened, left, inSight, files, onOpen, onBeside, onOpenFile, onRename, onDelete }: HomeProps) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(() => { const s = kept.get<string>("portal-pj-sort", "active"); return SORTS.some(([k]) => k === s) ? (s as Sort) : "active"; });
  const [sorting, setSorting] = useState(false);
  const sortEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sorting) return;
    const away = (e: Event) => { if (!sortEl.current?.contains(e.target as Node)) setSorting(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setSorting(false); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [sorting]);
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState("");
  const [trouble, setTrouble] = useState("");

  const modelName = (id?: string) => (id ? models.models.find((m) => m.id === id)?.name || id : "");
  const unseen = (c: PChat) => { const r = runs[c.id], seen = opened[c.id] ?? left; return !!r && r.state === "idle" && !!seen && r.since > seen && !inSight.has(c.id); };
  const st = (c: PChat) => standing(c, runs[c.id], loops[c.id], unseen(c));
  const activeAt = (c: PChat) => Math.max(c.updatedAt, runs[c.id]?.state && runs[c.id].state !== "idle" ? runs[c.id].since : 0);
  const order = (a: PChat, b: PChat) => sort === "name" ? (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" })
    : sort === "opened" ? (opened[b.id] || 0) - (opened[a.id] || 0) || activeAt(b) - activeAt(a) : activeAt(b) - activeAt(a);

  if (!project.chats.length) return (
    <div className="pj-ov">
      <p className="pj-ov-empty">No chat in this project yet. Say above what should be done, and the first one starts. Several can work here at the same time, each in its own tab.</p>
      {files.length > 0 && <Files files={files} onOpenFile={onOpenFile} />}
    </div>
  );

  // Pick up where you left off: the chats opened last (helpers too: one may have been opened on its own).
  const recent = project.chats.filter((c) => opened[c.id]).sort((a, b) => opened[b.id] - opened[a.id]).slice(0, CARDS);
  // All the chats, found and sorted, grouped by what they need.
  const q = query.trim().toLowerCase();
  const hit = (c: PChat) => !q || (c.title || "New chat").toLowerCase().includes(q) || !!c.last?.text.toLowerCase().includes(q);
  const shownOwn = family.own.filter((c) => hit(c) || (family.of.get(c.id) || []).some(hit)).sort(order);
  const kindsOf = (c: PChat) => [c, ...(family.of.get(c.id) || [])].map((x) => st(x).kind);
  const groups: [id: string, name: string, list: PChat[]][] = [
    ["needs", "Needs you", shownOwn.filter((c) => needsYou(kindsOf(c)))],
    ["working", "Working", shownOwn.filter((c) => !needsYou(kindsOf(c)) && kindsOf(c).includes("working"))],
    ["rest", "The rest", shownOwn.filter((c) => !needsYou(kindsOf(c)) && !kindsOf(c).includes("working"))],
  ];
  const sortName = SORTS.find(([k]) => k === sort)![1];
  const del = async (c: PChat) => {
    if (!confirm(`Delete "${c.title || "New chat"}" for good, with its data${c.place.kind === "worktree" && !c.place.ended ? ", its separate copy and the work in it" : ""}?`)) return;
    setTrouble("");
    try { await onDelete(c.id); } catch (e) { setTrouble(`It wasn't deleted: ${(e as Error).message}`); }
  };

  /** One line of a chat: where it stands, its title, its last message (or what it does), when, and its actions. */
  const row = (c: PChat, helper?: boolean) => {
    const s = st(c), busy = s.kind === "working" || s.kind === "waiting", apart = c.place.kind === "worktree" && !c.place.ended;
    const line = s.doing || (c.last ? `${c.last.from === "user" ? "You: " : c.last.from === "chat" ? "From a chat: " : ""}${c.last.text}` : "");
    const at = sort === "opened" && opened[c.id] ? opened[c.id] : activeAt(c), renaming = naming === c.id;
    // (While it's renamed the line is no button: the field is in it.)
    const Line = renaming ? "div" : "button";
    return (
      <div key={c.id} className={`pj-ov-line${helper ? " helper" : ""}${renaming ? " naming" : ""}`}>
        <Line {...(renaming ? {} : { type: "button" as const, onClick: () => onOpen(c.id), title: `${c.title || "New chat"}: open it${helper ? "\nA chat that another chat started to help it" : ""}` })} className="pj-over-chat">
          <RunMark run={runs[c.id]} unread={s.kind === "new"} />
          <span className="pj-over-main">
            {renaming ? <RenameField title={c.title || "New chat"} onDone={(n) => { setNaming(""); if (n) onRename(c.id, n); }} /> : <b>{c.title || "New chat"}</b>}
            {!helper && <small>
              {s.kind !== "done" && <span className={`pj-ov-state ${s.kind}`}>{s.word}</span>}
              {line && <span className="pj-ov-said" title={c.last?.text}>{line}</span>}
              {!line && c.model && <span>{modelName(c.model)}</span>}
              {apart && <span>in a separate copy</span>}
            </small>}
          </span>
          <span className="row-time" title={sort === "opened" && opened[c.id] ? `You last had it open ${agoWords(opened[c.id])}` : `It last did something ${agoWords(activeAt(c))}`}>{inSight.has(c.id) ? "open" : shortAgo(at)}</span>
        </Line>
        {!renaming && <span className="pj-ov-acts">
          <button type="button" className="icon-btn" title="Open it beside the others (a tile of its own, at the right)" onClick={() => onBeside(c.id)}><Columns2 /></button>
          <button type="button" className="icon-btn" title="Rename" onClick={() => setNaming(c.id)}><Pencil /></button>
          <button type="button" className="icon-btn" disabled={busy} title={busy ? "It's at work: stop it first" : "Delete this chat for good"} onClick={() => del(c)}><Trash2 /></button>
        </span>}
      </div>
    );
  };

  return (
    <div className="pj-ov">
      <section className="pj-ov-sec" aria-label="Pick up where you left off">
        <h2>Pick up where you left off</h2>
        {recent.length ? (
          <div className="pj-ov-cards">
            {recent.map((c) => {
              const s = st(c), here = inSight.has(c.id);
              return (
                <button key={c.id} type="button" className={`pj-ov-card ${s.kind}`} onClick={() => onOpen(c.id)} title={`${c.title || "New chat"}: ${here ? "it's open: bring it to the front" : "open it where it was"}`}>
                  <span className="pj-ov-card-top"><RunMark run={runs[c.id]} unread={s.kind === "new"} /><b>{c.title || "New chat"}</b></span>
                  <span className="pj-ov-card-said">{s.doing ? <i>{s.doing}</i> : c.last ? <>{c.last.from === "user" ? <i>You: </i> : c.last.from === "chat" ? <i>From a chat: </i> : null}{c.last.text || "(nothing said yet)"}</> : <i>Nothing said yet.</i>}</span>
                  <span className="pj-ov-card-foot">
                    <span className={`pj-ov-state ${s.kind}`} title={s.doing || undefined}>{s.word}</span>
                    {c.model && <span title="Its model">{modelName(c.model)}</span>}
                    <span title={here ? "In a tile now" : `You last had it open ${agoWords(opened[c.id])}`}>{here ? "open now" : `opened ${agoWords(opened[c.id])}`}</span>
                    <span title={`It last did something ${agoWords(activeAt(c))}`}>active {agoWords(activeAt(c))}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : <p className="pj-ov-empty small">Nothing opened yet. The chats you open come here, the last one first, so you can go back to them.</p>}
        <Files files={files} onOpenFile={onOpenFile} />
      </section>

      <section className="pj-ov-sec" aria-label="All the chats">
        <div className="pj-ov-bar">
          <h2>All chats <span>{project.chats.length}</span></h2>
          <label className="pj-ov-find" title="Find a chat by its name or what it said last">
            <Search /><input value={query} placeholder="Find a chat" spellCheck={false} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } }} />
            {query && <button type="button" className="icon-btn" title="Clear" onClick={() => setQuery("")}><X /></button>}
          </label>
          <div className="menu-wrap pj-ov-sort" ref={sortEl}>
            <button type="button" className={`btn small${sorting ? " open" : ""}`} aria-haspopup="menu" aria-expanded={sorting} title="How the chats are sorted" onClick={() => setSorting((o) => !o)}><span>{sortName}</span><ChevronDown /></button>
            {sorting && (
              <div className="menu down pj-pop right" role="menu">
                <div className="menu-head"><span>Sort by</span></div>
                {SORTS.map(([k, name, why]) => (
                  <button key={k} type="button" role="menuitemradio" aria-checked={sort === k} className={`menu-item${sort === k ? " on" : ""}`} title={why} onClick={() => { setSort(k); kept.set("portal-pj-sort", k); setSorting(false); }}>
                    <span className="grow">{name}</span>{sort === k && <Check className="tick" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {trouble && <p className="pj-ov-note"><TriangleAlert /><span>{trouble}</span></p>}
        {!shownOwn.length && <p className="pj-ov-empty small">No chat's name or last message has “{query.trim()}” in it.</p>}
        {groups.map(([id, name, list]) => {
          if (!list.length) return null;
          const top = id === "rest" && !all && !q ? list.slice(0, REST) : list;
          return (
            <div key={id} className={`pj-ov-group ${id}`}>
              <h3>{name}<span>{list.length}</span></h3>
              {top.map((c) => {
                const helpers = (family.of.get(c.id) || []).filter((h) => !q || hit(h) || hit(c));
                return (
                  <div key={c.id} className="pj-over-row">
                    {row(c)}
                    {helpers.length > 0 && <div className="pj-ov-helpers" aria-label="The chats this chat started to help it">{helpers.map((h) => row(h, true))}</div>}
                  </div>
                );
              })}
              {top.length < list.length && <button type="button" className="link-btn pj-over-more" onClick={() => setAll(true)}>Show all {list.length}</button>}
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** The files opened last: a click opens one. */
function Files({ files, onOpenFile }: { files: { path: string; at: number }[]; onOpenFile: (path: string) => void }) {
  if (!files.length) return <p className="pj-ov-empty small">No file opened yet in this project.</p>;
  return (
    <div className="pj-ov-files" aria-label="The files opened last">
      {files.slice(0, FILES).map((f) => {
        const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
        return (
          <button key={f.path} type="button" className="pj-ov-file" title={`${f.path}\nOpened ${agoWords(f.at)}. Open it`} onClick={() => onOpenFile(f.path)}>
            <FileText /><span className="pj-ov-file-name">{baseName(f.path)}</span>{dir && <span className="pj-ov-file-dir">{dir}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Deletes a chat for good (its data, its copy). */
export const deleteChat = (id: string) => api(`/api/chats/${id}`, { method: "DELETE" });
