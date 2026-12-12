// The side bar's Types tab: a type from an object. An object is pasted into the box (or taken from what's selected in
// the open file), the language is picked from a menu, and the type shows under it as it's typed, to copy or to put
// in at the cursor. The reading and the writing are types-convert.ts; this is only the tab. The language and the
// options are remembered (kept, files.ts). Something else can hand it text: a window event "cs:types" with {text}.
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Copy, TextCursorInput, TriangleAlert, X } from "lucide-react";
import { CodeLines, useCopy } from "../../CodeBlock";
import { baseName, kept } from "../files";
import type { SideProps } from "./types";
import { convert, DEFAULTS, LANGS, type LangId, type OptionKey, type Options, type Result } from "./types-convert";

/** Text handed over before the tab was ever shown (it's only made once it's looked at): taken when it is. */
let waiting: string | null = null;
if (typeof window !== "undefined") window.addEventListener("cs:types", (e) => { const t = (e as CustomEvent<{ text?: unknown }>).detail?.text; if (typeof t === "string") waiting = t; });

type Kept = Pick<Options, "lang" | "missing" | "readonly" | "exported" | "formats">;
const KEY = "code-types";
function remembered(): Kept {
  const k = kept.get<Partial<Kept>>(KEY, {});
  return {
    lang: LANGS.some((l) => l.id === k.lang) ? (k.lang as LangId) : DEFAULTS.lang,
    missing: k.missing === "nullable" ? "nullable" : "optional",
    readonly: typeof k.readonly === "boolean" ? k.readonly : DEFAULTS.readonly,
    exported: typeof k.exported === "boolean" ? k.exported : DEFAULTS.exported,
    formats: typeof k.formats === "boolean" ? k.formats : DEFAULTS.formats,
  };
}

/** The options, as tick boxes: what each says, and what it means (the tooltip). */
const OPTIONS: { key: OptionKey; label: string; title: string }[] = [
  { key: "missing", label: "Missing keys are null", title: "A key that some items of a list don't have. Off: it may be left out (x?: T). On: it's always there and may be null (x: T | null)." },
  { key: "readonly", label: "Read-only fields", title: "Fields that can't be set again once the object is made (readonly, val, let, frozen), in the language's own words." },
  { key: "exported", label: "Seen from other files", title: "Each type can be used from other files (export, pub, public). Off: it stays in its own file or package." },
  { key: "formats", label: "Notice dates and UUIDs", title: "Text that is a date, a time or a UUID gets the language's type for it instead of plain text." },
];

/** (The code view calls a tab as a function, so the tab itself has to be a component of its own to keep its state.) */
export function TypesPanel(props: SideProps) {
  return <Types {...props} />;
}

function Types({ active, editors, say }: SideProps) {
  const [text, setText] = useState(() => { const t = waiting || ""; waiting = null; return t; });
  const [name, setName] = useState("");
  const [opts, setOpts] = useState(remembered);
  const box = useRef<HTMLTextAreaElement>(null);
  const change = (patch: Partial<Kept>) => setOpts((o) => { const next = { ...o, ...patch }; kept.set(KEY, next); return next; });

  useEffect(() => {
    const take = (e: Event) => { const t = (e as CustomEvent<{ text?: unknown }>).detail?.text; waiting = null; if (typeof t === "string") { setText(t); box.current?.focus(); } };
    window.addEventListener("cs:types", take);
    return () => window.removeEventListener("cs:types", take);
  }, []);

  const lang = LANGS.find((l) => l.id === opts.lang) || LANGS[0];
  // (A big paste is read a moment after the keys, so typing in the box never waits for it.)
  const read = useDeferredValue(text);
  const result = useMemo(() => convert(read, { ...opts, name }), [read, name, opts]);
  // While a mistake is being typed over, the type as it last read stays under the note (dimmed), so the bar doesn't
  // jump with every key.
  const last = useRef<Extract<Result, { ok: true }> | null>(null);
  if (result.ok) last.current = result; else if (result.empty) last.current = null;
  const out = result.ok ? result : result.empty ? null : last.current;
  const code = out ? out.code : "";
  const [copied, copy] = useCopy(code);
  const file = active ? baseName(active) : "";

  const useSelection = () => {
    const sel = active && editors ? editors.selection(active) : "";
    if (sel.trim()) setText(sel);
    else say(active ? `Nothing is selected in ${file}. Select an object there first.` : "Open a file and select an object in it first.");
  };
  const insert = () => {
    if (!active || !editors || !code) return;
    // (The type appearing in the file says it worked; only when it couldn't be put in is there something to say.)
    const before = editors.docText(active);
    editors.replaceSelection(active, code);
    if (editors.docText(active) === before) say(before == null ? `${file} isn't open as text, so the type can't be put into it. Copy it instead.` : `${file} can't be changed here, so nothing was inserted. Copy the type instead.`);
  };
  /** Puts the cursor in the box where the reading stopped. */
  const showPlace = () => { if (result.ok || !box.current) return; box.current.focus(); box.current.setSelectionRange(Math.min(text.length, result.pos), Math.min(text.length, result.pos + 1)); };

  return (
    <div className="ty">
      <LangMenu value={opts.lang} onChange={(id) => change({ lang: id })} />
      <label className="field ty-name">
        <span>The type's name</span>
        <input value={name} spellCheck={false} placeholder={out?.suggested || "Root"} onChange={(e) => setName(e.target.value)} title="What the outermost type is called. Left empty, it's named after what the object was assigned to (const user = … gives User), or Root. The types inside it are named after their keys." />
      </label>
      <div className="ty-in">
        <textarea ref={box} value={text} spellCheck={false} wrap="off" aria-label="The object to make a type from" aria-invalid={!result.ok && !result.empty}
          placeholder={'Paste an object here: JSON, or as it\'s written in JavaScript.\n\n{ id: 1, name: "Ada", tags: ["a"] }'} onChange={(e) => setText(e.target.value)} />
        <div className="ty-in-foot">
          <button type="button" className="btn small" onClick={useSelection} disabled={!active || !editors}
            title={active ? `Take what's selected in ${file} as the object` : "Takes what's selected in the open file as the object. No file is open."}>Use the selection</button>
          {text && <button type="button" className="icon-btn" title="Empty the box" onClick={() => { setText(""); box.current?.focus(); }}><X /></button>}
        </div>
      </div>
      {lang.uses.length > 0 && (
        <div className="ty-opts">
          {OPTIONS.filter((o) => lang.uses.includes(o.key)).map((o) => {
            const on = o.key === "missing" ? opts.missing === "nullable" : opts[o.key];
            return (
              <label className="check" key={o.key} title={o.title}>
                <input type="checkbox" checked={on} onChange={(e) => change(o.key === "missing" ? { missing: e.target.checked ? "nullable" : "optional" } : { [o.key]: e.target.checked })} />
                <span>{o.label}</span>
              </label>
            );
          })}
        </div>
      )}
      {!result.ok && !result.empty && (
        <div className="cs-note warn ty-error" role="alert">
          <TriangleAlert />
          <span>Line {result.line}, column {result.col}: {result.message} <button type="button" className="link-btn" title="Put the cursor in the box where the reading stopped" onClick={showPlace}>Show where</button></span>
        </div>
      )}
      {out ? (
        <div className={`codeblock ty-out${result.ok ? "" : " stale"}`} title={result.ok ? undefined : "The type as it was before the mistake"}>
          <div className="codeblock-head">
            <span>{lang.name}{out.types > 1 ? `, ${out.types} types` : ""}</span>
            <button type="button" className="icon-btn" title={copied ? "Copied" : "Copy the type"} onClick={copy}>{copied ? <Check /> : <Copy />}</button>
            <button type="button" className="icon-btn" disabled={!active || !editors} onClick={insert}
              title={active ? `Insert at the cursor in ${file} (in place of what's selected there)` : "Inserts the type at the cursor of the open file. No file is open."}><TextCursorInput /></button>
          </div>
          <CodeLines lang={out.hl} text={code.replace(/\n$/, "")} />
        </div>
      ) : !result.ok && result.empty && (
        <div className="ty-empty">The type shows here as you type. Lists of objects become one type that fits them all, and what's nested gets a type of its own.</div>
      )}
    </div>
  );
}

/** The language, picked from a menu as the model is (ModelMenu.tsx): a find field, groups, a tick on the chosen one;
 *  the arrow keys and Enter work from the find field. */
function LangMenu({ value, onChange }: { value: LangId; onChange: (id: LangId) => void }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState(""), [up, setUp] = useState(false), [at, setAt] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu || !wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      const upward = r.top > window.innerHeight - r.bottom;
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120)}px`);
      const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
      menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); wrap.current?.querySelector<HTMLElement>(".model-btn")?.focus(); } };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [open]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = LANGS.filter((l) => words.every((w) => `${l.name} ${l.group}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((l) => l.group))];
  const picked = LANGS.find((l) => l.id === value) || LANGS[0];
  const show = () => { setFind(""); setAt(Math.max(0, LANGS.findIndex((l) => l.id === value))); setOpen(true); };
  const choose = (id: LangId) => { onChange(id); setOpen(false); wrap.current?.querySelector<HTMLElement>(".model-btn")?.focus(); };
  useEffect(() => { if (open) wrap.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" }); }, [open, at]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (shown.length) setAt((a) => (a + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length); }
    else if (e.key === "Enter") { e.preventDefault(); const l = shown[Math.min(at, shown.length - 1)]; if (l) choose(l.id); }
  };
  return (
    <div className="menu-wrap ty-lang" ref={wrap}>
      <button type="button" className={`cp-tool model-btn${open ? " open" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); show(); } }}
        title="The language the type is written in">
        <span>{picked.name}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <input className="menu-find" autoFocus placeholder="Find a language…" value={find} spellCheck={false} onKeyDown={keys} onChange={(e) => { setFind(e.target.value); setAt(0); }} />
          <div className="menu-list">
            {groups.map((g) => (
              <div key={g}>
                <div className="menu-head"><span>{g}</span></div>
                {shown.filter((l) => l.group === g).map((l) => {
                  const i = shown.indexOf(l);
                  return (
                    <button type="button" key={l.id} role="option" aria-selected={l.id === value} className={`menu-item${l.id === value ? " on" : ""}${i === at ? " at" : ""}`} onMouseMove={() => setAt(i)} onClick={() => choose(l.id)}>
                      <span className="grow">{l.name}</span>{l.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  );
                })}
              </div>
            ))}
            {!shown.length && <div className="menu-empty">No language fits that.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
