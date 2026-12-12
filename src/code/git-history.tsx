// The history at the foot of the Source control tab, as VS Code's Graph: every commit of the repository (or of the
// branch you're on and its upstream) with its lanes drawn, the branches and tags on it as chips, and which commits are
// still to push (outgoing) or to pull (incoming). Pages of commits are read as the list is scrolled. A commit unfolds
// to its files (a click on one shows what the commit changed in it); pointing at one shows its whole message; a right
// click (or its ⋯) offers copying, a branch from it, checking it out and reverting it. A switch in the head shows the
// open file's own history instead (the timeline), as it was before. A commit asked for elsewhere (a click on a line's
// blame note, ../git-prefs.ts: showCommit) is found in the graph, scrolled to and unfolded.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine, ArrowUpFromLine, ChevronRight, CloudDownload, Copy, Crosshair, Ellipsis, FileClock, GitBranch,
  GitBranchPlus, GitCommitHorizontal, GitFork, LoaderCircle, LogIn, PencilLine, RefreshCw, Tag, Undo2,
} from "lucide-react";
import type { GitCommit, GitLog } from "../../shared/code";
import { ago } from "../api";
import { baseName, dirName, fileKind, getLog, kept } from "./files";
import { BranchPicker, type PickMode, type Run } from "./git-branches";
import { freshLanes, layout, type Lanes, type Row } from "./git-graph";
import { Item, Pop, under, type Place } from "./git-menu";
import { gitFiles, gitGraph, type GitCommitFiles, type GitStatus, type GraphCommit } from "./git-types";
import { commitWanted, onGitPrefs } from "./git-prefs";

type Mark = "M" | "A" | "D";
/** A row's height and a lane's width, in pixels: the lines of one row meet those of the next. */
const H = 24, LW = 11, MAX_LANES = 14;
const PAGE = 150;

export interface HistoryProps {
  root: string; status: GitStatus; gitN: number; file: string | null;
  onChange: (path: string, mark: Mark) => void;
  onCommitFile: (file: string, commit: GitCommit) => void;
  run: Run;
  /** What's under way (the head's buttons wait for it). */
  busy: string;
  /** Folded (only the head shows), and folding it; absent: it doesn't fold. */
  open?: boolean; onFold?: () => void;
}

const lx = (col: number) => col * LW + LW / 2 + 2;
/** The lines of one row, and its dot. */
function Lines({ row, incoming, outgoing }: { row: Row; incoming: boolean; outgoing: boolean }) {
  const lanes = Math.min(row.width, MAX_LANES), w = lanes * LW + 4, m = H / 2, x = lx(row.col);
  const path = (a: number, b: number): string => {
    if (a === -1) { // from the dot down into a lane
      const xb = lx(b);
      if (xb === x) return `M${x} ${m}V${H}`;
      const r = Math.min(Math.abs(xb - x), m), s = Math.sign(xb - x);
      return `M${x} ${m}H${xb - s * r}Q${xb} ${m} ${xb} ${m + r}V${H}`;
    }
    const xa = lx(a);
    if (b === -1) { // from a lane above into the dot
      if (xa === x) return `M${x} 0V${m}`;
      const r = Math.min(Math.abs(xa - x), m), s = Math.sign(x - xa);
      return `M${xa} 0V${m - r}Q${xa} ${m} ${xa + s * r} ${m}H${x}`;
    }
    const xb = lx(b);
    return xa === xb ? `M${xa} 0V${H}` : `M${xa} 0C${xa} ${m} ${xb} ${m} ${xb} ${H}`;
  };
  return (
    <svg className="gt-lanes" width={w} height={H} aria-hidden="true">
      {row.segs.map((s, i) => <path key={i} d={path(s.a, s.b)} style={{ stroke: `var(--gl${s.c})` }} />)}
      {row.c.head
        ? <circle className="gt-dot head" cx={x} cy={m} r={4.6} style={{ stroke: `var(--gl${row.color})` }} />
        : <circle className={`gt-dot${incoming ? " in" : ""}`} cx={x} cy={m} r={incoming ? 3.6 : outgoing ? 4 : 3.4} style={{ [incoming ? "stroke" : "fill"]: `var(--gl${row.color})` }} />}
    </svg>
  );
}
/** The lanes that go on past a row (under an unfolded commit, beside its files). */
function Through({ row }: { row: Row }) {
  const w = Math.min(row.width, MAX_LANES) * LW + 4;
  return <svg className="gt-lanes" width={w} height={H} aria-hidden="true">{row.below.filter((b) => b.col < MAX_LANES).map((b) => <path key={b.col} d={`M${lx(b.col)} 0V${H}`} style={{ stroke: `var(--gl${b.c})` }} />)}</svg>;
}

function Chips({ c, upstream, all }: { c: GraphCommit; upstream: string; all?: boolean }) {
  if (!c.refs.length) return null;
  // (In a row, two at most and a count of the rest, so the subject keeps its room; pointing at the row shows them all.)
  const shown = all || c.refs.length <= 2 ? c.refs : c.refs.slice(0, 1), rest = c.refs.length - shown.length;
  return (
    <span className="gt-refs">
      {shown.map((r) => (
        <span key={r.kind + r.name} className={`gt-ref ${r.kind}${r.kind === "remote" && r.name === upstream ? " up" : ""}`}
          title={r.kind === "head" ? (r.name === "HEAD" ? "HEAD is here, on no branch" : `${r.name}: the branch you're on (HEAD)`) : r.kind === "tag" ? `The tag ${r.name}` : r.kind === "remote" ? `${r.name}: the remote's branch, as last fetched${r.name === upstream ? " (the one this branch pulls from and pushes to)" : ""}` : `The branch ${r.name}`}>
          {r.kind === "tag" ? <Tag /> : r.kind === "head" ? <GitBranch /> : null}<span>{r.name}</span>
        </span>
      ))}
      {rest > 0 && <span className="gt-ref more" title={c.refs.slice(1).map((r) => r.name).join("\n")}>+{rest}</span>}
    </span>
  );
}

export function GitHistory(p: HistoryProps) {
  const { root, status, file, busy, run } = p;
  const [all, setAll] = useState(() => kept.get("code-graph-all", true));
  const [own, setOwn] = useState(() => kept.get("code-graph-file", false));
  const fileMode = own && !!file;
  const locate = useRef<(() => void) | null>(null), again = useRef<(() => void) | null>(null);
  // A commit asked to be shown: the repository's graph, not the file's timeline.
  const wantedN = useRef(0);
  useEffect(() => onGitPrefs(() => { const w = commitWanted(); if (w && w.n !== wantedN.current && w.root === root && Date.now() - w.at < 1000) { wantedN.current = w.n; setOwn(false); } }), [root]);
  const head = (
    <div className={`gt-head gt-hhead${p.onFold ? " folds" : ""}`}>
      {p.onFold
        ? <button type="button" className="gt-fold" aria-expanded={p.open} onClick={p.onFold} title={p.open ? "Fold the history away" : "Show the history"}><ChevronRight className={`cs-chev${p.open ? " open" : ""}`} /><span>{fileMode ? "Timeline" : "Graph"}</span></button>
        : <span>{fileMode ? "Timeline" : "Graph"}</span>}
      <small title={fileMode ? file! : all ? "Every branch and tag" : `${status.branch || "HEAD"}${status.upstream ? ` and ${status.upstream}` : ""}`}>{fileMode ? baseName(file!) : all ? "all branches" : status.branch || "HEAD"}</small>
      <span className="gt-tools">
        {!fileMode && <button type="button" className={`icon-btn${all ? " on" : ""}`} onClick={() => { setAll(!all); kept.set("code-graph-all", !all); }}
          title={all ? "Showing every branch and tag. Click to show only the branch you're on (and its upstream)." : "Showing only the branch you're on (and its upstream). Click to show every branch and tag."}><GitFork /></button>}
        {!fileMode && <button type="button" className="icon-btn" onClick={() => locate.current?.()} title="Go to the commit you're on (HEAD)"><Crosshair /></button>}
        <button type="button" className="icon-btn" disabled={!!busy || !status.remotes.length} onClick={() => run("fetch", {}, "Fetching")} title={status.remotes.length ? "Fetch: see what's new on the remote, changing nothing here" : "No remote to fetch from"}>{busy === "Fetching" ? <LoaderCircle className="spin" /> : <CloudDownload />}</button>
        <button type="button" className="icon-btn" disabled={!!busy || !status.upstream} onClick={() => run("pull", {}, "Pulling")} title={status.upstream ? `Pull: bring ${status.upstream}'s new commits into ${status.branch}${status.behind ? ` (${status.behind} to pull)` : ""}` : "This branch has no upstream to pull from"}>{busy === "Pulling" ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}</button>
        <button type="button" className="icon-btn" disabled={!!busy || !status.remotes.length || status.detached || status.unborn} onClick={() => run("push", {}, status.upstream ? "Pushing" : "Publishing")} title={!status.upstream ? `Publish ${status.branch || "the branch"} to the remote` : `Push: send ${status.branch}'s new commits to ${status.upstream}${status.ahead ? ` (${status.ahead} to push)` : ""}. Never forced.`}>{busy === "Pushing" || busy === "Publishing" ? <LoaderCircle className="spin" /> : <ArrowUpFromLine />}</button>
        <button type="button" className="icon-btn" onClick={() => again.current?.()} title="Read the history again"><RefreshCw /></button>
        <button type="button" className={`icon-btn${fileMode ? " on" : ""}`} disabled={!file} onClick={() => { setOwn(!own); kept.set("code-graph-file", !own); }}
          title={!file ? "Open a file to see its own history here" : fileMode ? "Showing this file's history. Click for the repository's." : `Show this file's history (${baseName(file)}) instead of the repository's`}><FileClock /></button>
      </span>
    </div>
  );
  return (
    <>
      {head}
      {p.open !== false && (
        <div className="gt-log">
          {fileMode
            ? <Timeline root={root} file={file!} gitN={p.gitN} changed={file ? [...status.changes, ...status.staged].find((c) => c.path === file)?.x : undefined} onChange={p.onChange} onCommitFile={p.onCommitFile} again={again} />
            : <Graph {...p} all={all} locate={locate} again={again} />}
        </div>
      )}
    </>
  );
}

function Graph({ root, status, onCommitFile, run, all, locate, again }: HistoryProps & { all: boolean; locate: React.MutableRefObject<(() => void) | null>; again: React.MutableRefObject<(() => void) | null> }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [reading, setReading] = useState(false);
  const [flow, setFlow] = useState<{ in: Set<string>; out: Set<string> }>({ in: new Set(), out: new Set() });
  const [open, setOpen] = useState("");
  const [info, setInfo] = useState<GitCommitFiles | null>(null);
  const [menu, setMenu] = useState<{ at: Place; c: GraphCommit } | null>(null);
  const [pick, setPick] = useState<{ at: Place; mode: PickMode; from?: { ref: string; label: string } } | null>(null);
  const [card, setCard] = useState<{ c: GraphCommit; x: number; y: number } | null>(null);
  const [flash, setFlash] = useState("");
  const lanes = useRef<Lanes>(freshLanes()), seq = useRef(0), list = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);
  const st = useRef({ rows, more, reading }); st.current = { rows, more, reading };
  const hoverT = useRef(0);

  /** Reads the history from the start (a new folder, the other branches' switch, a branch or tag moved). */
  const load = useCallback(() => {
    const mine = ++seq.current;
    setError(""); setReading(true);
    gitGraph(root, all, 0, PAGE).then((g) => {
      if (mine !== seq.current) return;
      const l = layout(g.commits, freshLanes());
      lanes.current = l.lanes;
      setRows(l.rows); setMore(g.more); setFlow({ in: new Set(g.incoming || []), out: new Set(g.outgoing || []) });
    }).catch((e) => { if (mine === seq.current) { setRows(null); setError((e as Error).message); } }).finally(() => { if (mine === seq.current) setReading(false); });
  }, [root, all]);
  useEffect(() => { setRows(null); setOpen(""); setInfo(null); }, [root, all]);
  useEffect(load, [load, status.sig]);
  again.current = load;

  /** The next page, after what's there. */
  const older = useCallback(async () => {
    const { rows: have, more: m, reading: r } = st.current;
    if (!have || !m || r) return false;
    const mine = seq.current;
    setReading(true);
    try {
      const g = await gitGraph(root, all, have.length, PAGE);
      if (mine !== seq.current) return false;
      const l = layout(g.commits, lanes.current);
      lanes.current = l.lanes;
      st.current = { rows: [...have, ...l.rows], more: g.more, reading: false };
      setRows(st.current.rows); setMore(g.more);
      return true;
    } catch { return false; } finally { if (mine === seq.current) setReading(false); }
  }, [root, all]);
  // Read on as the end of the list comes into view.
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) void older(); }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [older, rows, more]);

  locate.current = async () => {
    for (let n = 0; n < 40; n++) {
      const i = st.current.rows?.findIndex((r) => r.c.head) ?? -1;
      if (i >= 0) {
        const id = st.current.rows![i].c.id;
        requestAnimationFrame(() => { list.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "center" }); });
        setFlash(id); window.setTimeout(() => setFlash((f) => (f === id ? "" : f)), 1600);
        return;
      }
      if (!(await older())) return;
    }
  };

  const unfold = (c: GraphCommit, keep = false) => {
    if (open === c.id) { if (!keep) setOpen(""); return; }
    setOpen(c.id); setInfo(null);
    gitFiles(root, c.id).then((i) => setInfo((was) => (was?.id === c.id ? was : i))).catch(() => setOpen(""));
  };
  /** Goes to a commit asked for (read on page by page until it's there), unfolds it and points at it. */
  const goTo = useRef<(id: string) => Promise<boolean>>(async () => false);
  goTo.current = async (id: string) => {
    for (let n = 0; n < 40; n++) {
      const row = st.current.rows?.find((r) => r.c.id === id);
      if (row) {
        unfold(row.c, true);
        requestAnimationFrame(() => requestAnimationFrame(() => { list.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "center" }); }));
        setFlash(id); window.setTimeout(() => setFlash((f) => (f === id ? "" : f)), 1600);
        return true;
      }
      if (!st.current.rows || !(await older())) return false;
    }
    return false;
  };
  const wantedNow = useCallback(() => {
    const w = commitWanted();
    if (!w || w.done || w.root !== root || Date.now() - w.at > 5000 || !st.current.rows) return;
    w.done = true;
    void goTo.current(w.id);
  }, [root]);
  useEffect(() => onGitPrefs(wantedNow), [wantedNow]);
  // (Asked before the history was read, or while it was folded: as soon as it's there.)
  useEffect(() => { if (rows) wantedNow(); }, [rows, wantedNow]);
  const asCommit = (c: GraphCommit): GitCommit => ({ id: c.id, short: c.id.slice(0, 7), subject: c.subject, author: c.author, at: c.at });
  const copy = (text: string) => { navigator.clipboard?.writeText(text).catch(() => { /* not allowed */ }); };
  const point = (c: GraphCommit, el: HTMLElement) => {
    clearTimeout(hoverT.current);
    hoverT.current = window.setTimeout(() => { const r = el.getBoundingClientRect(); setCard({ c, x: r.left + 24, y: r.bottom + 2 }); }, 650);
  };
  const leave = () => { clearTimeout(hoverT.current); setCard(null); };
  useEffect(() => () => clearTimeout(hoverT.current), []);

  if (error) return <div className="cs-note warn"><span>{error}</span></div>;
  if (!rows) return <div className="cs-note"><LoaderCircle className="spin" /><span>Reading the history…</span></div>;
  if (!rows.length) return <div className="cs-note"><span>{status.unborn ? "No commits yet. The first one you make shows here." : "No commits to show."}</span></div>;
  const items: ReactNode[] = [];
  for (const row of rows) {
    const c = row.c, isIn = flow.in.has(c.id), isOut = flow.out.has(c.id), on = open === c.id;
    items.push(
      <div key={c.id} data-id={c.id} role="button" tabIndex={0} aria-expanded={on}
        className={`gt-c${on ? " on" : ""}${flash === c.id ? " flash" : ""}${isIn ? " in" : ""}${c.head ? " head" : ""}`}
        onClick={() => unfold(c)} onMouseEnter={(e) => point(c, e.currentTarget)} onMouseLeave={leave}
        onContextMenu={(e) => { e.preventDefault(); leave(); setMenu({ at: { x: e.clientX, y: e.clientY }, c }); }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); unfold(c); }
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const all = [...(list.current?.querySelectorAll<HTMLElement>(".gt-c") || [])], i = all.indexOf(e.currentTarget); all[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus(); }
          else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); setMenu({ at: under(e.currentTarget), c }); }
        }}>
        <Lines row={row} incoming={isIn} outgoing={isOut} />
        <span className="gt-subj">{c.subject || "(no message)"}</span>
        <Chips c={c} upstream={status.upstream} />
        {(isIn || isOut) && <span className={`gt-flow ${isIn ? "in" : "out"}`} title={isIn ? `Incoming: on ${status.upstream}, not pulled yet` : `Outgoing: not pushed to ${status.upstream} yet`}>{isIn ? <ArrowDownToLine /> : <ArrowUpFromLine />}</span>}
        <small>{c.author} · {ago(c.at)}</small>
        <button type="button" tabIndex={-1} className="icon-btn gt-more" title="More: copy, a branch from here, check out, revert" onClick={(e) => { e.stopPropagation(); leave(); setMenu({ at: under(e.currentTarget, true), c }); }}><Ellipsis /></button>
      </div>,
    );
    if (on) {
      if (info?.id === c.id) {
        for (const ch of info.changes) {
          const { Icon, tint } = fileKind(baseName(ch.path));
          items.push(
            <div key={`${c.id}:${ch.path}`} role="button" tabIndex={0} className={`gt-c gt-cf git-${ch.git}`} title={`${ch.path}\nClick to see what this commit changed in it.`}
              onClick={() => onCommitFile(ch.path, asCommit(c))} onKeyDown={(e) => { if (e.key === "Enter") onCommitFile(ch.path, asCommit(c)); }}>
              <Through row={row} /><Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(ch.path)}</span><small>{dirName(ch.path)}</small><b className="cs-git">{ch.git}</b>
            </div>,
          );
        }
        if (!info.changes.length) items.push(<div key={`${c.id}:none`} className="gt-c gt-cf note"><Through row={row} /><span className="cs-label">{info.merge ? "The merge brought no change to this folder." : "No file of this folder changed."}</span></div>);
      } else items.push(<div key={`${c.id}:wait`} className="gt-c gt-cf note"><Through row={row} /><LoaderCircle className="cs-ico spin" /><span className="cs-label">Reading…</span></div>);
    }
  }
  const m = menu?.c;
  const branchesHere = m ? m.refs.filter((r) => (r.kind === "branch" || (r.kind === "head" && r.name !== "HEAD"))) : [];
  return (
    <div className="gt-graph" ref={list} onScroll={leave}>
      {items}
      <div ref={end} className="gt-end">{more ? (reading ? <><LoaderCircle className="spin" /> Reading older commits…</> : <button type="button" className="link-btn" onClick={() => void older()}>Show older ones</button>) : null}</div>
      {menu && m && (
        <Pop at={menu.at} onClose={() => setMenu(null)} label="What to do with this commit">
          <Item icon={Copy} label="Copy the hash" hint={m.id.slice(0, 7)} title={m.id} onClick={() => { setMenu(null); copy(m.id); }} />
          <Item icon={Copy} label="Copy the message" onClick={() => { setMenu(null); copy(m.body ? `${m.subject}\n\n${m.body}` : m.subject); }} />
          <hr />
          <Item icon={GitBranchPlus} label="New branch from here…" title="Make a branch that starts at this commit, and switch to it" onClick={() => { setPick({ at: menu.at, mode: "name", from: { ref: m.id, label: m.id.slice(0, 7) } }); setMenu(null); }} />
          {branchesHere.filter((r) => r.kind !== "head").map((r) => <Item key={r.name} icon={GitBranch} label={`Switch to ${r.name}`} onClick={() => { setMenu(null); void run("checkout", { branch: r.name }, `Switching to ${r.name}`); }} />)}
          <Item icon={LogIn} label="Check it out" disabled={m.head} title={m.head ? "You're on this commit already" : "Put the folder at this commit, on no branch (a detached HEAD). Switch back to a branch to go on working there."}
            onClick={() => { setMenu(null); void run("checkout", { commit: m.id }, "Checking out the commit"); }} />
          <hr />
          <Item icon={Undo2} label="Revert this commit…" title="Make a new commit that takes back what this one changed (nothing is rewritten)"
            onClick={() => { setMenu(null); if (confirm(`Revert "${m.subject}" (${m.id.slice(0, 7)})? A new commit on ${status.branch || "HEAD"} will take back what it changed.${m.parents.length > 1 ? " It's a merge: what it brought in from its second parent is what's taken back." : ""}`)) void run("revert", { id: m.id }, "Reverting the commit"); }} />
        </Pop>
      )}
      {pick && <BranchPicker root={root} status={status} at={pick.at} mode={pick.mode} from={pick.from} onClose={() => setPick(null)} run={run} />}
      {card && <Card {...card} upstream={status.upstream} incoming={flow.in.has(card.c.id)} outgoing={flow.out.has(card.c.id)} />}
    </div>
  );
}

/** A commit pointed at: its whole message, who and when, its hash and refs. */
function Card({ c, x, y, upstream, incoming, outgoing }: { c: GraphCommit; x: number; y: number; upstream: string; incoming: boolean; outgoing: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const d = el.current;
    if (!d) return;
    const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 6))}px`;
    d.style.top = `${y + h > window.innerHeight - 6 ? Math.max(6, y - h - H - 4) : y}px`;
    d.style.visibility = "visible";
  }, [x, y]);
  return createPortal(
    <div ref={el} className="menu gt-card" role="tooltip" style={{ left: x, top: y, visibility: "hidden" }}>
      <b>{c.subject || "(no message)"}</b>
      {c.body && <p>{c.body}</p>}
      <div className="gt-card-meta"><span>{c.author}{c.email ? ` <${c.email}>` : ""}</span><span>{new Date(c.at).toLocaleString()} ({ago(c.at)})</span><code>{c.id}</code></div>
      {(c.refs.length > 0 || incoming || outgoing) && <div className="gt-card-refs"><Chips c={c} upstream={upstream} all />{incoming && <span className="gt-flow in"><ArrowDownToLine /> to pull</span>}{outgoing && <span className="gt-flow out"><ArrowUpFromLine /> to push</span>}</div>}
    </div>,
    document.body,
  );
}

/** The open file's own history: the commits that changed it (a click shows what one changed in it). */
function Timeline({ root, file, gitN, changed, onChange, onCommitFile, again }: { root: string; file: string; gitN: number; changed?: string; onChange: HistoryProps["onChange"]; onCommitFile: HistoryProps["onCommitFile"]; again: React.MutableRefObject<(() => void) | null> }) {
  const [log, setLog] = useState<GitLog | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [n, setN] = useState(0);
  const seq = useRef(0);
  again.current = () => setN((x) => x + 1);
  useEffect(() => {
    const mine = ++seq.current;
    setError("");
    getLog(root, file).then((l) => { if (mine === seq.current) setLog(l); }).catch((e) => { if (mine === seq.current) { setLog(null); setError((e as Error).message); } });
  }, [root, file, gitN, n]);
  useEffect(() => { setLog(null); }, [root, file]);
  const older = () => {
    if (!log || more) return;
    setMore(true);
    const mine = seq.current;
    getLog(root, file, log.commits.length).then((l) => { if (mine === seq.current) setLog({ ...l, commits: [...log.commits, ...l.commits] }); }).catch(() => { /* stays as it is */ }).finally(() => setMore(false));
  };
  const mark: Mark | undefined = changed === "D" ? "D" : changed === "A" || changed === "U" ? "A" : changed ? "M" : undefined;
  if (error) return <div className="cs-note warn"><span>{error}</span></div>;
  if (!log) return <div className="cs-note"><LoaderCircle className="spin" /><span>Reading the history…</span></div>;
  return (
    <>
      {mark && mark !== "D" && (
        <div role="button" tabIndex={0} className="cs-row cs-commit" title="What changed in this file since the last commit" onClick={() => onChange(file, mark)} onKeyDown={(e) => { if (e.key === "Enter") onChange(file, mark); }}>
          <PencilLine className="cs-ico" /><span className="cs-label">Not committed yet</span><small>now</small>
        </div>
      )}
      {!log.commits.length && !mark && <div className="cs-note"><span>No commit has this file yet.</span></div>}
      {log.commits.map((c) => (
        <div key={c.id} role="button" tabIndex={0} className="cs-row cs-commit" title={`${c.subject}\n${c.author}, ${new Date(c.at).toLocaleString()} (${c.short})\nClick to see what it changed in this file.`}
          onClick={() => onCommitFile(file, c)} onKeyDown={(e) => { if (e.key === "Enter") onCommitFile(file, c); }}>
          <GitCommitHorizontal className="cs-ico" /><span className="cs-label">{c.subject || "(no message)"}</span><small>{c.author} · {ago(c.at)}</small>
        </div>
      ))}
      {log.more && <button type="button" className="link-btn cs-older" disabled={more} onClick={older}>{more ? "Reading…" : "Show older ones"}</button>}
    </>
  );
}
