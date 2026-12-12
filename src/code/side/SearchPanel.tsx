// The side bar's Search tab: search in all files of the project's folders, and replace. What to find (with switches
// for capitals, whole words and regular expressions), what to put in its place, and behind "more" which files to
// look in and which to leave out. It searches as you type, a moment after the last key; a search still under way is
// dropped for the newer one. The server finds (server/code/search.ts), and is given the text of the files open in
// the editor, so those are searched as they are there, saved or not. Replacing changes open files in the editor (it
// can be undone there, and isn't saved yet) and the others on disk (search-core.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, ChevronRight, ChevronsDownUp, ChevronsUpDown, Ellipsis, LoaderCircle, Lock, RefreshCw, Regex, Replace, ReplaceAll, Search, TriangleAlert, WholeWord, X } from "lucide-react";
import { baseName, dirName, fileKind, getFile, kept, saveFile } from "../files";
import { keysOf, label } from "../../commands";
import type { SideProps } from "./types";
import { changesFor, preview, shownOf, withChanges, wrongWith, type Ask, type Found, type Match } from "./search-core";

/** A file with matches, as the list shows it: `key` is the file as the view names it (what `open` takes). */
interface Group { key: string; root: string; rel: string; matches: Match[] }
interface Result { groups: Group[]; count: number; more?: "many" | "slow"; looked: number; query: string }
type Row = { g: Group; m?: Match };
/** A row's name in the list: it stays the same when the search is made again. */
const idOf = (r: Row) => (r.m ? `${r.g.key}\n${r.m.line}:${r.m.col}` : r.g.key);
type Opts = Pick<Ask, "matchCase" | "wholeWord" | "regex">;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
/** Files in the order the tree has them: "gen2" before "gen10". */
const byPath = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const send = (path: string, body: unknown, signal?: AbortSignal) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

// (The code view calls a tab's panel as a plain function, so the panel itself is a component inside it.)
export function SearchPanel(props: SideProps) {
  return <SearchTab {...props} />;
}

function SearchTab({ roots, active, open, editors, say, changeN, shown, hidden, badge }: SideProps) {
  const [query, setQuery] = useState("");
  const [to, setTo] = useState("");
  const [opts, setOpts] = useState<Opts>(() => ({ matchCase: false, wholeWord: false, regex: false, ...kept.get<Partial<Opts>>("code-search-opts", {}) }));
  const [more, setMore] = useState(() => kept.get("code-search-more", false));
  const [include, setInclude] = useState(""), [exclude, setExclude] = useState("");
  const [found, setFound] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  /** The row the keyboard is on (none until the list is gone into): its name, and where it was, for when it's gone
   *  from the list (replaced, say) and the one that took its place is meant. */
  const [sel, setSel] = useState<{ id: string; i: number } | null>(null);
  const [again, setAgain] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const queryEl = useRef<HTMLInputElement>(null), listEl = useRef<HTMLDivElement>(null);
  /** The next search starts at once (Enter, a switch, after replacing) instead of a moment after the last key. */
  const atOnce = useRef(false);
  const seen = useRef("");
  const now = useRef({ roots, editors, active, to });
  now.current = { roots, editors, active, to };

  const ask = useMemo<Ask>(() => ({ query, ...opts }), [query, opts]);
  const wrong = useMemo(() => wrongWith(ask), [ask]);
  const rootKey = roots.map((r) => `${r.path}\n${r.prefix}`).join("\n");
  const flip = (k: keyof Opts) => { atOnce.current = true; setOpts((o) => { const n = { ...o, [k]: !o[k] }; kept.set("code-search-opts", n); return n; }); queryEl.current?.focus(); };
  const searchNow = useCallback(() => { atOnce.current = true; setAgain((n) => n + 1); }, []);

  // ---- Searching: a moment after what's asked changed, while the tab is shown ----
  useEffect(() => {
    if (!shown) { setBusy(false); return; }
    const { roots, editors } = now.current;
    if (!query || wrong || !roots.length) { setFound(null); setBusy(false); setError(""); return; }
    const ctl = new AbortController(), id = newId();
    let sent = false;
    const t = window.setTimeout(async () => {
      setBusy(true);
      // The open files as the editor has them (not a commit's file or a page: those aren't files of the folder).
      const texts: { root: number; path: string; text: string }[] = [];
      let room = 6e6;
      for (const p of editors?.paths() || []) {
        if (p.startsWith("git:") || p.startsWith("web:")) continue;
        let r = roots.findIndex((x) => x.prefix && p.startsWith(x.prefix));
        if (r < 0) r = roots.findIndex((x) => !x.prefix);
        const text = r < 0 ? null : editors!.docText(p);
        if (text == null || text.length > room) continue;
        room -= text.length;
        texts.push({ root: r, path: p.slice(roots[r].prefix.length), text });
      }
      // Looking again because files changed (or it was asked for): the server lists the files anew.
      const fresh = seen.current !== `${changeN} ${again}`;
      seen.current = `${changeN} ${again}`;
      try {
        sent = true;
        const res = await send("/api/code/x/search", { id, roots: roots.map((r) => r.path), ...ask, include, exclude, open: texts, fresh }, ctl.signal);
        const data = (await res.json().catch(() => null)) as (Found & { error?: string }) | null;
        if (ctl.signal.aborted || data?.cancelled) return;
        if (!res.ok || !data) throw new Error(data?.error || "The search didn't work. Try it again.");
        setFound({ groups: data.files.map((f) => ({ key: (roots[f.root]?.prefix || "") + f.path, root: roots[f.root]?.path || "", rel: f.path, matches: f.matches })).sort((x, y) => (x.root === y.root ? byPath.compare(x.rel, y.rel) : 0)), count: data.count, more: data.more, looked: data.looked, query });
        setError("");
      } catch (e) {
        if (ctl.signal.aborted) return;
        setFound(null);
        setError(e instanceof TypeError ? "The search didn't get through: the server isn't answering. Try it again in a moment." : (e as Error).message);
      } finally { sent = false; if (!ctl.signal.aborted) setBusy(false); }
    }, atOnce.current ? 0 : 280);
    atOnce.current = false;
    return () => {
      clearTimeout(t); ctl.abort();
      // (The server doesn't see that nobody waits anymore: it's told.)
      if (sent) send("/api/code/x/search/cancel", { id }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, ask, wrong, include, exclude, rootKey, changeN, again]);

  useEffect(() => { badge(found?.count || null); }, [found, badge]);

  // ---- What comes in from elsewhere: a search asked for by another part, and the selection when the tab is called up ----
  useEffect(() => {
    const on = (e: Event) => {
      const q = (e as CustomEvent<{ query?: string }>).detail?.query;
      if (typeof q !== "string" || !q) return;
      told.current = Date.now();
      atOnce.current = true; setQuery(q); setAgain((n) => n + 1);
    };
    window.addEventListener("cs:search", on);
    return () => window.removeEventListener("cs:search", on);
  }, []);
  // Shown: the keyboard goes to the field, with what's in it selected (typing starts a new search).
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => { if (!listEl.current?.contains(document.activeElement)) { queryEl.current?.focus(); queryEl.current?.select(); } }, 60);
    return () => clearTimeout(t);
  }, [shown]);
  /** The keyboard came to the field from a file's text without a click on the field (the tab's key, the palette): what's
   *  selected in that file is what is looked for. */
  const byPointer = useRef(false), selectAll = useRef(false);
  /** When another part last said what to look for (its word wins over the selection the field would take). */
  const told = useRef(0);
  const seed = (e: React.FocusEvent) => {
    const clicked = byPointer.current;
    byPointer.current = false;
    const { editors, active } = now.current;
    if (clicked || Date.now() - told.current < 1500 || !active || !editors || !(e.relatedTarget as Element | null)?.closest?.(".cm-editor")) return;
    const s = editors.selection(active);
    if (s.trim() && s.length <= 200 && !s.includes("\n") && s !== query) { atOnce.current = true; selectAll.current = true; setQuery(s); }
  };
  useEffect(() => { if (selectAll.current) { selectAll.current = false; queryEl.current?.select(); } }, [query]);

  // ---- The list ----
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const g of found?.groups || []) { out.push({ g }); if (!folded.has(g.key)) for (const m of g.matches) out.push({ g, m }); }
    return out;
  }, [found, folded]);
  const at = useMemo(() => { if (!sel || !rows.length) return -1; const i = rows.findIndex((r) => idOf(r) === sel.id); return i >= 0 ? i : Math.min(sel.i, rows.length - 1); }, [rows, sel]);
  // Something else was looked for: the list starts at its top, with no row picked.
  const asked = found?.query;
  useEffect(() => { setSel(null); listEl.current?.scrollTo(0, 0); }, [asked]);
  const moved = useRef(false);
  useEffect(() => { if (moved.current) listEl.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }); moved.current = false; }, [at]);
  const go = (i: number) => { const n = Math.max(0, Math.min(rows.length - 1, i)); if (!rows[n]) return; moved.current = true; setSel({ id: idOf(rows[n]), i: n }); };
  const fold = (key: string, shut?: boolean) => setFolded((f) => { const n = new Set(f); if (shut ?? !n.has(key)) n.add(key); else n.delete(key); return n; });
  const pick = (r: Row) => { if (r.m) open(r.g.key, { line: r.m.line, col: r.m.col, endCol: r.m.endCol }); else fold(r.g.key); };
  const listKeys = (e: React.KeyboardEvent) => {
    const r = rows[at];
    if (!r) { if (/^(Arrow|Page|Home|End)/.test(e.key)) { e.preventDefault(); go(e.key === "End" ? rows.length - 1 : 0); } return; }
    // Ctrl+Shift+1, as in VS Code: replace the result the keyboard is on (on a file's row: all of that file's).
    if (to && e.ctrlKey && e.shiftKey && e.code === "Digit1") { e.preventDefault(); replace([{ g: r.g, matches: r.m ? [r.m] : r.g.matches }]); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const page = Math.max(1, Math.floor((listEl.current?.clientHeight || 240) / 24) - 1);
    switch (e.key) {
      case "ArrowDown": go(at + 1); break;
      case "ArrowUp": if (at === 0) queryEl.current?.focus(); else go(at - 1); break;
      case "PageDown": go(at + page); break;
      case "PageUp": go(at - page); break;
      case "Home": go(0); break;
      case "End": go(rows.length - 1); break;
      case "ArrowLeft": if (r.m) go(rows.findIndex((x) => x.g === r.g)); else fold(r.g.key, true); break;
      case "ArrowRight": if (!r.m && folded.has(r.g.key)) fold(r.g.key, false); else go(at + 1); break;
      case "Enter": case " ": pick(r); break;
      case "Escape": queryEl.current?.focus(); break;
      default: return;
    }
    e.preventDefault();
  };
  const allFolded = !!found?.groups.length && found.groups.every((g) => folded.has(g.key));
  // How many characters of code a match's row has room for (the side bar can be narrow, and is resized).
  const [fit, setFit] = useState(40);
  const hasList = !!rows.length;
  useEffect(() => {
    const el = listEl.current;
    if (!el) return;
    const measure = () => {
      const probe = el.querySelector<HTMLElement>(".srch-text");
      if (!probe) return;
      const ruler = document.createElement("span");
      ruler.className = "srch-text";
      ruler.style.cssText = "position:absolute;visibility:hidden;flex:none";
      ruler.textContent = "0".repeat(40);
      probe.parentElement!.appendChild(ruler);
      const ch = ruler.getBoundingClientRect().width / 40 || 7;
      ruler.remove();
      // (The row's own end: the replace button, when there's something to replace with.)
      const room = el.getBoundingClientRect().left + el.clientWidth - probe.getBoundingClientRect().left - (now.current.to ? 30 : 8);
      setFit(Math.max(12, Math.floor(room / ch)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasList, !!to]);

  // ---- Replacing ----
  /** Replaces the given matches: in the editor for files open there, on disk for the others. */
  const replace = async (what: { g: Group; matches: Match[] }[]) => {
    if (replacing || !what.length) return;
    setReplacing(true);
    let done = 0, files = 0, missed = 0, unsaved = 0;
    const failed: string[] = [];
    const one = async ({ g, matches }: { g: Group; matches: Match[] }) => {
      try {
        const ed = now.current.editors, inEditor = ed?.has(g.key) ? ed.docText(g.key) : null;
        if (ed && inEditor != null) {
          const c = changesFor(inEditor, ask, to, matches);
          missed += c.missed;
          if (!c.changes.length) return;
          if (!ed.edit(g.key, c.changes)) { failed.push(g.key); return; }
          done += c.changes.length; files++; unsaved++;
          return;
        }
        const f = await getFile(g.root, g.rel);
        if (f.text == null) { failed.push(g.key); return; }
        const c = changesFor(f.text, ask, to, matches);
        missed += c.missed;
        if (!c.changes.length) return;
        const saved = await saveFile(g.root, g.rel, withChanges(f.text, c.changes), f.mtime);
        if ("conflict" in saved) { failed.push(g.key); return; }
        done += c.changes.length; files++;
      } catch { failed.push(g.key); }
    };
    // A few files at a time.
    const queue = [...what];
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => { for (let w = queue.shift(); w; w = queue.shift()) await one(w); }));
    setReplacing(false);
    const parts = [done ? `Replaced ${plural(done, "result")} in ${plural(files, "file")}.` : "Nothing was replaced."];
    if (unsaved) parts.push(unsaved === files ? (files === 1 ? "It's open in the editor and not saved yet." : "They're open in the editor and not saved yet.") : `${unsaved} of them ${unsaved === 1 ? "is" : "are"} open in the editor and not saved yet.`);
    if (missed) parts.push(`${plural(missed, "result")} had changed since the search and ${missed === 1 ? "was" : "were"} left alone.`);
    if (failed.length) parts.push(`${failed.length === 1 ? `"${baseName(failed[0])}"` : plural(failed.length, "file")} couldn't be changed.`);
    say(parts.join(" "));
    searchNow();
  };
  const replaceAll = () => {
    if (!found?.count || replacing) return;
    const n = `${found.more ? "the first " : found.count === 1 ? "the " : "all "}${plural(found.count, "result")} in ${plural(found.groups.length, "file")}`;
    if (!confirm(to ? `Replace ${n} with "${to}"?\n\nFiles that aren't open in the editor are changed on disk.` : `Take out ${n}? (Nothing is put in their place.)\n\nFiles that aren't open in the editor are changed on disk.`)) return;
    replace(found.groups.map((g) => ({ g, matches: g.matches })));
  };
  const fieldKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && e.ctrlKey && e.altKey) { e.preventDefault(); replaceAll(); }
    else if (e.key === "Enter") { e.preventDefault(); searchNow(); }
    else if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); listEl.current?.focus(); go(at < 0 ? 0 : at); }
  };

  const key = keysOf("side.search")[0];
  const scope = roots.length > 1 ? `the project's ${roots.length} folders` : "the folder";
  const sum = !found ? "" : !found.count ? "" : found.more === "many" ? `Too many results: the first ${found.count.toLocaleString("en")} are shown, in ${plural(found.groups.length, "file")}.`
    : found.more === "slow" ? `It took too long: the ${plural(found.count, "result")} found so far, in ${plural(found.groups.length, "file")}, are shown. Narrow the search.`
    : `${plural(found.count, "result")} in ${plural(found.groups.length, "file")}`;

  return (
    <div className="srch">
      <div className="srch-fields">
        <div className={`srch-field${wrong ? " bad" : ""}`}>
          <Search />
          <input ref={queryEl} value={query} spellCheck={false} placeholder="Search" aria-label="Search in all files" title={`What to look for in every file of ${scope}${key ? ` (${label(key)})` : ""}`}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={fieldKeys} onPointerDown={() => { byPointer.current = document.activeElement !== queryEl.current; }} onFocus={seed} />
          <span className="srch-opts">
            {query && <button type="button" className="icon-btn" title="Clear the search" onClick={() => { setQuery(""); queryEl.current?.focus(); }}><X /></button>}
            <button type="button" className={`icon-btn${opts.matchCase ? " on" : ""}`} aria-pressed={opts.matchCase} title={opts.matchCase ? "Capitals count: only text written exactly like this is found. Click to find it in any case" : "Match case: find only text with the same capitals"} onClick={() => flip("matchCase")}><CaseSensitive /></button>
            <button type="button" className={`icon-btn${opts.wholeWord ? " on" : ""}`} aria-pressed={opts.wholeWord} title={opts.wholeWord ? "Only whole words are found. Click to find it inside longer words too" : "Whole word: don't find it inside a longer word"} onClick={() => flip("wholeWord")}><WholeWord /></button>
            <button type="button" className={`icon-btn${opts.regex ? " on" : ""}`} aria-pressed={opts.regex} title={opts.regex ? "What's typed is a regular expression. Click to look for it as plain text" : "Regular expression: what's typed is a pattern (\\d+, foo|bar), not plain text"} onClick={() => flip("regex")}><Regex /></button>
          </span>
        </div>
        <div className="srch-line">
          <div className="srch-field">
            <Replace />
            <input value={to} spellCheck={false} placeholder="Replace with" aria-label="Replace with" title={`What to put in place of what's found${opts.regex ? " ($1 is the pattern's first group, $& all that was found)" : ""}. Each result and each file then has a button that replaces it; with nothing here, Replace all takes the results out`}
              onChange={(e) => setTo(e.target.value)} onKeyDown={fieldKeys} />
          </div>
          <span className="srch-acts">
            <button type="button" className="icon-btn" disabled={!found?.count || replacing} title={found?.count ? `Replace ${found.count === 1 ? "the result" : `all ${found.count.toLocaleString("en")} results`}${to ? "" : " with nothing"} (it asks first; Ctrl+Alt+Enter)` : "Replace all results (there are none yet)"} onClick={replaceAll}>{replacing ? <LoaderCircle className="spin" /> : <ReplaceAll />}</button>
            <button type="button" className={`icon-btn${more ? " on" : ""}`} aria-expanded={more} title={more ? "Hide the fields for which files to look in" : `Which files to look in, and which to leave out${include || exclude ? " (set now)" : ""}`} onClick={() => { kept.set("code-search-more", !more); setMore(!more); }}><Ellipsis />{!more && (include || exclude) && <i />}</button>
          </span>
        </div>
        {more && <>
          <label className="srch-glob"><span>Files to include</span>
            <input value={include} spellCheck={false} placeholder="src, *.ts, docs/**/*.md" title="Only look in these: names, folders or patterns, with commas between. Empty: every file" onChange={(e) => setInclude(e.target.value)} onKeyDown={fieldKeys} /></label>
          <label className="srch-glob"><span>Files to leave out</span>
            <input value={exclude} spellCheck={false} placeholder="*.min.js, tests" title="Don't look in these: names, folders or patterns, with commas between. What git ignores, and folders like node_modules, are always left out" onChange={(e) => setExclude(e.target.value)} onKeyDown={fieldKeys} /></label>
        </>}
      </div>
      {wrong ? <div className="cs-note warn"><TriangleAlert /><span>That isn't a regular expression: {wrong}</span></div>
        : error ? <div className="cs-note warn"><TriangleAlert /><span>{error}</span><button type="button" className="link-btn" onClick={searchNow}>Try again</button></div>
        : !query ? <div className="cs-note"><span>Type to search in every file of {scope}. What git ignores, and folders like node_modules, are left out.</span></div>
        : !found ? <div className="cs-note"><LoaderCircle className="spin" /><span>Searching…</span></div>
        : !found.count ? <div className="cs-note"><span>{found.more === "slow" ? `It took too long to look for “${found.query}”, and nothing was found by then.${opts.regex ? " A simpler pattern may get there." : ""}` : `Nothing found for “${found.query}” in ${plural(found.looked, "file")}.`}{found.more === "slow" ? "" : include || exclude ? " Check which files are included and left out." : opts.matchCase || opts.wholeWord ? " The switches in the field narrow it." : ""}</span>{busy && <LoaderCircle className="spin" />}</div>
        : (
          <div className={`srch-sum${found.more ? " warn" : ""}`}>
            <span aria-live="polite">{sum}</span>
            {busy && <LoaderCircle className="spin" aria-label="Searching…" />}
            <button type="button" className="icon-btn" title="Search again (files open in the editor are searched as they are there)" onClick={searchNow}><RefreshCw /></button>
            <button type="button" className="icon-btn" title={allFolded ? "Unfold all files" : "Fold all files, to see which have results"} onClick={() => setFolded(allFolded ? new Set() : new Set(found.groups.map((g) => g.key)))}>{allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}</button>
          </div>
        )}
      {!wrong && !error && !!rows.length && (
        <div className="cs-tree srch-list" ref={listEl} tabIndex={0} role="tree" aria-label="Search results" onKeyDown={listKeys} onFocus={(e) => { if (at < 0 && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) go(0); }}>
          {rows.map((r, i) => {
            const on = i === at;
            if (!r.m) {
              const g = r.g, name = baseName(g.key), dir = dirName(g.key), { Icon, tint } = fileKind(name), shut = folded.has(g.key);
              return (
                <div key={g.key} role="treeitem" aria-expanded={!shut} aria-selected={on} className={`cs-row srch-file${on ? " sel" : ""}`} title={`${g.key}\n${plural(g.matches.length, "result")}`} onClick={() => { go(i); fold(g.key); }}>
                  <ChevronRight className={`cs-chev${shut ? "" : " open"}`} /><Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{name}</span>{dir && <small>{dir}</small>}
                  {hidden?.(g.key) && <span className="cs-lock" title="The model can't read or change this"><Lock /></span>}
                  <span className="srch-end">
                    <b>{g.matches.length}</b>
                    {!!to && <button type="button" className="icon-btn" disabled={replacing} title={`Replace ${g.matches.length === 1 ? "the result" : `the ${g.matches.length} results`} in ${name} with "${to}"`} onClick={(e) => { e.stopPropagation(); replace([{ g, matches: g.matches }]); }}><ReplaceAll /></button>}
                  </span>
                </div>
              );
            }
            const m = r.m, next = to ? preview(m, ask, to) : null, s = shownOf(m, fit, next?.length || 0), was = s.text.slice(s.at, s.at + m.len);
            return (
              <div key={idOf(r)} role="treeitem" aria-selected={on} className={`cs-row srch-match${on ? " sel" : ""}`} title={`Line ${m.line}: open ${baseName(r.g.key)} there`} onClick={() => { go(i); pick(r); }}>
                <span className="srch-text">{s.cut && "…"}{s.text.slice(0, s.at)}{next != null ? <><del>{was}</del><ins>{next}</ins></> : <mark>{was}</mark>}{s.text.slice(s.at + m.len)}</span>
                {!!to && <span className="srch-end"><button type="button" className="icon-btn" disabled={replacing} title={`Replace this one with "${next ?? to}" (Ctrl+Shift+1 in the list)`} onClick={(e) => { e.stopPropagation(); go(i); replace([{ g: r.g, matches: [m] }]); }}><Replace /></button></span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
