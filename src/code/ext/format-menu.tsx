// The formatter of a kind of file, where the person sees and changes it: the status bar's item (which formatter this
// file would be formatted with now, and a menu of the ones that can format it, with "Format the file now" and "Format
// when saving" at its foot) and Settings → Code editor → Formatting's "Formatter by kind of file". The choice itself
// is ./format-choice.ts; ./format.ts honours it. Nothing of the editor is loaded here.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKey, type RefObject } from "react";
import { AlignLeft, Check, ChevronDown, Undo2 } from "lucide-react";
import { keysOf, label, run } from "../../commands";
import type { Editors } from "../cm";
import type { LspInfo } from "../lsp";
import { setAutoSave, useAutoSave } from "../autosave";
import { formattedBy } from "./format-store";
import {
  choicesOf, choiceSaid, dirOf, extOf, fixIt, formattersFor, langName, langOf, prettierIn, PRETTIER_KNOWS, serverBy, serverCan, serverName, serverOf,
  setChoice, useChoices, useFormatVersion, type Choice, type Entry, type ServerNow,
} from "./format-choice";
import "../css/format.css";

/** The box of the nearest part around `el` that cuts off what leaves it (else the window). */
function clipOf(el: HTMLElement): { top: number; bottom: number; left: number; right: number } {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/auto|scroll|hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) {
      // (Inside its borders and scrollbars: what reaches past those makes it scroll sideways.)
      const r = p.getBoundingClientRect(), left = r.left + p.clientLeft, top = r.top + p.clientTop;
      return { top: Math.max(0, top), bottom: Math.min(innerHeight, top + p.clientHeight), left: Math.max(0, left), right: Math.min(innerWidth, left + p.clientWidth) };
    }
  }
  return { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
}

/** A menu's open state, its side (whichever has more room) and its keys: Escape and a click elsewhere close it, the
 *  arrows go from entry to entry. As the model menu (src/ModelMenu.tsx). */
function useMenu(wrap: RefObject<HTMLDivElement | null>, prefer: "up" | "down", fixed = false) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(prefer === "up");
  const byKey = useRef(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); wrap.current?.querySelector<HTMLElement>(":scope > button")?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open, wrap]);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      // (The room is what the nearest part that cuts off its content shows: Settings' scrolling body. A `fixed` menu,
      // the status bar's, which cuts off what leaves it, floats over the window instead, placed by hand.)
      const r = wrap.current!.getBoundingClientRect(), box = fixed ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : clipOf(wrap.current!);
      const above = r.top - box.top, below = box.bottom - r.bottom, fits = menu.offsetHeight + 16;
      const upward = prefer === "up" ? above >= fits || above > below : !(below >= fits || below > above);
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max(upward ? above - 8 : below - 8, 120)}px`);
      if (fixed) {
        menu.style.position = "fixed";
        menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = upward ? "auto" : `${r.bottom + 6}px`;
        menu.style.bottom = upward ? `${innerHeight - r.top + 6}px` : "auto";
        return;
      }
      const over = r.left + menu.offsetWidth - (box.right - 8);
      menu.style.setProperty("--menu-left", over > 0 ? `${-Math.max(0, Math.min(over, r.left - box.left - 8))}px` : "0px");
    };
    fit();
    // (Opened from the keyboard, the keyboard goes to the chosen entry, so Enter works at once; with the pointer, to
    // the menu itself, so the arrows work without a ring and a tooltip on an entry nobody pointed at.)
    const first = byKey.current ? wrap.current.querySelector<HTMLElement>(".menu .menu-item.on") || wrap.current.querySelector<HTMLElement>(".menu .menu-item") : wrap.current.querySelector<HTMLElement>(".menu");
    first?.focus({ preventScroll: true });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, wrap, prefer]);
  const keys = (e: ReactKey) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu .menu-item") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  };
  /** The button's click (a click with no pointer, `detail` 0, came from Enter or Space). */
  const toggle = (e: { detail: number }) => { byKey.current = e.detail === 0; setOpen((o) => !o); };
  return { open, setOpen, up, keys, toggle };
}

/** One formatter in a menu: ticked when it's the choice; greyed, with what to do, when it can't be used now. */
function Item({ e, on, onPick }: { e: Entry; on: boolean; onPick: (e: Entry) => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} aria-disabled={e.off ? true : undefined} className={`menu-item${on ? " on" : ""}${e.off ? " off" : ""}`}
      title={e.off || (e.choice === "auto" ? `Formatted by itself: ${e.hint}` : `Always ${e.choice === "prettier" ? "Prettier" : e.by || e.name} for this kind of file, when it can`)}
      onClick={() => onPick(e)}>
      <span className="grow">{e.name}<small className="menu-hint"> {e.hint}</small></span>
      {on ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
}

/** The status bar's formatter, beside the language's name. `at`: where the file is (for whose Prettier). */
export function FormatStatus({ path, at, editors, lsp, say }: { path: string; at: { root: string; rel: string } | null; editors: Editors | null; lsp: LspInfo | null; say?: (text: string, ok?: boolean) => void }) {
  useFormatVersion();
  const saving = useAutoSave();
  const wrap = useRef<HTMLDivElement>(null);
  const m = useMenu(wrap, "up", true);
  const lang = langOf(path), knows = PRETTIER_KNOWS.has(extOf(path));
  const dir = at?.root ? dirOf(at) : null;
  const info = knows && dir ? prettierIn(dir) : null;
  // (Asked again each time the menu opens: Prettier may have been added to the folder meanwhile.)
  useEffect(() => { if (m.open && knows && dir) prettierIn(dir, true); }, [m.open, knows, dir]);
  const sid = lang && serverOf(lang.id), can = serverCan(editors?.viewOf(path) ?? null);
  const server: ServerNow | null = !sid ? null : lsp && lsp.server === sid
    ? { id: sid, state: lsp.state, format: can?.connected ? can.format : null, message: lsp.message }
    : { id: sid, state: "none", format: null };
  const f = lang ? formattersFor(path, knows && !dir ? false : info, server) : null;
  if (!f || !lang) return null;
  const keys = keysOf("editor.format")[0];
  const chosen = f.entries.find((e) => e.choice === f.choice);
  const tip = [
    f.now ? `${lang.name} files are formatted with ${f.now.full}` : `Nothing here formats ${lang.name} files now`,
    f.choice === "auto" ? " (by itself: Prettier when there is one, else the language server)." : f.unmet ? "." : ` (you picked ${chosen?.name || "it"}).`,
    f.unmet ? ` You picked ${f.choice === "prettier" ? "Prettier" : serverBy(sid)}, which can't be used now, so they're formatted by themselves.` : "",
    formattedBy(path) ? ` ${formattedBy(path)}` : "",
    " Click to pick the formatter.",
  ].join("");
  const pickIt = (e: Entry) => {
    if (e.off) { m.setOpen(false); if (e.fix) fixIt(e.fix, { restart: () => editors?.lspRestart(path), install: () => editors?.lspInstall(path) }); else say?.(e.off); return; }
    m.setOpen(false);
    if (e.choice !== f.choice) { setChoice(lang.id, e.choice); say?.(choiceSaid(lang.name, e.choice, sid), true); }
  };
  const formatNow = () => { m.setOpen(false); const v = editors?.viewOf(path); if (v) { run("editor.format", v); v.focus(); } };
  return (
    <div className="menu-wrap cs-fmt" ref={wrap}>
      <button type="button" className={`cs-status-btn cs-fmt-btn${m.open ? " open" : ""}`} title={tip} aria-haspopup="menu" aria-expanded={m.open} onClick={m.toggle}>
        <AlignLeft />{f.now ? f.now.name : "No formatter"}
      </button>
      {m.open && (
        <div className={`menu cs-fmt-menu ${m.up ? "up" : "down"}`} role="menu" tabIndex={-1} aria-label={`The formatter for ${lang.name} files`} onKeyDown={m.keys}>
          <div className="menu-list">
            <div className="menu-head"><span>Format {lang.name} files with</span></div>
            {f.entries.map((e) => <Item key={e.choice} e={e} on={e.choice === f.choice} onPick={pickIt} />)}
            {f.entries.length === 1 && <div className="menu-empty">Nothing here formats {lang.name} files: Prettier doesn't know them{sid ? `, and ${serverBy(sid)} doesn't format` : ""}.</div>}
            {f.unmet && <div className="menu-ask warn">{f.choice === "prettier" ? "Prettier" : serverName(sid || "")} can't format this file now, so it's formatted by itself{f.now ? `, with ${f.now.full}` : ""}.</div>}
          </div>
          <button type="button" role="menuitem" className="menu-item foot" title="Formats this file with the formatter above" onClick={formatNow}>
            <AlignLeft /><span className="grow">Format the file now</span>{keys && <span className="cap">{label(keys)}</span>}
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={saving.format} className={`menu-item cs-fmt-save${saving.format ? " on" : ""}`}
            title={saving.format ? "Each file is formatted as it's saved (by hand or by itself). Click to stop that." : "Files are formatted only when you ask. Click to have each formatted as it's saved."}
            onClick={() => setAutoSave({ format: !saving.format })}>
            <span className="grow">Format when saving</span><i />
          </button>
        </div>
      )}
    </div>
  );
}

const choiceName = (lang: string, c: Choice) => (c === "auto" ? "By itself" : c === "prettier" ? "Prettier" : serverName(serverOf(lang) || ""));

/** Settings → Code editor → Formatting: the kinds of file with a formatter of their own, each with its menu and a way
 *  back to by itself. */
export function FormatterKinds() {
  const choices = useChoices();
  const langs = Object.keys(choices).sort((a, b) => langName(a).localeCompare(langName(b)));
  const keys = keysOf("editor.pickFormatter")[0];
  return (
    <div className="box links cs-fmt-kinds">
      <div className="lsp-row">
        <span className="lsp-name"><b>Formatter by kind of file</b><small className="muted">{langs.length ? "Every other kind is formatted by itself: Prettier when there is one, else the language server." : "Every kind of file is formatted by itself: Prettier when there is one, else the language server."}</small></span>
        <span className="lsp-state">
          {langs.map((l) => (
            <span className="cs-fmt-kind" key={l}>
              <span className="cs-fmt-kind-name" title={`${langName(l)} files ("${l}")`}>{langName(l)}</span>
              <KindMenu lang={l} choice={choices[l]} />
              <button type="button" className="icon-btn" title={`Back to by itself for ${langName(l)} files: Prettier when there is one, else the language server`} onClick={() => setChoice(l, "auto")}><Undo2 /></button>
            </span>
          ))}
          {!langs.length && <small className="muted">None has a formatter of its own. To pick one for a kind of file, open such a file and click the formatter's name in the status bar, or use "Pick the formatter for this kind of file"{keys ? ` (${label(keys)})` : ""} in the command palette.</small>}
        </span>
        <span className="lsp-acts" />
      </div>
    </div>
  );
}
/** One kind's choice, as a menu. */
function KindMenu({ lang, choice }: { lang: string; choice: Choice }) {
  const wrap = useRef<HTMLDivElement>(null);
  const m = useMenu(wrap, "down");
  return (
    <div className="menu-wrap" ref={wrap}>
      <button type="button" className={`btn small cs-fmt-pick${m.open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={m.open} title={`The formatter for ${langName(lang)} files`} onClick={m.toggle}>
        <span>{choiceName(lang, choice)}</span><ChevronDown />
      </button>
      {m.open && (
        <div className={`menu ${m.up ? "up" : "down"}`} role="menu" tabIndex={-1} aria-label={`The formatter for ${langName(lang)} files`} onKeyDown={m.keys}>
          <div className="menu-list">
            {choicesOf(lang).map((c) => (
              <button type="button" key={c} role="menuitemradio" aria-checked={c === choice} className={`menu-item${c === choice ? " on" : ""}`} onClick={() => { m.setOpen(false); setChoice(lang, c); }}>
                <span className="grow">{choiceName(lang, c)}{c === "auto" && <small className="menu-hint"> Prettier, else the language server</small>}{c === "server" && <small className="menu-hint"> language server</small>}</span>
                {c === choice ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
