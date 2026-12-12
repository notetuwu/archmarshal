// The side bar's Stats tab: the folder's files and lines of code, counted (server/code/stats.ts does the counting).
// It counts when the tab is first shown and when asked again, and says when it did. Shown: the totals, then a table
// by language (each with its own colour, see stats-langs.ts), by folder, and the biggest files (a click opens one).
// A project with several folders is counted folder by folder and shown as one, with a menu to look at one alone.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, Copy, Lock, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { api } from "../../api";
import { baseName, dirName } from "../files";
import { hueOf } from "./stats-langs";
import type { SideProps } from "./types";

interface Sum { files: number; lines: number; code: number; comment: number; blank: number }
type Named = Sum & { name: string };
/** What the server answers for one folder (server/code/stats.ts). */
interface Counted extends Sum {
  root: string; at: number; took: number; git: boolean;
  binary: number; generated: number; large: number; unread: number; cut?: boolean;
  langs: Named[]; folders: Named[]; biggest: { path: string; lines: number; lang: string }[];
}
interface Progress { state: "idle" | "listing" | "counting"; done?: number; total?: number; at?: string }
type Root = SideProps["roots"][number];

const qs = (root: string) => new URLSearchParams({ root }).toString();
const num = (n: number) => n.toLocaleString("en-US");
const things = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
/** A part of the whole in percent: one decimal while it's small, "<0.1%" for what would round to nothing. */
function share(part: number, whole: number): string {
  if (!whole || !part) return "0%";
  const p = (part / whole) * 100;
  return p < 0.1 ? "<0.1%" : p < 10 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}
/** "14:32" today, "11 Dec, 14:32" otherwise. */
function when(at: number): string {
  const d = new Date(at), time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}
const took = (ms: number) => (ms < 950 ? `${Math.max(0.1, ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
const add = (to: Sum, s: Sum) => { to.files += s.files; to.lines += s.lines; to.code += s.code; to.comment += s.comment; to.blank += s.blank; };
const bySize = (a: Named, b: Named) => b.lines - a.lines || b.files - a.files || a.name.localeCompare(b.name);

/** What the tab shows: one folder's count, or several as one. */
interface Shown extends Sum {
  at: number; took: number; git: boolean; someGit: boolean; binary: number; generated: number; large: number; unread: number; cut: boolean;
  langs: Named[]; folders: Named[]; biggest: { path: string; lines: number; lang: string }[];
  /** What the rows under "By folder" are: the project's folders, or the folders at the top of one. */
  foldersAre: "roots" | "top";
}
function shownOf(roots: Root[], counts: Record<string, Counted>): Shown | null {
  const have = roots.filter((r) => counts[r.path]);
  if (!have.length || have.length < roots.length) return null;
  const out: Shown = { files: 0, lines: 0, code: 0, comment: 0, blank: 0, at: Infinity, took: 0, git: true, someGit: false, binary: 0, generated: 0, large: 0, unread: 0, cut: false, langs: [], folders: [], biggest: [], foldersAre: have.length > 1 ? "roots" : "top" };
  const langs = new Map<string, Named>();
  for (const r of have) {
    const c = counts[r.path];
    add(out, c);
    out.at = Math.min(out.at, c.at); out.took += c.took; out.git &&= c.git; out.someGit ||= c.git; out.cut ||= !!c.cut;
    out.binary += c.binary; out.generated += c.generated; out.large += c.large; out.unread += c.unread;
    for (const l of c.langs) { const had = langs.get(l.name); if (had) add(had, l); else langs.set(l.name, { ...l }); }
    if (have.length > 1) out.folders.push({ name: r.name, files: c.files, lines: c.lines, code: c.code, comment: c.comment, blank: c.blank });
    else out.folders = c.folders;
    out.biggest.push(...c.biggest.map((b) => ({ ...b, path: r.prefix + b.path })));
  }
  out.langs = [...langs.values()].sort(bySize);
  if (have.length > 1) out.folders.sort(bySize);
  out.biggest = out.biggest.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, 25);
  return out;
}

/** The counts as plain text, in columns, for pasting somewhere. */
function asText(title: string, s: Shown): string {
  const table = (head: string, rows: Named[]) => {
    const cells = [[head, "Files", "Lines", "Code", "Comments", "Blank", "Share"], ...rows.map((r) => [r.name || "(files at the top)", num(r.files), num(r.lines), num(r.code), num(r.comment), num(r.blank), share(r.lines, s.lines)])];
    const w = cells[0].map((_, i) => Math.max(...cells.map((c) => c[i].length)));
    return cells.map((c) => c.map((x, i) => (i ? x.padStart(w[i]) : x.padEnd(w[i]))).join("  ").trimEnd()).join("\n");
  };
  const parts = [
    `${title}: files and lines of code, counted ${when(s.at)}`,
    `${things(s.files, "file")}, ${things(s.lines, "line")}: ${num(s.code)} code (${share(s.code, s.lines)}), ${num(s.comment)} comments (${share(s.comment, s.lines)}), ${num(s.blank)} blank (${share(s.blank, s.lines)})`,
    table("Language", s.langs),
    table("Folder", s.folders),
    s.biggest.length ? ["Biggest files", ...s.biggest.map((b) => `${num(b.lines).padStart(num(s.biggest[0].lines).length)}  ${b.path}`)].join("\n") : "",
  ];
  return parts.filter(Boolean).join("\n\n") + "\n";
}

/** Which of the project's folders is looked at: the kit's menu, as the model is picked. */
function RootMenu({ roots, value, onChange }: { roots: Root[]; value: string; onChange: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); wrap.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  const picked = roots.find((r) => r.path === value);
  const entry = (path: string, name: string, title: string) => (
    <button type="button" key={path || "all"} role="option" aria-selected={path === value} className={`menu-item${path === value ? " on" : ""}`} title={title} onClick={() => { onChange(path); setOpen(false); }}>
      <span className="grow">{name}</span>
      {path === value ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
  return (
    <div className="menu-wrap st-pick" ref={wrap}>
      <button type="button" className={`cp-tool model-btn${open ? " open" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        title={picked ? `The counts of ${picked.name} alone. Click to see another folder, or all of them together.` : `The counts of all ${roots.length} folders of the project together. Click to see one alone.`}>
        <span>{picked ? picked.name : "All folders"}</span><ChevronDown />
      </button>
      {open && (
        <div className="menu down" role="listbox">
          <div className="menu-list">
            {entry("", "All folders", "Every folder of the project, counted together")}
            <div className="menu-head"><span>One folder</span><small>{roots.length}</small></div>
            {roots.map((r) => entry(r.path, r.name, r.path))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A table of counts: a name with its bar, files, lines and its share of all lines. */
function Table({ rows, total, colour, what }: { rows: Named[]; total: number; colour: boolean; what: string }) {
  const most = Math.max(1, ...rows.map((r) => r.lines));
  return (
    <div className="st-table" role="table" aria-label={what}>
      <div className="st-row st-cols" role="row"><span role="columnheader">{what}</span><span role="columnheader">Files</span><span role="columnheader">Lines</span><span role="columnheader">Share</span></div>
      {rows.map((r) => {
        const c = colour ? hueOf(r.name) : null;
        const name = r.name || "Files at the top";
        return (
          <div className="st-row" role="row" key={r.name} style={c ? ({ "--st-hue": c.hue, "--st-k": c.strength } as CSSProperties) : undefined}
            title={`${name}: ${things(r.files, "file")}, ${things(r.lines, "line")}\n${num(r.code)} code, ${num(r.comment)} ${r.comment === 1 ? "comment" : "comments"}, ${num(r.blank)} blank\n${share(r.lines, total)} of all lines`}>
            <span className={`st-name${r.name ? "" : " quiet"}`} role="cell">{c && <i className="st-dot" />}<span>{name}</span></span>
            <span className="st-bar" aria-hidden="true"><em style={{ width: `${r.lines ? Math.max(1.5, (r.lines / most) * 100) : 0}%` }} /></span>
            <span className="st-n" role="cell">{num(r.files)}</span>
            <span className="st-n" role="cell">{num(r.lines)}</span>
            <span className="st-n st-share" role="cell">{share(r.lines, total)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** How many rows a table shows before "Show all" (a few more than that are simply shown: no link for three rows). */
const FEW = 12;
const fewOf = <T,>(rows: T[], all: boolean | undefined) => (all || rows.length <= FEW + 3 ? rows : rows.slice(0, FEW));

/** (The code view calls a tab as a plain function, inside its own render: so the tab with its state is a component
 *  of its own below, and this only places it.) */
export function StatsPanel(props: SideProps) {
  return <Stats {...props} />;
}

function Stats({ roots, shown, open, say, changeN, hidden }: SideProps) {
  const [counts, setCounts] = useState<Record<string, Counted>>({});
  const [busy, setBusy] = useState<{ name: string; progress: Progress | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState("");
  const [copied, setCopied] = useState(false);
  const [all, setAll] = useState<Record<string, boolean>>({});
  /** The folders the counts are of (their paths), and the change number they were counted at. */
  const [counted, setCounted] = useState<{ key: string; changeN: number } | null>(null);
  const run = useRef(0), live = useRef({ changeN }), copiedTimer = useRef(0);
  live.current = { changeN };
  const key = roots.map((r) => r.path).join("\n");

  const count = useCallback(async () => {
    const mine = ++run.current, list = roots, startedAt = live.current.changeN;
    setError(null);
    const got: Record<string, Counted> = {};
    try {
      for (const r of list) {
        setBusy({ name: r.name, progress: null });
        // (The count is one request; how far it is gets asked beside it.)
        const timer = window.setInterval(() => {
          api<Progress>(`/api/code/x/stats/progress?${qs(r.path)}`).then((p) => { if (run.current === mine && p.state !== "idle") setBusy({ name: r.name, progress: p }); }).catch(() => { /* the count itself says what's wrong */ });
        }, 400);
        try { got[r.path] = await api<Counted>(`/api/code/x/stats?${qs(r.path)}`); }
        catch (e) { throw new Error(`${list.length > 1 ? `${r.name}: ` : ""}${(e as Error).message || "the server didn't answer."}`); }
        finally { window.clearInterval(timer); }
        if (run.current !== mine) return;
      }
      setCounts(got);
      setCounted({ key: list.map((r) => r.path).join("\n"), changeN: startedAt });
    } catch (e) {
      if (run.current === mine) setError((e as Error).message);
    } finally {
      if (run.current === mine) setBusy(null);
    }
  }, [roots]);

  // Counted when the tab is first shown, and again when the project's folders aren't the ones counted.
  useEffect(() => {
    if (shown && roots.length && !busy && !error && counted?.key !== key) void count();
  }, [shown, key, busy, error, counted, count, roots.length]);
  useEffect(() => () => { run.current++; window.clearTimeout(copiedTimer.current); }, []);
  useEffect(() => { setError(null); }, [key]);
  useEffect(() => { if (view && !roots.some((r) => r.path === view)) setView(""); }, [roots, view]);

  const current = counted?.key === key;
  const seen = useMemo(() => (current ? shownOf(view ? roots.filter((r) => r.path === view) : roots, counts) : null), [current, view, roots, counts]);
  const stale = !!counted && current && counted.changeN !== changeN;
  const title = view ? roots.find((r) => r.path === view)?.name || "" : roots.length > 1 ? "All folders" : roots[0]?.name || "";

  const copy = () => {
    if (!seen) return;
    const done = () => { setCopied(true); window.clearTimeout(copiedTimer.current); copiedTimer.current = window.setTimeout(() => setCopied(false), 1600); };
    const failed = () => say("The counts couldn't be copied: the browser didn't allow it.");
    if (navigator.clipboard) navigator.clipboard.writeText(asText(title, seen)).then(done, failed); else failed();
  };

  const p = busy?.progress;
  const doing = !busy ? "" : !p || p.state === "listing"
    ? `Looking for ${roots.length > 1 ? `${busy.name}'s` : "the"} files…${p?.total ? ` ${num(p.total)} so far` : ""}`
    : `Counting${roots.length > 1 ? ` ${busy.name}` : ""}… ${num(p.done || 0)} of ${things(p.total || 0, "file")}`;
  const langs = seen ? fewOf(seen.langs, all.langs) : [];
  const folders = seen ? fewOf(seen.folders, all.folders) : [];
  const more = (id: string, n: number, what: string) => n > FEW + 3 && (
    <button type="button" className="link-btn st-more" onClick={() => setAll((a) => ({ ...a, [id]: !a[id] }))}>{all[id] ? `Show the ${FEW} biggest` : `Show all ${num(n)} ${what}`}</button>
  );
  const only = seen ? seen.binary + seen.generated + seen.large + seen.unread : 0;

  return (
    <div className="st">
      <div className="st-head">
        {roots.length > 1 ? <RootMenu roots={roots} value={view} onChange={setView} /> : <span className="st-title">Files and lines</span>}
        <span className="st-fill" />
        <button type="button" className="icon-btn" disabled={!seen} title={copied ? "Copied" : "Copy these counts as text (the totals and the tables, in columns), to paste somewhere"} onClick={copy}>{copied ? <Check /> : <Copy />}</button>
        <button type="button" className={`icon-btn${stale && !busy ? " st-stale" : ""}`} disabled={!!busy} onClick={() => void count()}
          title={busy ? "Counting…" : stale ? "Count again: files have changed since the last count" : "Count again (the counts don't follow the files by themselves)"}>
          <RefreshCw />
        </button>
      </div>
      <div className="st-body">
        {busy && (
          <div className="st-doing" role="status">
            <span className="st-doing-what"><LoaderCircle className="spin" /><span>{doing}</span></span>
            {p?.state === "counting" && <span className="st-track"><em style={{ width: `${p.total ? Math.min(100, ((p.done || 0) / p.total) * 100) : 0}%` }} /></span>}
            {p?.at && <small title={p.at}><bdi>{p.at}</bdi></small>}
          </div>
        )}
        {error && !busy && (
          <div className="cs-note warn" role="alert">
            <TriangleAlert /><span>The files couldn't be counted: {error}</span>
            <button type="button" className="btn small" onClick={() => void count()}><RefreshCw /> Try again</button>
          </div>
        )}
        {seen && !seen.files && <div className="empty">There are no files to count in {view || roots.length < 2 ? "this folder" : "these folders"}.</div>}
        {seen && seen.files > 0 && (
          <>
            <div className="st-when">
              Counted at {when(seen.at)}, in {took(seen.took)}{stale ? <>. <button type="button" className="link-btn" disabled={!!busy} onClick={() => void count()}>Files changed since: count again</button></> : "."}
            </div>
            <section className="box st-totals" aria-label="The totals">
              <div className="st-figs">
                <div><b>{num(seen.files)}</b><span>{seen.files === 1 ? "file" : "files"}</span></div>
                <div><b>{num(seen.lines)}</b><span>{seen.lines === 1 ? "line" : "lines"}</span></div>
              </div>
              {seen.lines > 0 && (
                <>
                  <div className="st-split" aria-hidden="true">
                    <em className="code" style={{ flexGrow: seen.code }} /><em className="comment" style={{ flexGrow: seen.comment }} /><em className="blank" style={{ flexGrow: seen.blank }} />
                  </div>
                  <div className="st-kinds">
                    <div title="Lines with code on them"><i className="code" /><span>Code</span><b>{num(seen.code)}</b><small>{share(seen.code, seen.lines)}</small></div>
                    <div title="Lines that are only a comment, or part of one that runs over lines"><i className="comment" /><span>Comments</span><b>{num(seen.comment)}</b><small>{share(seen.comment, seen.lines)}</small></div>
                    <div title="Lines with nothing on them"><i className="blank" /><span>Blank</span><b>{num(seen.blank)}</b><small>{share(seen.blank, seen.lines)}</small></div>
                  </div>
                </>
              )}
            </section>

            {seen.langs.length > 0 && (
              <section aria-label="By language">
                <h2 className="st-label"><span>By language</span><small>{num(seen.langs.length)}</small></h2>
                <Table rows={langs} total={seen.lines} colour what="Language" />
                {more("langs", seen.langs.length, "languages")}
              </section>
            )}
            {seen.folders.length > 0 && (
              <section aria-label="By folder">
                <h2 className="st-label"><span>By folder</span><small>{num(seen.folders.length)}</small></h2>
                <Table rows={folders} total={seen.lines} colour={false} what="Folder" />
                {more("folders", seen.folders.length, "folders")}
              </section>
            )}
            {seen.biggest.length > 0 && (
              <section aria-label="The biggest files">
                <h2 className="st-label"><span>Biggest files</span><small>{num(seen.biggest.length)}</small></h2>
                <div className="st-files">
                  {seen.biggest.map((b) => {
                    const c = hueOf(b.lang), dir = dirName(b.path), locked = hidden?.(b.path);
                    return (
                      <button type="button" className="st-file" key={b.path} style={{ "--st-hue": c.hue, "--st-k": c.strength } as CSSProperties} onClick={() => open(b.path)}
                        title={`Open ${b.path}\n${b.lang}, ${things(b.lines, "line")}${locked ? "\nKept from the model" : ""}`}>
                        <i className="st-dot" />
                        <span className="st-file-name"><b>{baseName(b.path)}</b>{locked && <Lock />}{dir && <small>{dir}</small>}</span>
                        <span className="st-n">{num(b.lines)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="st-foot">
              {only > 0 && (
                <p>
                  {things(only, "file is", "files are")} counted as {only === 1 ? "a file" : "files"} only, without {only === 1 ? "its" : "their"} lines:{" "}
                  {[seen.binary && `${num(seen.binary)} not text (pictures, fonts and the like)`, seen.generated && `${num(seen.generated)} written by a tool (lock files, minified code)`, seen.large && `${num(seen.large)} over 5 MB`, seen.unread && `${num(seen.unread)} that couldn't be read`].filter(Boolean).join(", ")}.
                </p>
              )}
              <p>
                {seen.git ? "What git ignores isn't counted, and neither are" : seen.someGit ? "What git ignores isn't counted (a folder without git is counted whole), and neither are" : "Git doesn't say what to leave out here, so every file is counted, except"}
                {" "}folders of fetched or built things (node_modules, dist and the like). The counts are of the files as they are saved.
              </p>
              {seen.cut && <p className="warn">There are more than 300,000 files here: the count stopped there.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
