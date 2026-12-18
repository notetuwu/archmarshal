// The status bar's formatter: which formatter this file would be formatted with now, and a menu of the ones that can
// format it, with "Format the file now" and "Format when saving" at its foot. Nothing of the editor is loaded here.
import { useEffect, useRef } from "react";
import { AlignLeft, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { keysOf, label, run } from "../../../commands";
import type { Editors } from "../../cm";
import type { LspInfo } from "../../lsp";
import { setAutoSave, useAutoSave } from "../../autosave";
import { formattedBy } from "./store";
import { dirOf, prettierIn, serverCan, setChoice, useFormatVersion } from "./choice";
import { extOf, FORMATTER, langOf, PRETTIER_KNOWS, serverName, serverOf } from "./langs";
import { choiceSaid, fixIt, formattersFor, type Entry, type ServerNow } from "./formatters";
import { useMenu } from "./useMenu";
import "../../css/format.css";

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

/** The status bar's formatter, beside the language's name. `at`: where the file is (for whose Biome). */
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
  // (Asked again each time the menu opens: Biome may have been added to the folder meanwhile.)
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
  const picked = f.choice === "prettier" ? FORMATTER : serverName(sid);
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
