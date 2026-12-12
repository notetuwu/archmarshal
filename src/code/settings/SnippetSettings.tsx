// Settings → Code editor → Snippets (pieces of code with places to fill in, offered in the editor's completion list
// when their prefix is typed), in three tabs: Yours (the person's own, kept on the server in VS Code's format by
// server/code/snippets.ts, so a snippets file from VS Code can be brought in as it is; saved as they're changed),
// Built in (BuiltInSnippets.tsx) and Find more (packs from Open VSX: SnippetPacks.tsx).
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, Pencil, Plus, TriangleAlert, Undo2, Upload, X } from "lucide-react";
import { LANGUAGES } from "../ext/snippets-builtin";
import { currentExtra, loadExtra, loadOwn, onExtra, saveOwn, type RawSnippets } from "../ext/snippets-store";
import { BuiltInSnippets } from "./BuiltInSnippets";
import { SnippetPacks } from "./SnippetPacks";
import "../css/snippets.css";

interface Row { id: number; name: string; prefix: string; description: string; scope: string; body: string }
let nextId = 1;
const lines = (v: string | string[]) => (Array.isArray(v) ? v.join("\n") : v);
const rowsOf = (raw: RawSnippets): Row[] => Object.entries(raw).map(([name, s]) => ({
  id: nextId++, name, prefix: Array.isArray(s.prefix) ? s.prefix.join(", ") : s.prefix, description: s.description || "", scope: s.scope || "", body: lines(s.body),
}));
/** What went wrong, in words: a request that got no answer says so. */
const friendly = (e: unknown) => { const m = (e as Error).message || String(e); return /failed to fetch|networkerror|load failed/i.test(m) ? "The server isn't answering. It may be starting again." : m; };
const whole = (r: Row) => !!r.prefix.trim() && !!r.body.trim();
/** The rows as the file has them: a name for each (its description, or its prefix), no two the same. */
function rawOf(rows: Row[]): RawSnippets {
  const out: RawSnippets = {};
  for (const r of rows) {
    if (!whole(r)) continue;
    const prefixes = r.prefix.split(",").map((p) => p.trim()).filter(Boolean);
    let name = r.name || r.description.trim() || prefixes[0];
    for (let n = 2; name in out; n++) name = `${r.name || r.description.trim() || prefixes[0]} ${n}`;
    const scope = r.scope.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).join(",");
    out[name] = { prefix: prefixes.length === 1 ? prefixes[0] : prefixes, body: r.body.replace(/\r\n?/g, "\n").split("\n"), ...(r.description.trim() ? { description: r.description.trim() } : {}), ...(scope ? { scope } : {}) };
  }
  return out;
}
/** JSON as VS Code writes it: with comments, and commas after the last entry. */
function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { const start = i; for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++; out += text.slice(start, i + 1); }
    else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; }
    else if (c === "/" && text[i + 1] === "*") { const end = text.indexOf("*/", i + 2); i = end < 0 ? text.length : end + 1; out += " "; }
    else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

type Tab = "yours" | "built" | "more";
let lastTab: Tab = "yours";
export function SnippetSettings() {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [, redraw] = useState(0);
  useEffect(() => { void loadExtra().catch(() => {}); return onExtra(() => redraw((n) => n + 1)); }, []);
  const packs = currentExtra().packs.length;
  const go = (t: Tab) => { lastTab = t; setTab(t); };
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Which snippets">
        <button type="button" role="tab" aria-selected={tab === "yours"} className={tab === "yours" ? "on" : ""} title="The snippets you wrote or brought in from VS Code" onClick={() => go("yours")}>Yours</button>
        <button type="button" role="tab" aria-selected={tab === "built"} className={tab === "built" ? "on" : ""} title="The snippets that come with the editor, by language: switch off what you don't want offered" onClick={() => go("built")}>Built in</button>
        <button type="button" role="tab" aria-selected={tab === "more"} className={tab === "more" ? "on" : ""} title="Snippet packs from Open VSX, made by others" onClick={() => go("more")}>Find more{packs > 0 && <b className="tab-n">{packs}</b>}</button>
      </div>
      {tab === "yours" && <OwnSnippets />}
      {tab === "built" && <BuiltInSnippets />}
      {tab === "more" && <SnippetPacks />}
    </>
  );
}

function OwnSnippets() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState<{ text: string; warn?: boolean } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [gone, setGone] = useState<{ row: Row; at: number } | null>(null);
  const timer = useRef(0), latest = useRef<Row[]>([]), noteT = useRef(0);
  const pickFile = useRef<HTMLInputElement>(null);

  const load = useCallback(() => { setError(""); loadOwn(true).then((raw) => { const r = rowsOf(raw); latest.current = r; setRows(r); }, (e) => setError(friendly(e))); }, []);
  useEffect(() => { load(); }, [load]);

  const say = (text: string, warn = false) => { setNote({ text, warn }); clearTimeout(noteT.current); if (!warn) noteT.current = window.setTimeout(() => setNote(null), 2500); };
  const save = useCallback(async () => {
    clearTimeout(timer.current); timer.current = 0;
    try { await saveOwn(rawOf(latest.current)); say("Saved"); } catch (e) { say(`It couldn't be saved. ${friendly(e)}`, true); }
  }, []);
  /** The list changed: shown at once, saved a moment after the last key (`now`: straight away). */
  const change = (next: Row[], now = false) => {
    latest.current = next; setRows(next);
    clearTimeout(timer.current);
    if (now) void save(); else timer.current = window.setTimeout(() => void save(), 600);
  };
  // (What was typed last is saved when the page is left.)
  useEffect(() => () => { if (timer.current) void save(); clearTimeout(noteT.current); }, [save]);

  const edit = (id: number, patch: Partial<Row>) => change((rows || []).map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => {
    // (A new one that's still empty is the one to fill in: not a second.)
    const blank = (rows || []).find((r) => !r.prefix.trim() && !r.body.trim() && !r.description.trim());
    if (blank) { setOpen(blank.id); setQuery(""); setTimeout(() => document.querySelector<HTMLInputElement>(".snip-edit input")?.focus()); return; }
    const r: Row = { id: nextId++, name: "", prefix: "", description: "", scope: "", body: "" }; latest.current = [r, ...(rows || [])]; setRows(latest.current); setOpen(r.id); setQuery(""); };
  const remove = (r: Row) => { const at = (rows || []).indexOf(r); setGone({ row: r, at }); if (open === r.id) setOpen(null); change((rows || []).filter((x) => x !== r), true); };
  const undo = () => { if (!gone) return; const next = [...(rows || [])]; next.splice(Math.min(gone.at, next.length), 0, gone.row); setGone(null); change(next, true); };
  const bringIn = async (file: File) => {
    try {
      const raw = parseJsonc(await file.text());
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("it isn't a snippets file");
      const got = rowsOf(Object.fromEntries(Object.entries(raw as RawSnippets).filter(([, s]) => s && typeof s === "object" && s.prefix != null && s.body != null)));
      if (!got.length) throw new Error("there are no snippets in it");
      // (A language's own file in VS Code, "python.json", is for that language.)
      const lang = /^([a-z]+)\.json$/i.exec(file.name)?.[1].toLowerCase();
      if (lang && LANGUAGES.includes(lang)) for (const r of got) r.scope ||= lang;
      const names = new Set(got.map((r) => r.name));
      change([...got, ...(rows || []).filter((r) => !names.has(r.name))], true);
      say(`Brought in ${got.length} ${got.length === 1 ? "snippet" : "snippets"} from ${file.name}`);
    } catch (e) { say(`${file.name} couldn't be read: ${(e as Error).message}.`, true); }
  };

  const q = query.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !q || r.id === open || `${r.prefix} ${r.description} ${r.scope}`.toLowerCase().includes(q));
  return (
    <>
      <p className="muted">A snippet is a piece of code with places to fill in: type its prefix in a file and pick it from the list, and Tab goes from one place to the next. These are yours, for every folder; a folder's own (<code>.vscode/*.code-snippets</code>) are used too.</p>
      <div className="snip-head">
        {rows && rows.length > 6 && <input type="search" placeholder="Find a snippet" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a snippet" />}
        <span className="fill" />
        {note && <span className={`set-note${note.warn ? " warn" : ""}`}>{note.warn ? <TriangleAlert /> : <Check />} {note.text}</span>}
        <input ref={pickFile} type="file" accept=".json,.code-snippets,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void bringIn(f); }} />
        <button className="btn small" disabled={!rows} title="Bring in a snippets file from VS Code (a .code-snippets file, or a language's .json such as typescript.json from its User/snippets folder)" onClick={() => pickFile.current?.click()}><Upload /> Import a VS Code snippets file</button>
        <button className="btn small" disabled={!rows} title="Write a new snippet" onClick={add}><Plus /> New snippet</button>
      </div>
      {!rows && !error && <p className="muted"><LoaderCircle className="spin" /> Reading your snippets…</p>}
      {error && <span className="msg-error"><TriangleAlert /> Your snippets couldn't be read. {error} <button className="link-btn" onClick={load}>Try again</button></span>}
      {rows && !rows.length && <div className="box"><p className="empty">You have no snippets of your own yet. Write one with New snippet, or import a file from VS Code.</p></div>}
      {rows && rows.length > 0 && !shown.length && <div className="box"><p className="empty">No snippet matches "{query.trim()}".</p></div>}
      {shown.length > 0 && <div className="box links">
        {shown.map((r) => (
          <div key={r.id}>
            <div className={`snip-row${open === r.id ? " on" : ""}`}>
              <span className="snip-prefix" title={r.prefix}>{r.prefix || "(no prefix yet)"}</span>
              <span className="snip-what">
                <span>{r.description || (r.body ? r.body.split("\n")[0] : "A new snippet")}</span>
                <small>{!whole(r) ? "Needs a prefix and a body before it's saved" : r.scope ? `In ${r.scope.split(",").map((s) => s.trim()).filter(Boolean).join(", ")}` : "In every language"}</small>
              </span>
              <span className="snip-acts">
                <button className={`icon-btn${open === r.id ? " on" : ""}`} title={open === r.id ? "Close it (it's saved as you type)" : "Edit this snippet"} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}><Pencil /></button>
                <button className="icon-btn" title="Remove this snippet (it can be taken back right after)" onClick={() => remove(r)}><X /></button>
              </span>
            </div>
            {open === r.id && <div className="snip-edit">
              <label className="field">Prefix (what you type to get it)<input autoFocus={!r.prefix} value={r.prefix} spellCheck={false} placeholder="log" onChange={(e) => edit(r.id, { prefix: e.target.value })} /></label>
              <label className="field">What it is<input value={r.description} placeholder="Log a value with its name" onChange={(e) => edit(r.id, { description: e.target.value })} /></label>
              <label className="field wide">Languages (as VS Code names them, with commas between; empty for all)
                <input value={r.scope} spellCheck={false} placeholder="typescript, typescriptreact" list="snip-langs" onChange={(e) => edit(r.id, { scope: e.target.value })} />
              </label>
              <label className="field wide">Body (what's put in)
                <textarea value={r.body} spellCheck={false} wrap="off" placeholder={"console.log(\"${1:name}:\", ${1:name});$0"}
                  onChange={(e) => edit(r.id, { body: e.target.value })}
                  onKeyDown={(e) => {
                    // Tab makes a tab here (one step of indentation when the snippet goes in); Shift+Tab leaves the field.
                    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
                    e.preventDefault();
                    const t = e.currentTarget, a = t.selectionStart, b = t.selectionEnd;
                    t.setRangeText("\t", a, b, "end");
                    edit(r.id, { body: t.value });
                  }} />
              </label>
              <span className="snip-hint"><code>$1</code>, <code>$2</code> are places Tab stops at, <code>{"${1:name}"}</code> one that starts as "name", the same number twice is filled in together, and <code>$0</code> is where the cursor ends. <code>$TM_FILENAME_BASE</code> is the file's name, <code>$TM_SELECTED_TEXT</code> what was selected. A tab is one step of the file's indentation.</span>
            </div>}
          </div>
        ))}
      </div>}
      <datalist id="snip-langs">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
      {gone && <div className="snip-foot"><span>Removed "{gone.row.description || gone.row.prefix || "a new snippet"}".</span><button className="link-btn" title="Put the snippet back" onClick={undo}><Undo2 /> Undo</button></div>}
    </>
  );
}
