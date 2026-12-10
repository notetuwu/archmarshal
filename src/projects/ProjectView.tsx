// A project: its folder and files at the left (CodeSpace), and at the right its chats, as tabs across the top of the
// chat column, one shown or two side by side. Each chat is a whole chat with its own model and mode; they can work at
// the same time. "+" opens a new chat at once (it's made with its first message). Follow mode follows the chat that
// has the focus. A chat that works in a separate copy of the project says so in one line above it, with the way to
// look at what it changed and to bring that into the project.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Bot, ChevronDown, Columns2, Ellipsis, Files, FolderOpen, LoaderCircle, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import type { CodeAllow } from "../../shared/code";
import type { ProjectSummary } from "../../shared/projects";
import type { Theme } from "../../shared/theme";
import type { AppInfo, ModelList } from "../../shared/types";
import { api, post } from "../api";
import { ChatView } from "../ChatView";
import { CodeSpace, type CodeSpaceProps } from "../code/CodeSpace";
import { count } from "../code/StepsDiff";
import { baseName, callFolder } from "../code/files";
import { helpersOf, RunMark } from "./parts";
import { Projects } from "./runs";

type PChat = ProjectSummary["chats"][number];
type Activity = CodeSpaceProps["activity"];
type Opened = NonNullable<CodeSpaceProps["open"]>;
/** A tab: a chat of the project, or a new one that isn't made yet (`chat` is "" until its first message; `text`: what
 *  its box starts with). */
interface Tab { key: string; chat: string; text?: string }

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

const kept = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } };
const EXAMPLES = ["Look around this folder and tell me what it is and how it's built.", "Find what's most likely to break here, and say why.", "Run the tests and fix what fails."];

/** Closes something that floats on a click anywhere else, or Escape. */
function useAway(open: boolean, close: () => void) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!el.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return el;
}

export function ProjectView({ hidden, project, theme, models, model, apps, show, fresh, onOpenApp, onOpenSettings, onAppChanged, onFront }: Props) {
  const { runs, refresh } = useContext(Projects);
  const chats = project.chats, byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const family = useMemo(() => helpersOf(project), [project]);
  /** The tabs (in their order), the one in front, and the one beside it when two are shown. */
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const was = (kept<string[]>(`portal-pj-tabs:${project.id}`) || []).filter((id) => byId.has(id));
    const first = [...family.own].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return (was.length ? was : first ? [first.id] : []).map((id) => ({ key: id, chat: id }));
  });
  const [front, setFront] = useState<string>(() => kept<string>(`portal-pj-front:${project.id}`) || "");
  const [beside, setBeside] = useState("");
  /** Which of the two shown has the focus: what's clicked in the tabs goes there, and follow mode follows it. */
  const [focus, setFocus] = useState<"front" | "beside">("front");
  const made = useRef(new Set<string>());
  // (A tab whose chat is gone, deleted in the left bar, goes with it.)
  const open = tabs.filter((t) => !t.chat || byId.has(t.chat) || made.current.has(t.chat));
  const inFront = open.find((t) => t.key === front) || open[0], second = open.find((t) => t.key === beside && t !== inFront);
  const focused = focus === "beside" && second ? second : inFront;
  const ids = open.map((t) => t.chat).filter(Boolean).join("|");
  useEffect(() => { localStorage.setItem(`portal-pj-tabs:${project.id}`, JSON.stringify(ids ? ids.split("|") : [])); localStorage.setItem(`portal-pj-front:${project.id}`, JSON.stringify(inFront?.chat || "")); }, [project.id, ids, inFront?.chat]);
  useEffect(() => { onFront(focused?.chat || ""); }, [focused?.chat]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Shows a chat: its tab comes to the front (in the half that has the focus, when two are shown). */
  const bring = useCallback((key: string) => {
    if (focus === "beside" && beside && key !== front) setBeside(key); else { setFront(key); if (key === beside) setBeside(""); }
  }, [focus, beside, front]);
  const openChat = useCallback((id: string) => { setTabs((t) => (t.some((x) => x.chat === id) ? t : [...t, { key: id, chat: id }])); bring(tabsNow.current.find((x) => x.chat === id)?.key || id); }, [bring]);
  const tabsNow = useRef(tabs);
  tabsNow.current = tabs;
  const shown = useRef(show?.n || 0);
  useEffect(() => { if (show && show.n !== shown.current) { shown.current = show.n; openChat(show.chat); } }, [show, openChat]);
  /** "+": a new chat, there at once. It's made (and listed) with its first message. */
  const drafts = useRef(0);
  const add = useCallback((text?: string) => {
    const empty = tabsNow.current.find((t) => !t.chat && !text);
    const key = empty?.key || `new-${++drafts.current}`;
    if (!empty) setTabs((t) => [...t, { key, chat: "", ...(text ? { text } : {}) }]);
    setFront(key); setFocus("front"); if (key === beside) setBeside("");
  }, [beside]);
  const asked = useRef(fresh || 0);
  useEffect(() => { if (fresh && fresh !== asked.current) { asked.current = fresh; add(); } }, [fresh, add]);
  const close = (key: string) => {
    const at = open.findIndex((t) => t.key === key), rest = open.filter((t) => t.key !== key);
    setTabs(rest);
    if (key === second?.key) { setBeside(""); setFocus("front"); }
    if (key === inFront?.key) { setFront(second?.key || rest[Math.min(at, rest.length - 1)]?.key || ""); if (second) { setBeside(""); setFocus("front"); } }
  };
  const split = () => {
    if (second) { setBeside(""); setFocus("front"); return; }
    const other = open.find((t) => t !== inFront);
    if (other) { setBeside(other.key); setFocus("beside"); }
    else { const c = [...family.own].sort((a, b) => b.updatedAt - a.updatedAt).find((x) => x.id !== inFront?.chat); if (c) { setTabs((t) => [...t, { key: c.id, chat: c.id }]); setBeside(c.id); setFocus("beside"); } }
  };

  // What a new chat of the project starts with (its model and mode), when the project says.
  const [defaults, setDefaults] = useState<{ model: string; allow: CodeAllow } | null>(null);
  useEffect(() => { api<{ defaults?: { model: string; allow: CodeAllow } }>(`/api/projects/${project.id}`).then((p) => setDefaults(p.defaults || null)).catch(() => {}); }, [project.id]);
  // Each chat has its own model: the one it was started with, until another is picked for it here.
  const [picked, setPicked] = useState<Record<string, string>>(() => kept<Record<string, string>>(`portal-pj-models:${project.id}`) || {});
  const able = (m?: string) => !!m && models.models.some((x) => x.id === m);
  const modelOf = (t: Tab) => [picked[t.key], t.chat ? byId.get(t.chat)?.model : defaults?.model, model].find(able) || model;
  const pick = (key: string, m: string) => setPicked((p) => { const next = { ...p, [key]: m }; localStorage.setItem(`portal-pj-models:${project.id}`, JSON.stringify(next)); return next; });

  // What each chat does to a file, and which file it wants shown: the folder's place gets the focused chat's.
  const [acts, setActs] = useState<Record<string, Activity>>({});
  const [opened, setOpened] = useState<Opened | null>(null);
  const opens = useRef(0);
  const tell = useMemo(() => new Map<string, { onActivity: (a: Activity) => void; onOpen: (o: Opened) => void }>(), []);
  const told = (key: string) => {
    if (!tell.has(key)) tell.set(key, { onActivity: (a) => setActs((now) => (now[key] === a ? now : { ...now, [key]: a })), onOpen: (o) => setOpened({ ...o, n: ++opens.current }) });
    return tell.get(key)!;
  };
  const working = (id?: string) => { const s = id ? runs[id]?.state : undefined; return s === "working" || s === "waiting"; };
  const apartOf = (c?: PChat) => !!c && c.place.kind === "worktree" && !c.place.ended;
  const here = focused?.chat ? byId.get(focused.chat) : undefined;
  // (A separate copy is a folder named by a number: it's shown as the project's.)
  for (const c of project.chats) if (apartOf(c)) callFolder(c.place.path, `${baseName(project.folder)} (copy)`);
  const folder = apartOf(here) ? here!.place.path : project.folder;
  const othersBusy = chats.some((c) => runs[c.id]?.state === "working");

  /** A new chat is made, with its first message: in the folder, or in a separate copy. */
  const create = (key: string) => async (place: "folder" | "worktree", m: string, allow?: CodeAllow) => {
    const r = await post<{ chatId: string }>(`/api/projects/${project.id}/chats`, { model: m, place, ...(allow ? { allow } : {}) });
    made.current.add(r.chatId);
    setTabs((t) => t.map((x) => (x.key === key ? { ...x, chat: r.chatId } : x)));
    refresh();
    return r.chatId;
  };

  const [more, setMore] = useState(false), moreEl = useAway(more, () => setMore(false));
  const [helpers, setHelpers] = useState<{ key: string; x: number } | null>(null), helpersEl = useAway(!!helpers, () => setHelpers(null));
  const helped = helpers && open.find((t) => t.key === helpers.key), helping = helped?.chat ? family.of.get(helped.chat) || [] : [];
  const titleOf = (t: Tab) => (t.chat && byId.get(t.chat)?.title) || "New chat";
  const column = (t: Tab) => {
    const c = t.chat ? byId.get(t.chat) : undefined, isShown = t === inFront || t === second, own = apartOf(c);
    return (
      <div key={t.key} className={`pj-chat${second && focused === t ? " focus" : ""}${t === second ? " beside" : ""}`} hidden={!isShown} style={{ order: t === second ? 2 : 1 }}
        onPointerDownCapture={() => setFocus(t === second ? "beside" : "front")} onFocusCapture={() => setFocus(t === second ? "beside" : "front")}>
        {c && c.place.kind === "worktree" && <Apart project={project.id} chat={c} busy={working(c.id)} onChanged={refresh} />}
        <ChatView hidden={hidden || !isShown} chatId={t.key === t.chat ? t.chat : null} theme={theme} models={models} model={modelOf(t)} onModel={(m) => pick(t.key, m)} apps={apps} run={t.chat ? runs[t.chat] : undefined}
          project={{ id: project.id, name: project.name, folder: own ? c!.place.path : project.folder, ...told(t.key), allow: defaults?.allow, text: t.text,
            ...(t.key !== t.chat ? { create: create(t.key), apart: othersBusy ? "Another chat of this project is working right now." : undefined } : {}) }}
          onChat={() => {}} onChanged={refresh} onOpenApp={onOpenApp} onOpenSettings={onOpenSettings} onAppChanged={onAppChanged} />
      </div>
    );
  };

  return (
    <div className="pj steps-space" hidden={hidden}>
      <CodeSpace folder={folder} onFolder={() => {}} locked activity={(focused && acts[focused.key]) || null} open={opened} busy={working(focused?.chat)}>
        <div className="pj-col">
          <div className="pj-tabs">
            <div className="pj-tabs-list" role="tablist" aria-label={`The chats of ${project.name}`}>
              {open.map((t) => {
                const on = t === inFront || t === second, mine = t.chat ? family.of.get(t.chat) || [] : [];
                return (
                  <div key={t.key} role="tab" tabIndex={0} aria-selected={on} className={`pj-tab${on ? " on" : ""}${second && t === focused ? " focus" : ""}`} title={titleOf(t)}
                    ref={(el) => { if (el && t === focused) el.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
                    onClick={() => bring(t.key)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); bring(t.key); } }} onAuxClick={(e) => { if (e.button === 1) close(t.key); }}>
                    <RunMark run={t.chat ? runs[t.chat] : undefined} />
                    <span className="pj-tab-name">{titleOf(t)}</span>
                    {mine.length > 0 && (
                      <button type="button" className={`pj-tab-helpers${mine.some((h) => runs[h.id]?.state === "waiting") ? " waits" : ""}`} aria-haspopup="menu" title={`The ${count(mine.length, "chat")} this chat started to help it`}
                        onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(), box = e.currentTarget.closest(".pj-tabs")!.getBoundingClientRect(); setHelpers(helpers?.key === t.key ? null : { key: t.key, x: Math.max(4, Math.min(r.left - box.left - 20, box.width - 290)) }); }}><Bot /> {mine.length}</button>
                    )}
                    <button type="button" className="icon-btn pj-tab-x" title="Close this tab (the chat stays in the project, in the left bar)" onClick={(e) => { e.stopPropagation(); close(t.key); }}><X /></button>
                  </div>
                );
              })}
              <button type="button" className="icon-btn pj-add" title="New chat in this project" onClick={() => add()}><Plus /></button>
            </div>
            {helpers && helping.length > 0 && (
              <div ref={helpersEl} className="menu down pj-pop" role="menu" style={{ left: helpers.x }}>
                <div className="menu-head"><span>Helpers</span><small>chats this chat started</small></div>
                {helping.map((h) => <button type="button" key={h.id} role="menuitem" className="menu-item" onClick={() => { setHelpers(null); openChat(h.id); }}><RunMark run={runs[h.id]} /><span className="grow">{h.title || "New chat"}</span></button>)}
              </div>
            )}
            <div className="menu-wrap" ref={moreEl}>
              <button type="button" className={`icon-btn${more ? " on" : ""}`} title="All chats of this project" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((m) => !m)}><ChevronDown /></button>
              {more && (
                <div className="menu down pj-pop right" role="menu">
                  <div className="menu-head"><span>{project.name}</span><small>{count(chats.length, "chat")}</small></div>
                  <div className="menu-list">
                    {[...chats].sort((a, b) => b.updatedAt - a.updatedAt).map((c) => (
                      <button type="button" key={c.id} role="menuitem" className={`menu-item${c.id === focused?.chat ? " on" : ""}`} onClick={() => { setMore(false); openChat(c.id); }}>
                        <RunMark run={runs[c.id]} /><span className="grow">{c.title || "New chat"}</span>{family.top(c.id) !== c.id && <span className="cap">helper</span>}
                      </button>
                    ))}
                    {!chats.length && <div className="menu-empty">No chat yet.</div>}
                  </div>
                </div>
              )}
            </div>
            <button type="button" className={`icon-btn${second ? " on" : ""}`} disabled={open.length < 2 && chats.length < 2} title={second ? "Show one chat again" : "Show two chats side by side"} onClick={split}><Columns2 /></button>
          </div>
          <div className={`pj-chats${second ? " split" : ""}`}>
            {open.map(column)}
            {!inFront && (
              <div className="pj-none">
                <FolderOpen />
                <h3>{project.name}</h3>
                <p className="muted" title={project.folder}>{chats.length ? "Pick one of this project's chats in the left bar, or start another." : "Start a chat in this project. Several can work in it at the same time."}</p>
                <button type="button" className="btn primary" onClick={() => add()}><Plus /> New chat</button>
                <div className="pj-asks">{EXAMPLES.map((e) => <button type="button" key={e} onClick={() => add(e)}><span>{e}</span><ArrowRight /></button>)}</div>
              </div>
            )}
          </div>
        </div>
      </CodeSpace>
    </div>
  );
}

interface Diff { files: { path: string; git: "M" | "A" | "D"; added: number; removed: number }[]; patch: string }

/** Above a chat that works in a separate copy of the project: one line that says so and how much it changed, with
 *  the way to look at that and to bring it into the project. Once it's brought over, the line says so until the
 *  project is opened again. */
function Apart({ project, chat, busy, onChanged }: { project: string; chat: PChat; busy: boolean; onChanged: () => void }) {
  const at = `/api/projects/${project}/chats/${chat.id}`, ended = chat.place.ended;
  const [diff, setDiff] = useState<Diff | null>(null);
  const [review, setReview] = useState(false);
  const [doing, setDoing] = useState<"" | "merge" | "discard">("");
  const [note, setNote] = useState<{ text: string; files?: string[] } | null>(null);
  const [menu, setMenu] = useState(false), menuEl = useAway(menu, () => setMenu(false));
  /** It was brought over (or thrown away) while this view was open: said until the project is opened again. */
  const [just, setJust] = useState("");
  // What it changed, read when it's shown and again whenever it stops working.
  const read = useCallback(() => { if (!ended) api<Diff>(`${at}/diff`).then(setDiff, () => setDiff(null)); }, [at, ended]);
  useEffect(() => { read(); }, [busy, read]);
  const bring = async () => {
    if (doing) return;
    setDoing("merge"); setNote(null);
    try {
      const res = await fetch(`${at}/merge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }), r = await res.json().catch(() => null);
      if (res.ok) { setJust("merged"); setReview(false); onChanged(); }
      else setNote(r?.conflicts?.length ? { text: "These files were also changed in the project meanwhile, so nothing was brought over. Ask the chat to redo its changes to them on the latest version, then try again.", files: r.conflicts } : { text: r?.error || "It couldn't be brought into the project." });
    } catch (e) { setNote({ text: (e as Error).message }); }
    setDoing("");
  };
  const discard = async () => {
    setMenu(false);
    if (doing || !confirm(`Throw away everything "${chat.title}" changed in its separate copy? The copy is removed. This can't be undone.`)) return;
    setDoing("discard"); setNote(null);
    try { await post(`${at}/discard`, {}); setJust("discarded"); setReview(false); onChanged(); } catch (e) { setNote({ text: (e as Error).message }); }
    setDoing("");
  };
  if (ended && !just) return null;
  if (ended || just) return <div className="pj-apart done"><Files /><span className="pj-apart-what">{(just || ended) === "merged" ? "Brought into the project" : "Its separate copy was thrown away"}</span></div>;
  const n = diff?.files.length || 0;
  return (
    <div className={`pj-apart${note ? " warn" : ""}`}>
      <div className="pj-apart-line">
        <Files />
        <span className="pj-apart-what" title="This chat works on its own copy of the project, so it can't disturb other chats. Bring its changes into the project when it's done.">
          Working in a separate copy{diff && <> · {n ? `${count(n, "file")} changed` : "nothing changed yet"}</>}
        </span>
        <button type="button" className="btn small" disabled={!n} title="Look at what this chat changed" onClick={() => setReview(true)}>Review changes</button>
        <button type="button" className="btn small primary" disabled={!n || busy || !!doing} title={busy ? "It's still working: bring its changes over when it's done" : "Its changes go into the project's folder, and the separate copy is removed"} onClick={bring}>
          {doing === "merge" && <LoaderCircle className="spin" />} Bring into the project
        </button>
        <div className="menu-wrap" ref={menuEl}>
          <button type="button" className="icon-btn" title="More" aria-haspopup="menu" onClick={() => setMenu((m) => !m)}><Ellipsis /></button>
          {menu && <div className="menu down pj-pop right" role="menu"><button type="button" role="menuitem" className="menu-item" disabled={busy} onClick={discard}><Trash2 /><span className="grow">Discard its changes…</span></button></div>}
        </div>
      </div>
      {note && <div className="pj-apart-note"><TriangleAlert /><span>{note.text}{note.files && <> {note.files.map((f) => <code key={f}>{f}</code>)}</>}</span><button type="button" className="icon-btn" title="Close" onClick={() => setNote(null)}><X /></button></div>}
      {review && diff && <Changes title={chat.title} diff={diff} busy={busy || !!doing} onBring={bring} onDiscard={discard} onClose={() => setReview(false)} />}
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

/** What a chat changed in its separate copy: every file as a card, like an edit's in the chat; and what to do with it. */
function Changes({ title, diff, busy, onBring, onDiscard, onClose }: { title: string; diff: Diff; busy: boolean; onBring: () => void; onDiscard: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const files = useMemo(() => filesOf(diff.patch || ""), [diff.patch]);
  const added = diff.files.reduce((n, f) => n + f.added, 0), removed = diff.files.reduce((n, f) => n + f.removed, 0);
  return (
    <dialog ref={dialog} className="dialog wide pj-changes" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-in">
        <div className="dialog-head"><h3>What {title} changed</h3><button type="button" className="icon-btn" title="Close" onClick={onClose}><X /></button></div>
        <div className="pj-changes-sum">{count(diff.files.length, "file")} <span className="steps-delta"><b className="add">+{added}</b><b className="del">−{removed}</b></span> · in its separate copy, not in the project yet</div>
        <div className="pj-changes-list">
          {diff.files.map((f) => {
            const rows = files.find((x) => x.path === f.path)?.rows || [];
            return (
              <div key={f.path} className="steps-card steps-diff">
                <div className="steps-card-head"><Files /><span className="steps-card-name">{f.path}</span>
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
        <div className="dialog-foot">
          <button type="button" className="btn pj-discard" disabled={busy} title="Throw its changes away: the separate copy is removed" onClick={onDiscard}><Trash2 /> Discard</button>
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn primary" disabled={busy} title="Its changes go into the project's folder, and the separate copy is removed" onClick={onBring}>Bring into the project</button>
        </div>
      </div>
    </dialog>
  );
}
