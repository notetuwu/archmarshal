// The formatter of a kind of file, where the person sees and changes it: the status bar's item (which formatter this
// file would be formatted with now, and a menu of the ones that can format it, with "Format the file now" and "Format
// when saving" at its foot) and Settings → Code editor → Formatting's "Formatter by kind of file". The choice itself
// is ./format-choice.ts; ./format.ts honours it. Nothing of the editor is loaded here.
import i18n from "i18next";
import { collator } from "../../i18n/format";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKey, type RefObject } from "react";
import { AlignLeft, Check, ChevronDown, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { keysOf, label, run } from "../../commands";
import type { Editors } from "../cm";
import type { LspInfo } from "../lsp";
import { setAutoSave, useAutoSave } from "../autosave";
import { formattedBy } from "./format-store";
import {
  choicesOf,
  choiceSaid,
  dirOf,
  extOf,
  fixIt,
  formattersFor,
  langName,
  langOf,
  prettierIn,
  PRETTIER_KNOWS,
  serverCan,
  serverName,
  serverOf,
  setChoice,
  useChoices,
  useFormatVersion,
  type Choice,
  type Entry,
  type ServerNow,
} from "./format-choice";
import "../css/format.css";

/** The box of the nearest part around `el` that cuts off what leaves it (else the window). */
function clipOf(el: HTMLElement): { top: number; bottom: number; left: number; right: number } {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/auto|scroll|hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) {
      // (Inside its borders and scrollbars: what reaches past those makes it scroll sideways.)
      const r = p.getBoundingClientRect(),
        left = r.left + p.clientLeft,
        top = r.top + p.clientTop;
      return {
        top: Math.max(0, top),
        bottom: Math.min(innerHeight, top + p.clientHeight),
        left: Math.max(0, left),
        right: Math.min(innerWidth, left + p.clientWidth),
      };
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
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrap.current?.querySelector<HTMLElement>(":scope > button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open, wrap]);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      // (The room is what the nearest part that cuts off its content shows: Settings' scrolling body. A `fixed` menu,
      // the status bar's, which cuts off what leaves it, floats over the window instead, placed by hand.)
      const r = wrap.current!.getBoundingClientRect(),
        box = fixed ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : clipOf(wrap.current!);
      const above = r.top - box.top,
        below = box.bottom - r.bottom,
        fits = menu.offsetHeight + 16;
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
      menu.style.setProperty(
        "--menu-left",
        over > 0 ? `${-Math.max(0, Math.min(over, r.left - box.left - 8))}px` : "0px",
      );
    };
    fit();
    // (Opened from the keyboard, the keyboard goes to the chosen entry, so Enter works at once; with the pointer, to
    // the menu itself, so the arrows work without a ring and a tooltip on an entry nobody pointed at.)
    const first = byKey.current
      ? wrap.current.querySelector<HTMLElement>(".menu .menu-item.on") ||
        wrap.current.querySelector<HTMLElement>(".menu .menu-item")
      : wrap.current.querySelector<HTMLElement>(".menu");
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
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  };
  /** The button's click (a click with no pointer, `detail` 0, came from Enter or Space). */
  const toggle = (e: { detail: number }) => {
    byKey.current = e.detail === 0;
    setOpen((o) => !o);
  };
  return { open, setOpen, up, keys, toggle };
}

/** One formatter in a menu: ticked when it's the choice; greyed, with what to do, when it can't be used now. */
function Item({ e, on, onPick }: { e: Entry; on: boolean; onPick: (e: Entry) => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={on}
      aria-disabled={e.off ? true : undefined}
      className={`menu-item${on ? " on" : ""}${e.off ? " off" : ""}`}
      title={e.off}
      onClick={() => onPick(e)}
    >
      <span className="grow">
        {e.name}
        <small className="menu-hint"> {e.hint}</small>
      </span>
      {on ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
}

/** The status bar's formatter, beside the language's name. `at`: where the file is (for whose Prettier). */
export function FormatStatus({
  path,
  at,
  editors,
  lsp,
  say,
}: {
  path: string;
  at: { root: string; rel: string } | null;
  editors: Editors | null;
  lsp: LspInfo | null;
  say?: (text: string, ok?: boolean) => void;
}) {
  const { t } = useTranslation("codeTools");
  useFormatVersion();
  const saving = useAutoSave();
  const wrap = useRef<HTMLDivElement>(null);
  const m = useMenu(wrap, "up", true);
  const lang = langOf(path),
    knows = PRETTIER_KNOWS.has(extOf(path));
  const dir = at?.root ? dirOf(at) : null;
  const info = knows && dir ? prettierIn(dir) : null;
  // (Asked again each time the menu opens: Prettier may have been added to the folder meanwhile.)
  useEffect(() => {
    if (m.open && knows && dir) prettierIn(dir, true);
  }, [m.open, knows, dir]);
  const sid = lang && serverOf(lang.id),
    can = serverCan(editors?.viewOf(path) ?? null);
  const server: ServerNow | null = !sid
    ? null
    : lsp && lsp.server === sid
      ? { id: sid, state: lsp.state, format: can?.connected ? can.format : null, message: lsp.message }
      : { id: sid, state: "none", format: null };
  const f = lang ? formattersFor(path, knows && !dir ? false : info, server) : null;
  if (!f || !lang) return null;
  const keys = keysOf("editor.format")[0];
  const picked = f.choice === "prettier" ? "Prettier" : serverName(sid);
  const tip = [
    f.now
      ? t("format.status.tip", { lang: lang.name, formatter: f.now.full })
      : t("format.status.noneTip", { lang: lang.name }),
    ...(f.unmet ? [t("format.status.unmetTip", { choice: picked })] : []),
    ...(formattedBy(path) ? [formattedBy(path)] : []),
  ].join("\n");
  const pickIt = (e: Entry) => {
    if (e.off) {
      m.setOpen(false);
      if (e.fix) fixIt(e.fix, { restart: () => editors?.lspRestart(path), install: () => editors?.lspInstall(path) });
      else say?.(e.off);
      return;
    }
    m.setOpen(false);
    if (e.choice !== f.choice) {
      setChoice(lang.id, e.choice);
      say?.(choiceSaid(lang.name, e.choice, sid), true);
    }
  };
  const formatNow = () => {
    m.setOpen(false);
    const v = editors?.viewOf(path);
    if (v) {
      run("editor.format", v);
      v.focus();
    }
  };
  return (
    <div className="menu-wrap cs-fmt" ref={wrap}>
      <button
        type="button"
        className={`cs-status-btn cs-fmt-btn${m.open ? " open" : ""}`}
        title={tip}
        aria-haspopup="menu"
        aria-expanded={m.open}
        onClick={m.toggle}
      >
        <AlignLeft />
        {f.now ? f.now.name : t("format.status.none")}
      </button>
      {m.open && (
        <div
          className={`menu cs-fmt-menu ${m.up ? "up" : "down"}`}
          role="menu"
          tabIndex={-1}
          aria-label={t("format.forLang", { lang: lang.name })}
          onKeyDown={m.keys}
        >
          <div className="menu-list">
            <div className="menu-head">
              <span>{t("format.pickTitle", { lang: lang.name })}</span>
            </div>
            {f.entries.map((e) => (
              <Item key={e.choice} e={e} on={e.choice === f.choice} onPick={pickIt} />
            ))}
            {f.entries.length === 1 && (
              <div className="menu-empty">{t("format.nothingFormats", { lang: lang.name })}</div>
            )}
            {f.unmet && (
              <div className="menu-ask warn">
                {f.now
                  ? t("format.status.unmetWith", { choice: picked, formatter: f.now.full })
                  : t("format.status.unmet", { choice: picked })}
              </div>
            )}
          </div>
          <button type="button" role="menuitem" className="menu-item foot" onClick={formatNow}>
            <AlignLeft />
            <span className="grow">{t("menu.format")}</span>
            {keys && <span className="cap">{label(keys)}</span>}
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={saving.format}
            className={`menu-item cs-fmt-save${saving.format ? " on" : ""}`}
            onClick={() => setAutoSave({ format: !saving.format })}
          >
            <span className="grow">{t("format.onSave")}</span>
            <i />
          </button>
        </div>
      )}
    </div>
  );
}

const choiceName = (lang: string, c: Choice) =>
  c === "auto" ? i18n.t("codeTools:format.automatic") : c === "prettier" ? "Prettier" : serverName(serverOf(lang));

/** Settings → Code editor → Formatting: the kinds of file with a formatter of their own, each with its menu and a way
 *  back to by itself. */
export function FormatterKinds() {
  const { t } = useTranslation("codeTools");
  const choices = useChoices();
  const langs = Object.keys(choices).sort((a, b) => collator().compare(langName(a), langName(b)));
  return (
    <div className="box links cs-fmt-kinds">
      <div className="lsp-row">
        <span className="lsp-name">
          <b>{t("format.kinds.label")}</b>
          <small className="muted">{langs.length ? t("format.kinds.othersHint") : t("format.kinds.allHint")}</small>
        </span>
        <span className="lsp-state">
          {langs.map((l) => (
            <span className="cs-fmt-kind" key={l}>
              <span className="cs-fmt-kind-name" title={t("format.kinds.langTip", { lang: langName(l), id: l })}>
                {langName(l)}
              </span>
              <KindMenu lang={l} choice={choices[l]} />
              <button
                type="button"
                className="icon-btn"
                title={t("format.kinds.resetTip", { lang: langName(l) })}
                onClick={() => setChoice(l, "auto")}
              >
                <Undo2 />
              </button>
            </span>
          ))}
          {!langs.length && <small className="muted">{t("format.kinds.empty")}</small>}
        </span>
        <span className="lsp-acts" />
      </div>
    </div>
  );
}
/** One kind's choice, as a menu. */
function KindMenu({ lang, choice }: { lang: string; choice: Choice }) {
  const { t } = useTranslation("codeTools");
  const wrap = useRef<HTMLDivElement>(null);
  const m = useMenu(wrap, "down");
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className={`btn small cs-fmt-pick${m.open ? " open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={m.open}
        title={t("format.forLang", { lang: langName(lang) })}
        onClick={m.toggle}
      >
        <span>{choiceName(lang, choice)}</span>
        <ChevronDown />
      </button>
      {m.open && (
        <div
          className={`menu ${m.up ? "up" : "down"}`}
          role="menu"
          tabIndex={-1}
          aria-label={t("format.forLang", { lang: langName(lang) })}
          onKeyDown={m.keys}
        >
          <div className="menu-list">
            {choicesOf(lang).map((c) => (
              <button
                type="button"
                key={c}
                role="menuitemradio"
                aria-checked={c === choice}
                className={`menu-item${c === choice ? " on" : ""}`}
                onClick={() => {
                  m.setOpen(false);
                  setChoice(lang, c);
                }}
              >
                <span className="grow">
                  {choiceName(lang, c)}
                  {c === "auto" && <small className="menu-hint"> {t("format.hint.autoBoth")}</small>}
                  {c === "server" && <small className="menu-hint"> {t("format.hint.server")}</small>}
                </span>
                {c === choice ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
