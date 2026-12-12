// The Problems tab of the code view's side bar, as VS Code's Problems panel: every error and warning the language
// servers found, by file (errors first), each with its mark, its message, who found it ("ts 2322") and where. A click
// opens the file there. A field filters by words, and a switch shows the errors only.
//
// What it covers: the open files, as they're typed in, and every file the language servers report on by themselves.
// A server that answers for any file (TypeScript's) is started for the folder and asked about each of its files that
// isn't open (lsp.ts, `project`); the server lists the files (server/code/problems.ts). When that isn't the whole
// folder, one line says what is. It keeps up as the servers report, and as files change on disk (the model's turn).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleX, Info, LoaderCircle, Lock, Search, TriangleAlert, X } from "lucide-react";
import { api } from "../../api";
import { run } from "../../commands";
import { baseName, dirName, fileKind, kept } from "../files";
import type { LspReach, Problem } from "../lsp";
import type { SideProps } from "./types";

type Sev = "error" | "warning" | "info";
const SEV: Record<Sev, { Icon: typeof CircleX; name: string; rank: number }> = {
  error: { Icon: CircleX, name: "Error", rank: 0 },
  warning: { Icon: TriangleAlert, name: "Warning", rank: 1 },
  info: { Icon: Info, name: "Hint", rank: 2 },
};
/** A problem's kind as it's listed: a server's "info" and "hint" are one, the quietest. */
const sevOf = (p: Problem): Sev => (p.severity === "error" || p.severity === "warning" ? p.severity : "info");
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** More rows than this aren't drawn (the field narrows them down). */
const MAX_ROWS = 1500;

type Row =
  | { t: "file"; id: string; path: string; errors: number; n: number; open: boolean }
  | { t: "item"; id: string; p: Problem };

/** The code view calls a tab as a plain function, so the tab itself is a component of its own under it. */
export function ProblemsPanel(props: SideProps) { return <Problems {...props} />; }

function Problems({ roots, active, open, editors, wake, changeN, shown, hidden, badge }: SideProps) {
  const [list, setList] = useState<Problem[]>([]);
  const [reach, setReach] = useState<{ servers: LspReach[]; rest: { n: number; exts: string[] } }>({ servers: [], rest: { n: 0, exts: [] } });
  const [query, setQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(() => kept.get<boolean>("code-problems-errors", false) === true);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState("");
  /** The folder's files have been listed for the servers (the tab was shown once); `more`: not all of them. */
  const [listed, setListed] = useState<{ more: boolean } | null>(null);
  const [wanted, setWanted] = useState(false);
  const listEl = useRef<HTMLDivElement>(null), findEl = useRef<HTMLInputElement>(null);
  const now = useRef({ badge });
  now.current = { badge };

  // ---- Once shown, the language servers are given the folder's files (again a moment after files change) ----
  useEffect(() => { if (shown) { setWanted(true); if (!editors) wake?.(); } }, [shown, editors, wake]);
  const rootsKey = roots.map((r) => `${r.prefix}\n${r.path}`).join("\n\n");
  const feedN = useRef(0);
  useEffect(() => {
    if (!wanted || !editors || !rootsKey) return;
    const n = ++feedN.current;
    const t = window.setTimeout(async () => {
      const exts = editors.lspExts().join(",");
      const parts = await Promise.all(roots.map((r) => api<{ files: string[]; more: boolean }>(`/api/code/x/problems/files?${new URLSearchParams({ root: r.path, exts })}`)
        .then((f) => ({ files: f.files.map((p) => r.prefix + p), more: f.more }), () => ({ files: [] as string[], more: true }))));
      if (n !== feedN.current) return;
      editors.lspProject(parts.flatMap((p) => p.files));
      setListed({ more: parts.some((p) => p.more) });
    }, listed ? 1500 : 0);
    return () => clearTimeout(t);
    // (`listed` only says whether this is the first time, which doesn't wait.)
  }, [wanted, editors, rootsKey, changeN]); // eslint-disable-line react-hooks/exhaustive-deps
  // (They're let go when the view is.)
  useEffect(() => () => { editors?.lspProject(null); }, [editors]);

  // ---- What the servers found: looked at twice a second while shown, every few seconds while not ----
  const key = useRef("");
  const look = useCallback(() => {
    if (!editors) return;
    const all = editors.problems();
    const k = all.map((p) => `${p.path}:${p.line}:${p.col}:${p.severity}:${p.source}:${p.message}`).join("\n");
    if (k !== key.current) { key.current = k; setList(all); }
    setReach((r) => { const next = editors.lspReach(); return JSON.stringify(next) === JSON.stringify(r) ? r : next; });
  }, [editors]);
  useEffect(() => {
    look();
    const t = window.setInterval(look, shown ? 500 : 3000);
    return () => clearInterval(t);
  }, [shown, look]);

  const errors = useMemo(() => list.filter((p) => p.severity === "error").length, [list]);
  const warnings = useMemo(() => list.filter((p) => p.severity === "warning").length, [list]);
  const hints = list.length - errors - warnings;
  useEffect(() => { now.current.badge(errors + warnings); }, [errors, warnings]);

  // ---- What's listed: by file, the files with errors first; in a file, errors first, then by place ----
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const shownList = list.filter((p) => (!errorsOnly || p.severity === "error") && (!q || p.message.toLowerCase().includes(q) || p.path.toLowerCase().includes(q) || (p.source || "").toLowerCase().includes(q)));
    const byFile = new Map<string, Problem[]>();
    for (const p of shownList) { const l = byFile.get(p.path); if (l) l.push(p); else byFile.set(p.path, [p]); }
    const files = [...byFile].map(([path, l]) => ({ path, l, errors: l.filter((p) => p.severity === "error").length }))
      .sort((a, b) => Number(!a.errors) - Number(!b.errors) || byName.compare(a.path, b.path));
    const rows: Row[] = [], ids = new Set<string>();
    for (const f of files) {
      const id = `f:${f.path}`, isOpen = !folded.has(id);
      rows.push({ t: "file", id, path: f.path, errors: f.errors, n: f.l.length, open: isOpen });
      if (!isOpen) continue;
      for (const p of f.l.sort((a, b) => SEV[sevOf(a)].rank - SEV[sevOf(b)].rank || a.line - b.line || a.col - b.col)) {
        let iid = `p:${p.path}:${p.line}:${p.col}`;
        for (let n = 2; ids.has(iid); n++) iid = `p:${p.path}:${p.line}:${p.col}#${n}`;
        ids.add(iid);
        rows.push({ t: "item", id: iid, p });
      }
    }
    return { rows, shown: shownList.length };
  }, [list, errorsOnly, q, folded]);
  const drawn = rows.rows.length > MAX_ROWS ? rows.rows.slice(0, MAX_ROWS) : rows.rows;

  const fold = (id: string, to?: boolean) => setFolded((f) => { const n = new Set(f), isOpen = !f.has(id); if (to ?? !isOpen) n.delete(id); else n.add(id); return n; });
  const files = rows.rows.filter((r): r is Extract<Row, { t: "file" }> => r.t === "file");
  const allFolded = files.length > 0 && files.every((r) => !r.open);
  const foldAll = () => setFolded(allFolded ? new Set() : new Set(files.map((r) => r.id)));
  const go = (p: Problem) => open(p.path, { line: p.line, col: p.col });

  // ---- The keyboard: arrows through the rows, Enter goes there or folds ----
  useEffect(() => { if (sel) listEl.current?.querySelector(".cs-row.sel")?.scrollIntoView({ block: "nearest" }); }, [sel]);
  const keys = (e: KeyboardEvent) => {
    const at = drawn.findIndex((r) => r.id === sel), row = drawn[at];
    const to = (i: number) => { const r = drawn[Math.max(0, Math.min(drawn.length - 1, i))]; if (r) setSel(r.id); };
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case "ArrowDown": to(at + 1); break;
      case "ArrowUp": if (at <= 0) { findEl.current?.focus(); setSel(""); } else to(at - 1); break;
      case "Home": to(0); break;
      case "End": to(drawn.length - 1); break;
      case "PageDown": to(at + 12); break;
      case "PageUp": to(at - 12); break;
      case "ArrowRight": if (row?.t === "file") { if (row.open) to(at + 1); else fold(row.id, true); } break;
      case "ArrowLeft":
        if (row?.t === "file" && row.open) fold(row.id, false);
        else if (row?.t === "item") for (let i = at - 1; i >= 0; i--) if (drawn[i].t === "file") { setSel(drawn[i].id); break; }
        break;
      case "Enter": case " ": if (row?.t === "item") go(row.p); else if (row) fold(row.id); break;
      default: return;
    }
    e.preventDefault();
  };

  // ---- What it covers, in one line when it isn't every file ----
  const missing = reach.servers.filter((r) => r.state === "missing");
  const all = reach.servers.filter((r) => r.all).map((r) => r.name);
  const checking = reach.servers.some((r) => r.checking);
  const rest = reach.rest, kinds = rest.exts.map((e) => `.${e}`).join(", ").replace(/, ([^,]*)$/, " and $1");
  const cover = !editors || !listed ? "" : missing.length
    ? `${missing.map((r) => r.name).join(", ")} ${missing.length === 1 ? "isn't" : "aren't"} understood yet: install ${missing.length === 1 ? "its language server" : "their language servers"} to list ${missing.length === 1 ? "its" : "their"} problems.`
      : rest.n ? `${count(rest.n, `${kinds} file is`, `${kinds} files are`)} checked only while ${rest.n === 1 ? "it's" : "they're"} open${all.length ? "; the rest, always" : ""}.`
        : !reach.servers.length ? "None of the folder's files is of a kind a language server is there for."
        : listed.more ? "The folder has more files than are checked here." : "";

  const draw = (r: Row) => {
    const on = r.id === sel ? " sel" : "";
    if (r.t === "file") {
      const { Icon, tint } = fileKind(r.path), dir = dirName(r.path);
      return (
        <div key={r.id} role="treeitem" aria-expanded={r.open} className={`cs-row pb-file${r.path === active ? " on" : ""}${on}`} title={`${r.path}\n${count(r.n, "problem", "problems")}${r.errors ? `, ${count(r.errors, "error", "errors")}` : ""}`} onClick={() => { setSel(r.id); fold(r.id); }}>
          <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} /><Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(r.path)}{dir && <small> {dir}</small>}</span>
          {hidden?.(r.path) && <span className="cs-lock" title="Kept from the model"><Lock /></span>}<b className="pb-n">{r.n.toLocaleString()}</b>
        </div>
      );
    }
    const p = r.p, s = SEV[sevOf(p)], first = p.message.split("\n")[0];
    return (
      <div key={r.id} role="treeitem" className={`cs-row pb-item${on}`} title={`${s.name}: ${p.message}${p.source ? `\n${p.source}` : ""}\n${p.path}:${p.line}:${p.col}${p.open ? "" : "\n(As the file is on disk: it isn't open.)"}\nClick to go there`} onClick={() => { setSel(r.id); go(p); }}>
        <i className="cs-guide" /><s.Icon className={`cs-ico pb-${sevOf(p)}`} aria-label={s.name} />
        <span className="cs-label pb-msg">{first}</span>
        <small>{p.source && <span className="pb-src">{p.source}</span>}<span className="pb-at">{p.line}:{p.col}</span></small>
      </div>
    );
  };

  return (
    <>
      <div className="pb-top">
        <div className="cs-find">
          <Search />
          <input ref={findEl} value={query} spellCheck={false} placeholder="Filter the problems" aria-label="Filter the problems by their words, their file or who found them" title="Show only the problems with these words, in a file of this name, or found by this (ts, 2322)"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } else if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); const r = drawn[0]; if (r) { setSel(r.id); listEl.current?.focus(); } } }} />
          {query && <button type="button" className="icon-btn" title="Show all of them again (Esc)" onClick={() => { setQuery(""); findEl.current?.focus(); }}><X /></button>}
        </div>
        <button type="button" className={`icon-btn${errorsOnly ? " on" : ""}`} aria-pressed={errorsOnly} title={errorsOnly ? "Showing errors only. Click to show the warnings and hints too" : "Show errors only (the warnings and hints are hidden while it's on)"}
          onClick={() => { setErrorsOnly(!errorsOnly); kept.set("code-problems-errors", !errorsOnly); }}><CircleX /></button>
        <button type="button" className="icon-btn" disabled={!files.length} title={allFolded ? "Unfold every file, to see its problems" : "Fold every file, to see only which files have problems"} onClick={foldAll}>{allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}</button>
      </div>
      <div className="pb-sum">
        <span title={count(errors, "error", "errors")}><CircleX className="pb-error" />{errors.toLocaleString()}</span>
        <span title={count(warnings, "warning", "warnings")}><TriangleAlert className="pb-warning" />{warnings.toLocaleString()}</span>
        <span title={`${count(hints, "hint", "hints")}: what could be tidied, such as a name that's never used`}><Info className="pb-info" />{hints.toLocaleString()}</span>
        {checking && <span className="pb-checking" title="The language servers are going through the files…"><LoaderCircle className="spin" />Checking…</span>}
      </div>
      {cover && (
        <div className="cs-note pb-cover">
          <span>{cover}</span>
          {missing.length > 0 && <button type="button" className="link-btn" onClick={() => run("settings.lsp")}>Language servers</button>}
        </div>
      )}
      {!list.length
        ? <div className="cs-note"><span>{!editors || (checking && !listed) ? "Looking for problems…" : "No problems found."}</span></div>
        : !drawn.length
          ? <div className="cs-note"><span>{q ? `No problem matches “${query.trim()}”.` : "There are no errors: only warnings and hints, which are hidden."}</span></div>
          : (
            <div ref={listEl} className="cs-tree pb-tree" role="tree" tabIndex={0} aria-label="Problems" onKeyDown={keys} onClick={() => listEl.current?.focus({ preventScroll: true })}
              onFocus={(e) => { if (!sel && drawn[0] && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) setSel(drawn[0].id); }}>
              {drawn.map(draw)}
              {rows.rows.length > MAX_ROWS && <div className="cs-row note"><span className="cs-label">…and {(rows.rows.length - MAX_ROWS).toLocaleString()} more rows. Filter, or fold some files, to get to them.</span></div>}
            </div>
          )}
    </>
  );
}
