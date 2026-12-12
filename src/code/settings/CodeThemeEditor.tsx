// The editor of one of the person's own code themes (Settings → Code editor → Code colours → Make your own): a few
// lines of code in the theme's colours at the left, and at the right each kind of code with its colour, italic and
// bold, then the editor's own colours. A click on a piece of the code goes to the kind that colours it. Every change
// is saved and shown at once, here and in every open file.
import { useEffect, useRef, useState } from "react";
import { Bold, Copy, Italic, Trash2, Undo2, X } from "lucide-react";
import { KINDS, OWN_SAMPLE, UI_PARTS, hex, ownKindOf, ownStack, type OwnLook, type OwnTheme, type UiKey } from "../ext/codeTheme-own";
import { CODE_THEMES, matcherOf, newOwn, removeOwn, saveOwn, setCodeTheme } from "../ext/codeTheme-store";

/** A colour to pick: the swatch opens the browser's own picker, the field takes "#aabbcc" (and how see-through it is,
 *  "#aabbcc80", which the picker keeps). */
function Colour({ value, label, onChange }: { value: string; label: string; onChange: (c: string) => void }) {
  const full = hex(value) || "#000000";
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { setTyped(null); }, [value]);
  return (
    <span className="cte-colour">
      <input type="color" aria-label={`${label}: pick a colour`} title="Pick a colour" value={full.slice(0, 7).toLowerCase()} onChange={(e) => onChange((e.target.value + full.slice(7)).toUpperCase())} />
      <input type="text" className="cte-hex" aria-label={`${label}: the colour as #rrggbb`} spellCheck={false} maxLength={9} value={typed ?? full}
        onChange={(e) => { const v = e.target.value.trim(); setTyped(v); const c = hex(v.startsWith("#") ? v : `#${v}`); if (c) onChange(c); }} onBlur={() => setTyped(null)} />
    </span>
  );
}

export function CodeThemeEditor({ theme, onClose, onEdit }: { theme: OwnTheme; onClose: () => void; /** Another theme is to be edited (a copy that was made). */ onEdit: (id: string) => void }) {
  const [at, setAt] = useState("");
  const rows = useRef<HTMLDivElement>(null);
  const m = matcherOf(theme.id);
  // Changes come many a second while a colour is dragged in the picker: the last one of each frame is saved.
  const waiting = useRef<{ t: OwnTheme; frame: number } | null>(null);
  const save = (t: OwnTheme) => {
    if (waiting.current) { waiting.current.t = t; return; }
    waiting.current = { t, frame: requestAnimationFrame(() => { const w = waiting.current; waiting.current = null; if (w) saveOwn(w.t); }) };
  };
  useEffect(() => () => { const w = waiting.current; if (w) { cancelAnimationFrame(w.frame); saveOwn(w.t); } }, []);
  const now = () => waiting.current?.t || theme;
  const setKind = (id: string, look: OwnLook | null) => { const t = now(), kinds = { ...t.kinds }; if (look && (look.color || look.style !== undefined)) kinds[id] = look; else delete kinds[id]; save({ ...t, kinds }); };
  const setUi = (key: UiKey, c: string | null) => { const t = now(), ui = { ...t.ui }; if (c) ui[key] = c; else delete ui[key]; save({ ...t, ui }); };
  const base = CODE_THEMES.find((t) => t.id === theme.base);
  /** Goes to the row of a kind (a piece of the sample was clicked). */
  const show = (kind: string) => {
    if (!kind) return;
    setAt(kind);
    rows.current?.querySelector<HTMLElement>(`[data-kind="${kind}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    rows.current?.querySelector<HTMLInputElement>(`[data-kind="${kind}"] .cte-hex`)?.focus({ preventScroll: true });
  };
  if (!m) return <div className="cte"><p className="ct-note muted"><span className="dots">Loading the colours</span></p></div>;
  const changed = Object.keys(theme.kinds).length + Object.keys(theme.ui).length;

  return (
    <div className="cte" aria-label={`Your theme ${theme.name}`}>
      <div className="cte-head">
        <input className="cte-name" aria-label="The theme's name" value={theme.name} maxLength={40} placeholder="Its name" onChange={(e) => save({ ...now(), name: e.target.value })} />
        <span className="muted small cte-from" title={`Starts from ${base?.name || "a theme"}: what you don't change is as there`}>Starts from {base?.name || "a theme"}{changed ? ` · ${changed} change${changed === 1 ? "" : "s"}` : ", nothing changed yet"}</span>
        <span className="fill" />
        <button type="button" className="btn small" title="Make another theme that starts as a copy of this one" onClick={() => { const t = newOwn(theme.id); setCodeTheme({ id: t.id }); onEdit(t.id); }}><Copy /> Copy</button>
        <button type="button" className="btn small" disabled={!changed} title="Take back every change: the theme is as the one it started from again" onClick={() => save({ ...now(), kinds: {}, ui: {} })}><Undo2 /> Reset all</button>
        <button type="button" className="btn small" title="Throw this theme away. The theme it started from is used instead." onClick={() => { waiting.current = null; removeOwn(theme.id); onClose(); }}><Trash2 /> Delete</button>
        <button type="button" className="icon-btn" title="Done: close the editor (the theme is saved as you change it)" onClick={onClose}><X /></button>
      </div>
      <div className="cte-body">
        <pre className="cte-sample" style={{ background: m.ui.bg, color: m.ui.fg }} title="Click a piece of the code to change its colour">
          {OWN_SAMPLE.map((line, i) => (
            <div key={i} className={i === 9 ? "cte-line" : undefined} style={i === 9 && m.ui.line ? { background: m.ui.line } : undefined}>
              <i style={{ color: i === 9 ? m.ui.numberActive || m.ui.number : m.ui.number }}>{String(i + 1).padStart(2, " ")}</i>
              {line.map((tok, j) => {
                const l = m.look(ownStack(tok)), kind = ownKindOf(tok);
                const sel = i === 2 && j === 2;
                return <span key={j} role={kind ? "button" : undefined} className={`${kind ? "pick" : ""}${kind && kind === at ? " at" : ""}`}
                  style={{ color: l.color || undefined, fontStyle: l.style & 1 ? "italic" : undefined, fontWeight: l.style & 2 ? 700 : undefined, background: sel ? m.ui.selection : undefined }}
                  onClick={() => show(kind)}>{tok[0]}</span>;
              })}
              {i === 9 && <b style={{ background: m.ui.cursor }} />}
              {line.length === 0 && " "}
            </div>
          ))}
        </pre>
        <div className="cte-rows" ref={rows}>
          <div className="menu-head"><span>The code</span><small>click a piece at the left, or a row here</small></div>
          {KINDS.map((k) => {
            const own = theme.kinds[k.id], l = m.look(k.stack), color = l.color || m.ui.fg;
            const style = (bit: number) => setKind(k.id, { ...own, style: (own?.style ?? l.style & 3) ^ bit });
            return (
              <div key={k.id} data-kind={k.id} className={`cte-row${k.id === at ? " at" : ""}${own ? " own" : ""}`} onFocus={() => setAt(k.id)} onPointerDown={() => setAt(k.id)}>
                <span className="cte-what"><b>{k.name}</b><code style={{ color, fontStyle: l.style & 1 ? "italic" : undefined, fontWeight: l.style & 2 ? 700 : undefined, background: m.ui.bg }}>{k.eg}</code></span>
                <Colour value={color} label={k.name} onChange={(c) => setKind(k.id, { ...own, color: c })} />
                <button type="button" className={`icon-btn cte-style${l.style & 1 ? " on" : ""}`} aria-pressed={!!(l.style & 1)} title={`${k.name} in italics`} onClick={() => style(1)}><Italic /></button>
                <button type="button" className={`icon-btn cte-style${l.style & 2 ? " on" : ""}`} aria-pressed={!!(l.style & 2)} title={`${k.name} in bold`} onClick={() => style(2)}><Bold /></button>
                <button type="button" className="icon-btn cte-back" disabled={!own} title={own ? `Back to ${base?.name || "the theme"}'s own` : "Not changed"} onClick={() => setKind(k.id, null)}><Undo2 /></button>
              </div>
            );
          })}
          <div className="menu-head"><span>The editor</span></div>
          {UI_PARTS.map((p) => (
            <div key={p.key} className={`cte-row${theme.ui[p.key] ? " own" : ""}`}>
              <span className="cte-what"><b>{p.name}</b><small className="muted">{p.about}</small></span>
              <Colour value={m.ui[p.key] || (p.key === "line" ? m.ui.bg : m.ui.fg)} label={p.name} onChange={(c) => setUi(p.key, c)} />
              <span className="cte-gap" />
              <button type="button" className="icon-btn cte-back" disabled={!theme.ui[p.key]} title={theme.ui[p.key] ? `Back to ${base?.name || "the theme"}'s own` : "Not changed"} onClick={() => setUi(p.key, null)}><Undo2 /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
