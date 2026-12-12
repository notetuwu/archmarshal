// Source control, in code mode's side bar (the Source control tab, CodeSpace.tsx), as VS Code's Source Control view:
// - At the top, the branch (a click opens the branch picker; beside it what's to pull ↓ and to push ↑) and a ⋯ menu
//   with pull, push, fetch, sync, stash and the branch actions.
// - The message box ("Message"; Ctrl+Enter commits) and the Commit button with its menu (Commit, Commit (Amend),
//   Commit & Push, Commit & Sync). With nothing to commit it offers what's next: "Sync Changes 2↓ 1↑", or "Publish
//   Branch" for a branch the remote doesn't have yet.
// - The files: Merge changes (conflicts), Staged changes and Changes, each folding, with buttons on a row's hover to
//   open the file, throw its changes away (asking first), stage (+) or unstage (−), and the same for the whole group.
//   A click on a row shows what changed. A commit takes what's staged, or every change when nothing is (smart commit).
// - Under them, the history (git-history.tsx): the commit graph, its height dragged at its upper edge and kept.
// - Review changes (ScanEye, in the bar and the commit menu): a model reads what a commit would take and lists what
//   looks wrong, each a way to its line; it can be stopped while it works (server/code/gitdo.ts: review).
// What git does is the server's (server/code/gitdo.ts); what it changes comes back by itself through the folder's
// watcher (gitN), and is read again right after each doing too. What worked is said in a toast, what failed under the
// message box in git's own words.
// Another folder of a project (FolderSection.tsx) shows the same as two parts that fold, under its tree.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive, ArchiveRestore, ArrowDownToLine, ArrowDownUp, ArrowUpFromLine, Check, ChevronDown, ChevronRight, CloudDownload, CloudUpload,
  Ellipsis, FileInput, GitBranch, GitBranchPlus, GitMerge, LoaderCircle, Minus, OctagonX, Pencil, Plus, RefreshCw, ScanEye, Sparkles, Square, Trash2, TriangleAlert, Undo2, X,
} from "lucide-react";
import type { GitCommit, GitState } from "../../shared/code";
import { baseName, dirName, fileKind, kept } from "./files";
import { BranchPicker, type PickMode, type Run } from "./git-branches";
import { GitHistory } from "./git-history";
import { Item, Pop, under, type Place } from "./git-menu";
import { gitDo, gitReview, gitStatus, type GitFile, type GitReview, type GitStatus } from "./git-types";
import { commitWanted, gitPrefs, onGitPrefs } from "./git-prefs";

type Mark = "M" | "A" | "D";
/** How the older parts of the view name a change (what onChange shows). */
const markOf = (x: GitFile["x"]): Mark => (x === "D" ? "D" : x === "A" || x === "U" || x === "R" ? "A" : "M");
const X_TITLE: Record<GitFile["x"], string> = { M: "Changed", A: "Added", D: "Deleted", R: "Moved here", U: "New: git doesn't track it yet", "!": "In conflict: settle it, then stage it" };
const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);
const commits = (n: number) => (n === 1 ? "1 commit" : `${n} commits`);
const BIN = /Windows/.test(navigator.userAgent) ? " (to the Recycle Bin)" : "";
/** As many files of a group are listed at first. */
const MANY = 300;

/** One part that folds: a head to click, and under it a list as high as its upper edge is dragged. */
function Section({ id, title, hint, count, children }: { id: string; title: string; hint?: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(() => kept.get(`code-sec-open:${id}`, false));
  const [h, setH] = useState(() => kept.get(`code-sec-h:${id}`, 170));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget, y0 = e.clientY, h0 = h, room = (el.closest(".cs-side")?.clientHeight || 600) - 220;
    let now = h0;
    el.setPointerCapture(e.pointerId); el.classList.add("on");
    const move = (ev: PointerEvent) => { now = Math.max(60, Math.min(Math.max(60, room), h0 - (ev.clientY - y0))); setH(now); };
    const up = () => { el.classList.remove("on"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); kept.set(`code-sec-h:${id}`, now); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-sec${open ? " open" : ""}`}>
      <div className="cs-sec-grip" onPointerDown={drag} title={open ? "Drag to make this part higher or lower" : undefined} />
      <button type="button" className="cs-sec-head" aria-expanded={open} onClick={() => { setOpen(!open); kept.set(`code-sec-open:${id}`, !open); }}>
        <ChevronRight className={`cs-chev${open ? " open" : ""}`} /><span>{title}</span>{hint && <small>{hint}</small>}{!!count && <b>{count}</b>}
      </button>
      {open && <div className="cs-sec-body" style={{ height: h }}>{children}</div>}
    </div>
  );
}

interface Props {
  root: string; git: GitState | null;
  /** A number that changes whenever git's state did (what's shown is read again). */
  gitN: number;
  /** The file that's open (the history can be its own), if one is. */
  file: string | null;
  /** Shows what changed in a file since the last commit. */
  onChange: (path: string, mark: Mark) => void;
  /** Shows what a commit changed in a file. */
  onCommitFile: (file: string, commit: GitCommit) => void;
  /** Opens a file to edit (a changed file's "open" button; without it there is none). */
  onOpen?: (path: string) => void;
  /** Opens a file at a line (what a review found; without it, the file is opened as `onOpen` does). */
  onOpenAt?: (path: string, line: number) => void;
  /** It has the side bar's Source control tab to itself: the whole view, filling the pane. Without it, the two parts
   *  that fold (another folder of a project, under its tree). */
  pane?: boolean;
  /** A short note for the person (a toast): what was committed, pushed, thrown away. */
  say?: (text: string, ok?: boolean) => void;
  /** The folder's files that are open with changes not saved yet (a commit takes them as they are on disk: said). */
  unsaved?: string[];
}

export function GitPanels({ root, git, gitN, file, onChange, onCommitFile, onOpen, onOpenAt, pane, say, unsaved }: Props) {
  const [st, setSt] = useState<GitStatus | null>(null);
  const [stErr, setStErr] = useState("");
  /** What's under way ("Pushing"…), what failed (git's words), and what worked when there's no toast to say it. */
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const busyNow = useRef(""), at = useRef(root), seq = useRef(0);
  at.current = root;
  const look = useCallback(() => {
    const mine = ++seq.current, from = root;
    gitStatus(from).then((s) => { if (mine === seq.current && at.current === from) { setSt(s); setStErr(""); } })
      .catch((e) => { if (mine === seq.current && at.current === from) setStErr((e as Error).message); });
  }, [root]);
  useEffect(() => { setSt(null); setError(""); setDone(""); }, [root]);
  useEffect(look, [look, gitN, git?.repo]);
  const tell = useCallback((text: string) => { if (say) say(text, true); else setDone(text); }, [say]);

  const run: Run = useCallback(async (what, body, doing, o) => {
    if (busyNow.current) return `${busyNow.current} is under way. Wait for it to finish.`;
    const from = root;
    busyNow.current = doing; setBusy(doing); setError(""); setDone("");
    try {
      const r = await gitDo(from, what, body);
      if (r.said) (at.current === from ? tell : (t: string) => say?.(t, true))(r.said);
      return true;
    } catch (e) {
      const m = (e as Error).message;
      if (!o?.unless?.test(m)) { if (at.current === from) setError(m); else say?.(m); }
      return m;
    } finally { busyNow.current = ""; setBusy(""); if (at.current === from) look(); }
  }, [root, say, tell, look]);

  const top = st?.repo ? <Changes root={root} st={st} look={look} onChange={onChange} onOpen={onOpen} onOpenAt={onOpenAt} run={run} busy={busy} tell={tell} unsaved={unsaved} error={error} setError={setError} done={done} /> : null;
  const history = (o: { open?: boolean; onFold?: () => void }) => st?.repo ? <GitHistory root={root} status={st} gitN={gitN} file={file} onChange={onChange} onCommitFile={onCommitFile} run={run} busy={busy} {...o} /> : null;

  if (!pane) {
    if (!git?.repo || !st?.repo) return null;
    return (
      <>
        <Section id="changes" title="Source control" hint={st.branch || st.head} count={st.staged.length + st.changes.length + st.conflicts.length}><div className="gt gt-in">{top}</div></Section>
        <Section id="timeline" title="History" hint={st.branch || st.head}><div className="gt gt-in">{history({})}</div></Section>
      </>
    );
  }
  if (!git || (git.repo && !st && !stErr)) return <div className="cs-note"><LoaderCircle className="spin" /><span>Asking git about this folder…</span></div>;
  if (!git.repo || (st && !st.repo)) return <div className="gt-none">This folder isn't a git repository, so there are no changes to commit and no history to show. To make it one, run <code>git init</code> in a terminal here.</div>;
  if (!st) return <div className="cs-note warn"><TriangleAlert /><span>{stErr}</span></div>;
  return <Pane root={root} top={top} history={history} />;
}

/** The tab's layout: the changes, then the history, whose upper edge is dragged (its height is kept) and which folds. */
function Pane({ root, top, history }: { root: string; top: ReactNode; history: (o: { open?: boolean; onFold?: () => void }) => ReactNode }) {
  const [open, setOpen] = useState(() => kept.get("code-graph-open", true));
  // A commit asked to be shown (a click on a line's blame note): the history unfolds to show it.
  const wantedN = useRef(0);
  useEffect(() => onGitPrefs(() => { const w = commitWanted(); if (w && w.n !== wantedN.current && w.root === root && Date.now() - w.at < 1000) { wantedN.current = w.n; setOpen(true); kept.set("code-graph-open", true); } }), [root]);
  const [h, setH] = useState(() => kept.get("code-graph-h", 300));
  const box = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget, y0 = e.clientY, h0 = h, room = (box.current?.clientHeight || 600) - 150;
    let now = h0;
    el.setPointerCapture(e.pointerId); el.classList.add("on");
    const move = (ev: PointerEvent) => { now = Math.round(Math.max(90, Math.min(Math.max(90, room), h0 - (ev.clientY - y0)))); setH(now); };
    const up = () => { el.classList.remove("on"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); kept.set("code-graph-h", now); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  return (
    <div className="gt" ref={box}>
      {top}
      <div className={`gt-hist${open ? " open" : ""}`} style={open ? { height: h } : undefined}>
        <div className="gt-grip" onPointerDown={drag} title={open ? "Drag to make the history higher or lower" : undefined}
          onDoubleClick={() => { setH(300); kept.set("code-graph-h", 300); }} />
        {history({ open, onFold: () => { setOpen(!open); kept.set("code-graph-open", !open); } })}
      </div>
    </div>
  );
}

/** The branch, the message and Commit, and the changed files in their groups. */
function Changes({ root, st, look, onChange, onOpen, onOpenAt, run, busy, tell, unsaved, error, setError, done }: {
  root: string; st: GitStatus; look: () => void; onChange: Props["onChange"]; onOpen?: Props["onOpen"]; onOpenAt?: Props["onOpenAt"]; run: Run; busy: string; tell: (t: string) => void;
  unsaved?: string[]; error: string; setError: (t: string) => void; done: string;
}) {
  const [message, setMessage] = useState(() => kept.get(`code-commit-msg:${root}`, ""));
  const [menu, setMenu] = useState<{ at: Place; which: "more" | "commit" } | null>(null);
  const [pick, setPick] = useState<{ at: Place; mode: PickMode } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null), branchBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMessage(kept.get(`code-commit-msg:${root}`, "")); }, [root]);
  // The box is as high as what's written in it, up to a few lines.
  useLayoutEffect(() => { const el = box.current; if (!el) return; el.style.height = "0"; el.style.height = `${Math.min(150, el.scrollHeight + 2)}px`; }, [message]);
  /** The message is being written by the chat's model (the button in the message box); a second click lets go of it. */
  const [writing, setWriting] = useState(false);
  const writingN = useRef(0);
  const writeIt = async () => {
    if (writing) { writingN.current++; setWriting(false); return; }
    const n = ++writingN.current;
    setWriting(true); setError("");
    try {
      const r = await gitDo(root, "message", { model: localStorage.getItem("portal-model") || "" }) as unknown as { message: string };
      if (writingN.current === n) { write(r.message); box.current?.focus(); }
    } catch (e) { if (writingN.current === n) setError(`The message couldn't be written: ${(e as Error).message}`); }
    if (writingN.current === n) setWriting(false);
  };
  const write = (text: string) => { setMessage(text); kept.set(`code-commit-msg:${root}`, text); if (error) setError(""); };
  /** The review of the changes by a model: under way, or what it found (or why it couldn't). */
  const [rev, setRev] = useState<Rev | null>(null);
  const revCtl = useRef<AbortController | null>(null);
  useEffect(() => { revCtl.current?.abort(); revCtl.current = null; setRev(null); }, [root]);
  useEffect(() => () => revCtl.current?.abort(), []);
  const reviewIt = async () => {
    if (rev?.working) { revCtl.current?.abort(); return; }
    const ctl = new AbortController(), staged = st.staged.length > 0;
    revCtl.current = ctl;
    setRev({ working: true, staged });
    try {
      const r = await gitReview(root, gitPrefs().reviewModel, ctl.signal);
      if (revCtl.current === ctl) setRev({ working: false, staged: r.staged, r });
    } catch (e) {
      if (revCtl.current === ctl) setRev(ctl.signal.aborted ? { working: false, staged, stopped: true } : { working: false, staged, error: (e as Error).message });
    }
  };
  const closeReview = () => { revCtl.current?.abort(); revCtl.current = null; setRev(null); };

  const any = st.staged.length + st.changes.length + st.conflicts.length > 0;
  const merging = st.doing === "merge";
  const toCommit = any || merging;
  const hasMsg = !!message.trim() || (merging && !!st.mergeMsg);
  const where = st.branch || (st.head ? `the commit ${st.head}` : "this branch");
  const canPush = !!st.remotes.length && !st.detached && !st.unborn && !!st.branch;
  const syncs = !!st.upstream && !st.gone && (st.ahead > 0 || st.behind > 0);
  const ab = `${st.behind ? `${st.behind}↓` : ""}${st.ahead && st.behind ? " " : ""}${st.ahead ? `${st.ahead}↑` : ""}`;

  const commit = async (how: "commit" | "amend" | "push" | "sync") => {
    if (busy) return;
    const amend = how === "amend";
    if (!amend && !hasMsg) { box.current?.focus(); setError("Write the commit's message first."); return; }
    if (!amend && st.conflicts.length) { setError(`Settle the conflicts first (${files(st.conflicts.length)} under Merge changes), stage each one, then commit.`); return; }
    if (amend && st.upstream && !st.gone && st.ahead === 0 && !confirm(`The last commit is already on ${st.upstream}. Amending it makes a new commit in its place, so this branch and the remote will differ, and pushing it would need a forced push, which this app never does. Amend it anyway?`)) return;
    const ok = await run("commit", { message, amend }, amend ? "Amending" : "Committing");
    if (ok !== true) return;
    write("");
    if (how === "push") await run("push", {}, st.upstream ? "Pushing" : "Publishing");
    if (how === "sync") await run("sync", {}, "Syncing");
  };
  const main = (): { label: string; icon: ReactNode; title: string; go?: () => void } => {
    const spin = <LoaderCircle className="spin" />;
    if (busy) return { label: `${busy}…`, icon: spin, title: `${busy}…` };
    if (toCommit) return {
      label: "Commit", icon: <Check />, go: () => void commit("commit"),
      title: !hasMsg ? "Write the commit's message first (Ctrl+Enter in the box commits)" : st.conflicts.length ? "Settle the conflicts first, and stage them"
        : st.staged.length ? `Commit the ${files(st.staged.length)} staged to ${where} (Ctrl+Enter). Nothing is pushed.`
        : merging && !st.changes.length ? `Commit the merge to ${where} (Ctrl+Enter)` : `Nothing is staged, so every change goes in: commit ${files(st.changes.length)} to ${where} (Ctrl+Enter). Nothing is pushed.`,
    };
    if (syncs) return { label: `Sync Changes ${ab}`, icon: <ArrowDownUp />, go: () => void run("sync", {}, "Syncing"), title: `Sync with ${st.upstream}: ${st.behind ? `pull ${commits(st.behind)}` : ""}${st.behind && st.ahead ? ", then " : ""}${st.ahead ? `push ${commits(st.ahead)}` : ""}. Nothing is ever forced.` };
    if (canPush && !st.upstream) return { label: "Publish Branch", icon: <CloudUpload />, go: () => void run("push", {}, "Publishing"), title: `Publish ${st.branch} to ${st.remotes.includes("origin") ? "origin" : st.remotes[0]}, and have it follow the branch there` };
    return { label: "Commit", icon: <Check />, title: "Nothing changed since the last commit, so there's nothing to commit" };
  };
  const m = main();
  const notSaved = (unsaved || []).filter((p) => [...st.staged, ...st.changes].some((c) => c.path === p));

  const discard = async (list: GitFile[], all: boolean) => {
    const fresh = list.filter((c) => c.x === "U"), one = list.length === 1 ? baseName(list[0].path) : "";
    const staged = list.filter((c) => st.staged.some((s) => s.path === c.path)).length;
    const ask = one
      ? (fresh.length ? `"${one}" is new and git doesn't track it: throwing it away deletes the file${BIN}. Delete it?` : `Throw away what changed in "${one}"${staged ? " since it was staged (the staged version stays)" : ""}? This can't be taken back.`)
      : `Throw away the changes in ${files(list.length)}? This can't be taken back.${fresh.length ? ` ${fresh.length === list.length ? "They're" : `${fresh.length} of them ${fresh.length === 1 ? "is" : "are"}`} new and not tracked, so ${fresh.length === 1 ? "it is" : "they're"} deleted${BIN}.` : ""}${staged ? " What's staged stays." : ""}`;
    if (!confirm(ask)) return;
    const ok = await run("discard", { ...(all ? { all: true } : { paths: list.map((c) => c.path) }), untracked: fresh.map((c) => c.path) }, "Throwing changes away");
    if (ok === true) tell(one ? (fresh.length ? `Deleted "${one}".` : `"${one}" is as it was again.`) : `Threw away the changes in ${files(list.length)}.`);
  };
  const stage = (list: GitFile[] | "all") => run("stage", list === "all" ? { all: true } : { paths: list.map((c) => c.path) }, "Staging");
  const unstage = (list: GitFile[] | "all") => run("unstage", list === "all" ? { all: true } : { paths: list.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])) }, "Unstaging");

  const more = menu?.which === "more", commitMenu = menu?.which === "commit";
  const close = () => setMenu(null);
  const picker = (mode: PickMode, el?: Element | null) => { close(); setPick({ at: el ? under(el) : menu?.at || { x: 40, y: 80 }, mode }); };
  return (
    <>
      <div className="gt-bar">
        <button ref={branchBtn} type="button" className="gt-branch" onClick={(e) => setPick({ at: under(e.currentTarget), mode: "switch" })}
          title={st.detached ? `HEAD is at ${st.head}, on no branch. Click to switch to a branch.` : `On ${st.branch}${st.upstream ? `, following ${st.upstream}${st.gone ? " (gone from the remote)" : ""}` : ", which the remote doesn't have yet"}. Click to switch branches or make one.`}>
          <GitBranch /><span>{st.detached ? `${st.head} (no branch)` : st.branch}</span><ChevronDown className="gt-chev" />
        </button>
        {syncs && <button type="button" className="gt-abtn" disabled={!!busy} onClick={() => void run("sync", {}, "Syncing")} title={`${st.behind ? `${commits(st.behind)} to pull from ${st.upstream}` : ""}${st.behind && st.ahead ? ", " : ""}${st.ahead ? `${commits(st.ahead)} to push` : ""}. Click to sync.`}>{ab}</button>}
        <span className="fill" />
        <button type="button" className={`icon-btn${rev?.working ? " on" : ""}`} disabled={!rev?.working && !any} onClick={() => void reviewIt()}
          title={rev?.working ? "A model is reviewing the changes. Click to stop it." : !any ? "Review changes: there are none to review" : `Review changes: a model reads ${st.staged.length ? "what's staged" : "every change"} before you commit, and lists what looks wrong, each with its line. The model is set in Settings → Code editor → Source control.`}>
          {rev?.working ? <LoaderCircle className="spin" /> : <ScanEye />}
        </button>
        <button type="button" className={`icon-btn${more ? " on" : ""}`} title="More: pull, push, fetch, stash, branches" aria-haspopup="menu" onClick={(e) => setMenu(more ? null : { at: under(e.currentTarget, true), which: "more" })}><Ellipsis /></button>
      </div>
      <div className="gt-top">
        <div className="gt-msg-wrap">
        <textarea ref={box} className="gt-msg" rows={1} value={message} spellCheck placeholder={merging && st.mergeMsg ? st.mergeMsg.split("\n")[0] : "Message"} aria-label="The commit's message"
          title="The commit's message: a short first line, and more under it if it needs explaining. Ctrl+Enter commits."
          readOnly={busy === "Committing" || busy === "Amending"} onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); if (toCommit) void commit("commit"); } }} />
          <button type="button" className={`icon-btn gt-write${writing ? " on" : ""}`} disabled={!writing && (!!busy || !toCommit)} onClick={() => void writeIt()}
            title={writing ? "The chat's model is writing the message. Click to stop waiting for it." : toCommit ? "Write the message from the changes, with the model the chat uses. It replaces what's in the box; you can change it before you commit." : "There is nothing to commit, so no message to write"}>
            {writing ? <LoaderCircle className="spin" /> : <Sparkles />}
          </button>
        </div>
        <div className="gt-split">
          <button type="button" className="btn primary small gt-commit" disabled={!m.go || !!busy || (toCommit && (!hasMsg || st.conflicts.length > 0))} title={m.title} onClick={m.go}>{m.icon}<span>{m.label}</span></button>
          <button type="button" className={`btn primary small gt-commit-more${commitMenu ? " on" : ""}`} disabled={!!busy} aria-haspopup="menu" title="More ways to commit: amend the last commit, commit and push, commit and sync"
            onClick={(e) => setMenu(commitMenu ? null : { at: under(e.currentTarget, true), which: "commit" })}><ChevronDown /></button>
        </div>
        {st.doing && (
          <div className="gt-say warn" role="status"><GitMerge /><span>
            {st.doing === "merge" ? (st.conflicts.length ? `A merge is under way, with conflicts in ${files(st.conflicts.length)}. Settle each one, stage it, then commit.` : "A merge is under way and every conflict is settled: commit to finish it.")
              : `A ${st.doing} is under way. Go on with it in a terminal, or abort it.`}{" "}
            <button type="button" className="link-btn" disabled={!!busy} onClick={() => { if (confirm(`Abort the ${st.doing}? Everything goes back to how it was before it started; what you settled is lost.`)) void run("abort", {}, `Aborting the ${st.doing}`); }}>Abort the {st.doing}</button>
          </span></div>
        )}
        {notSaved.length > 0 && <div className="gt-say"><TriangleAlert /><span>{notSaved.length === 1 ? `"${baseName(notSaved[0])}" has changes that aren't saved` : `${notSaved.length} files have changes that aren't saved`}: a commit takes {notSaved.length === 1 ? "it" : "them"} as saved on disk.</span></div>}
        {error && !(st.doing && /stopped at conflicts/.test(error)) && <div className="gt-say warn" role="alert"><TriangleAlert /><span>{error}</span><button type="button" className="icon-btn gt-x" title="Hide this" onClick={() => setError("")}><X /></button></div>}
        {done && !error && <div className="gt-say" role="status"><Check /><span>{done}</span></div>}
      </div>
      {rev && <Review rev={rev} files={files} onAgain={() => void reviewIt()} onClose={closeReview} onGo={(f) => (onOpenAt ? onOpenAt(f.file, f.line) : onOpen?.(f.file))} />}
      <div className="gt-changes">
        {st.conflicts.length > 0 && <Group id="merge" title="Merge changes" list={st.conflicts} busy={busy} onChange={onChange} onOpen={onOpen}
          tools={<button type="button" className="icon-btn" disabled={!!busy} title="Stage every conflicted file as it is now (marks them settled)" onClick={() => void stage(st.conflicts)}><Plus /></button>}
          acts={(c) => <button type="button" tabIndex={-1} className="icon-btn" disabled={!!busy} title="Stage it as it is now: marks the conflict settled" onClick={() => void stage([c])}><Plus /></button>}
          onKey={(c, k) => { if (k === " ") void stage([c]); }} />}
        {st.staged.length > 0 && <Group id="staged" title="Staged changes" list={st.staged} busy={busy} onChange={onChange} onOpen={onOpen}
          tools={<button type="button" className="icon-btn" disabled={!!busy} title="Unstage all: keep the changes, but out of the next commit" onClick={() => void unstage("all")}><Minus /></button>}
          acts={(c) => <button type="button" tabIndex={-1} className="icon-btn" disabled={!!busy} title="Unstage: keep the change, but out of the next commit (Space)" onClick={() => void unstage([c])}><Minus /></button>}
          onKey={(c, k) => { if (k === " ") void unstage([c]); }} />}
        {st.changes.length > 0 && <Group id="changes" title="Changes" list={st.changes} busy={busy} onChange={onChange} onOpen={onOpen}
          tools={<>
            <button type="button" className="icon-btn" disabled={!!busy} title="Discard all changes (asks first)" onClick={() => void discard(st.changes, true)}><Undo2 /></button>
            <button type="button" className="icon-btn" disabled={!!busy} title="Stage all changes" onClick={() => void stage("all")}><Plus /></button>
          </>}
          acts={(c) => <>
            <button type="button" tabIndex={-1} className="icon-btn" disabled={!!busy} title={c.x === "U" ? "Discard: it's new, so that deletes the file (asks first; Delete does the same)" : "Discard what changed in it (asks first; Delete does the same)"} onClick={() => void discard([c], false)}><Undo2 /></button>
            <button type="button" tabIndex={-1} className="icon-btn" disabled={!!busy} title="Stage: put it in the next commit (Space)" onClick={() => void stage([c])}><Plus /></button>
          </>}
          onKey={(c, k) => { if (k === " ") void stage([c]); else if (k === "Delete") void discard([c], false); }} />}
        {!any && <div className="cs-note"><span>{st.unborn ? "No files yet. Make some, then commit them here." : "Nothing changed since the last commit."}</span></div>}
      </div>

      {menu && more && (
        <Pop at={menu.at} onClose={close} label="More source control">
          <Item icon={ArrowDownToLine} label="Pull" hint={st.behind ? `${st.behind}↓` : ""} disabled={!st.upstream || st.gone || !!busy} title={st.upstream ? `Bring ${st.upstream}'s new commits into ${st.branch}` : "This branch has no upstream to pull from"} onClick={() => { close(); void run("pull", {}, "Pulling"); }} />
          <Item icon={ArrowUpFromLine} label={st.upstream && !st.gone ? "Push" : "Publish branch"} hint={st.ahead ? `${st.ahead}↑` : ""} disabled={!canPush || !!busy} title={!canPush ? (st.remotes.length ? "Not on a branch with a commit" : "This repository has no remote") : st.upstream ? `Send ${st.branch}'s new commits to ${st.upstream}. Never forced.` : `Publish ${st.branch} to the remote`} onClick={() => { close(); void run("push", {}, st.upstream ? "Pushing" : "Publishing"); }} />
          <Item icon={CloudDownload} label="Fetch" disabled={!st.remotes.length || !!busy} title="See what's new on the remotes, changing nothing here" onClick={() => { close(); void run("fetch", {}, "Fetching"); }} />
          <Item icon={ArrowDownUp} label="Sync" disabled={!canPush || !!busy} title="Pull, then push: as VS Code's Sync. Never forced." onClick={() => { close(); void run("sync", {}, "Syncing"); }} />
          <hr />
          <Item icon={Archive} label="Stash changes" disabled={!any || st.unborn || !!busy} title="Put every change (new files too) aside, so the folder is as the last commit has it. Pop the stash to have them back." onClick={() => { close(); void run("stash", { message: message.trim().split("\n")[0] }, "Stashing"); }} />
          <Item icon={ArchiveRestore} label="Pop the latest stash" hint={st.stashes ? String(st.stashes) : ""} disabled={!st.stashes || !!busy} title={st.stashes ? "Bring the changes last stashed back, and drop that stash" : "There's no stash"} onClick={() => { close(); void run("pop", {}, "Popping the stash"); }} />
          <hr />
          <Item icon={GitBranch} label="Switch branch…" disabled={!!busy} onClick={() => picker("switch", branchBtn.current)} />
          <Item icon={GitBranchPlus} label="New branch…" disabled={!!busy || st.unborn} title={st.unborn ? "Commit first: a branch starts from a commit" : `A new branch from ${where}, switched to at once`} onClick={() => picker("name", branchBtn.current)} />
          <Item icon={Pencil} label="Rename this branch…" disabled={!!busy || st.detached} onClick={() => picker("rename", branchBtn.current)} />
          <Item icon={GitMerge} label="Merge a branch into this one…" disabled={!!busy || st.unborn || !!st.doing} onClick={() => picker("merge", branchBtn.current)} />
          <Item icon={Trash2} label="Delete a branch…" disabled={!!busy} title="Delete another local branch (asks first)" onClick={() => picker("delete", branchBtn.current)} />
          {st.doing && <><hr /><Item icon={OctagonX} label={`Abort the ${st.doing}`} disabled={!!busy} onClick={() => { close(); if (confirm(`Abort the ${st.doing}? Everything goes back to how it was before it started.`)) void run("abort", {}, `Aborting the ${st.doing}`); }} /></>}
          <hr />
          <Item icon={RefreshCw} label="Look again" title="Ask git again what changed" onClick={() => { close(); look(); }} />
        </Pop>
      )}
      {menu && commitMenu && (
        <Pop at={menu.at} onClose={close} label="Ways to commit">
          <Item icon={Check} label="Commit" hint="Ctrl+Enter" disabled={!toCommit || !hasMsg} title="Commit what's staged (or every change, when nothing is)" onClick={() => { close(); void commit("commit"); }} />
          <Item icon={Pencil} label="Commit (Amend)" disabled={st.unborn} title="Rewrites the last commit: adds what's staged (or every change) to it, and replaces its message with this one (an empty box keeps its message). Don't amend a commit that's pushed already."
            onClick={() => { close(); void commit("amend"); }} />
          <Item icon={ArrowUpFromLine} label="Commit & Push" disabled={!toCommit || !hasMsg || !canPush} title="Commit, then push the branch (publish it when the remote doesn't have it yet)" onClick={() => { close(); void commit("push"); }} />
          <Item icon={ArrowDownUp} label="Commit & Sync" disabled={!toCommit || !hasMsg || !canPush} title="Commit, then pull and push" onClick={() => { close(); void commit("sync"); }} />
          <hr />
          <Item icon={ScanEye} label={rev?.working ? "Stop the review" : "Review changes"} disabled={!rev?.working && !any} title="A model reads what would be committed and lists what looks wrong, before you commit" onClick={() => { close(); void reviewIt(); }} />
        </Pop>
      )}
      {pick && <BranchPicker root={root} status={st} at={pick.at} mode={pick.mode} onClose={() => setPick(null)} run={run} />}
    </>
  );
}

interface Rev { working: boolean; staged: boolean; r?: GitReview; error?: string; stopped?: boolean }
const SEV = { high: "High", medium: "Medium", low: "Low" };
const SEV_TITLE = { high: "High: it will likely break something or lose data", medium: "Medium: wrong in some cases", low: "Low: worth a second look" };

/** What a review found, under the message box: a head (what was reviewed, with which model; Stop while it works,
 *  Review again and Close after), then a row per finding (how serious, the file and line, what's wrong), each a way to
 *  its line, and notes on what the model wasn't shown. */
function Review({ rev, files, onAgain, onClose, onGo }: { rev: Rev; files: (n: number) => string; onAgain: () => void; onClose: () => void; onGo: (f: { file: string; line: number }) => void }) {
  const { r } = rev, what = rev.staged ? "the staged changes" : "all changes";
  const known = new Set(r?.files || []);
  return (
    <div className="gt-review" role="region" aria-label="Review of the changes">
      <div className="gt-ghead gt-rhead">
        <span className="gt-rtitle">{rev.working ? <LoaderCircle className="spin" /> : <ScanEye />}<span>Review</span></span>
        <small title={r ? `${r.files.length === 1 ? "1 file" : `${r.files.length} files`} reviewed by ${r.model}` : undefined}>{rev.working ? `Reading ${what}…` : r ? `${rev.staged ? "Staged changes" : "All changes"} · ${r.model}` : rev.staged ? "Staged changes" : "All changes"}</small>
        <span className="gt-tools">
          {rev.working
            ? <button type="button" className="icon-btn" title="Stop the review" onClick={onClose}><Square /></button>
            : <button type="button" className="icon-btn" title="Review again: the changes as they are now" onClick={onAgain}><RefreshCw /></button>}
          {!rev.working && <button type="button" className="icon-btn" title="Close the review" onClick={onClose}><X /></button>}
        </span>
        {r?.findings && <b className="gt-count" title={`${r.findings.length === 1 ? "1 finding" : `${r.findings.length} findings`}`}>{r.findings.length}</b>}
      </div>
      <div className="gt-rbody">
        {rev.working && <div className="gt-say"><span>The model reads {what} and looks for what's wrong. This can take a minute.</span></div>}
        {rev.error && <div className="gt-say warn" role="alert"><TriangleAlert /><span>{rev.error}</span></div>}
        {rev.stopped && <div className="gt-say"><span>Stopped.</span></div>}
        {r?.findings?.map((f, i) => {
          const can = known.has(f.file);
          return (
            <div key={i} role="button" tabIndex={can ? 0 : -1} aria-disabled={!can} className={`gt-rf${can ? "" : " off"}`}
              title={can ? `${f.file}${f.line ? `, line ${f.line}` : ""}\nClick to go there.` : `${f.file || "No file named"}: the model named a file that isn't among the changes it was shown.`}
              onClick={() => { if (can) onGo(f); }} onKeyDown={(e) => { if (can && e.key === "Enter") onGo(f); }}>
              <span className={`gt-sev ${f.severity}`} title={SEV_TITLE[f.severity]}>{SEV[f.severity]}</span>
              <span className="gt-rwhere">{baseName(f.file) || "?"}{f.line ? `:${f.line}` : ""}</span>
              <span className="gt-rissue">{f.issue}</span>
            </div>
          );
        })}
        {r?.findings && !r.findings.length && <div className="gt-say"><Check /><span>Nothing worth pointing out in {files(r.files.length)}.</span></div>}
        {r && !r.findings && <>
          <div className="gt-say warn"><TriangleAlert /><span>The model didn't answer in the form asked for, so what it found can't be listed. What it said:</span></div>
          <pre className="gt-rsaid">{r.said || "(nothing)"}</pre>
        </>}
        {r && r.left.length > 0 && <div className="gt-say"><TriangleAlert /><span>The changes were too big to show whole: {files(r.left.length)} {r.left.length === 1 ? "was" : "were"} left out ({r.left.slice(0, 4).map(baseName).join(", ")}{r.left.length > 4 ? ", …" : ""}). Stage fewer files and review again to have {r.left.length === 1 ? "it" : "them"} read.</span></div>}
        {r && !r.left.length && r.cutChars > 0 && <div className="gt-say"><TriangleAlert /><span>A file's changes were too long to show whole: the end of them was left out.</span></div>}
        {r && r.keptAway > 0 && <div className="gt-say"><span>{files(r.keptAway)} {r.keptAway === 1 ? "is" : "are"} kept from the model (the project's settings) and {r.keptAway === 1 ? "wasn't" : "weren't"} shown to it.</span></div>}
      </div>
    </div>
  );
}

/** A group of changed files that folds (Merge changes, Staged changes, Changes): its head with buttons for all of
 *  them, then a row per file with its own buttons on hover. */
function Group({ id, title, list, busy, tools, acts, onKey, onChange, onOpen }: {
  id: string; title: string; list: GitFile[]; busy: string; tools: ReactNode; acts: (c: GitFile) => ReactNode;
  onKey: (c: GitFile, key: string) => void; onChange: Props["onChange"]; onOpen?: Props["onOpen"];
}) {
  const [open, setOpen] = useState(() => kept.get(`code-gt-open:${id}`, true));
  const [shown, setShown] = useState(MANY);
  return (
    <div className="gt-group">
      <div className="gt-ghead">
        <button type="button" className="gt-fold" aria-expanded={open} onClick={() => { setOpen(!open); kept.set(`code-gt-open:${id}`, !open); }} title={open ? "Fold it" : "Show the files"}>
          <ChevronRight className={`cs-chev${open ? " open" : ""}`} /><span>{title}</span>
        </button>
        <span className="gt-acts">{tools}</span>
        <b className="gt-count">{list.length}</b>
      </div>
      {open && list.slice(0, shown).map((c) => {
        const { Icon, tint } = fileKind(baseName(c.path)), gone = c.x === "D";
        return (
          <div key={c.path} role="button" tabIndex={0} className={`cs-row gt-f git-${markOf(c.x)} gt-x-${c.x === "!" ? "c" : c.x}`}
            title={`${c.path}${c.from ? ` (moved from ${c.from})` : ""}\n${X_TITLE[c.x]}. Click (or Enter) to see what changed.`}
            onClick={() => onChange(c.path, markOf(c.x))} onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter") onChange(c.path, markOf(c.x));
              else if ((e.key === " " || e.key === "Delete") && !busy) { e.preventDefault(); onKey(c, e.key); }
              else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const rows = [...(e.currentTarget.closest(".gt-changes")?.querySelectorAll<HTMLElement>(".gt-f") || [])], i = rows.indexOf(e.currentTarget);
                rows[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
              }
            }}>
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(c.path)}</span><small>{dirName(c.path)}</small>
            <span className="gt-acts" onClick={(e) => e.stopPropagation()}>
              {onOpen && !gone && <button type="button" tabIndex={-1} className="icon-btn" title="Open the file" onClick={() => onOpen(c.path)}><FileInput /></button>}
              {acts(c)}
            </span>
            <b className="cs-git" title={X_TITLE[c.x]}>{c.x}</b>
          </div>
        );
      })}
      {open && list.length > shown && <button type="button" className="link-btn cs-older" title="The list is cut short so it stays quick. A commit or a button for the whole group takes every file, listed or not." onClick={() => setShown(list.length)}>Show the other {list.length - shown}</button>}
    </div>
  );
}
