// Settings → Language: the language the page is shown in (src/i18n), each language listed in its own name. Kept in
// this browser and followed by its other tabs at once; a chat can change it too (app.language, src/ownSettings.ts).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, useLanguage, type LanguageCode } from "../../i18n";
import "../../code/css/inlineai.css";

export function LanguageSetting() {
  const { t } = useTranslation("settings");
  const now = useLanguage();
  return (
    <div className="box ai-set">
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("language.label")}</span>
          <LanguagePick value={now} onChange={(code) => void setLanguage(code)} />
        </div>
      </div>
      <span className="muted small">{t("language.note")}</span>
    </div>
  );
}

/** The model menu's button and `.menu` (docs/ui.md, "Use this same menu for any other prominent picker"), as
 *  StartSetting's picker. Each language in its own name, with `lang` set so it's read and drawn as that language. */
function LanguagePick({ value, onChange }: { value: LanguageCode; onChange: (code: LanguageCode) => void }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const picked = LANGUAGES.find((l) => l.code === value);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Whichever side has more room, and the room it has: the list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(),
      box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top,
      below = box.bottom - r.bottom,
      upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.focus();
  }, [open]);
  const choose = (code: LanguageCode) => {
    onChange(code);
    setOpen(false);
    wrap.current?.querySelector("button")?.focus();
  };
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu-item") || [])];
    if (!list.length) return;
    e.preventDefault();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + list.length) % list.length].focus();
  };
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span lang={picked?.code}>{picked?.name || t("language.pick")}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox" aria-label={t("language.label")}>
          <div className="menu-list">
            {LANGUAGES.map((l) => (
              <button
                type="button"
                key={l.code}
                role="option"
                lang={l.code}
                aria-selected={l.code === value}
                className={`menu-item${l.code === value ? " on" : ""}`}
                onClick={() => choose(l.code)}
              >
                <span className="grow">{l.name}</span>
                {l.code === value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
