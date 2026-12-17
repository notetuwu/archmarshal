// The Types tab's language menu: a find field, groups, a tick on the chosen one, as the model menu is.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LANGS, type LangId } from "./types-convert";

/** The language, picked from a menu as the model is (ModelMenu.tsx): a find field, groups, a tick on the chosen one;
 *  the arrow keys and Enter work from the find field. */
export function LangMenu({ value, onChange }: { value: LangId; onChange: (id: LangId) => void }) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(false),
    [find, setFind] = useState(""),
    [up, setUp] = useState(false),
    [at, setAt] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu || !wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      const upward = r.top > window.innerHeight - r.bottom;
      setUp(upward);
      menu.style.setProperty(
        "--menu-room",
        `${Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120)}px`,
      );
      const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
      menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrap.current?.querySelector<HTMLElement>(".model-btn")?.focus();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = LANGS.filter((l) => words.every((w) => `${l.name} ${t(l.group)}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((l) => l.group))];
  const picked = LANGS.find((l) => l.id === value) || LANGS[0];
  const show = () => {
    setFind("");
    setAt(
      Math.max(
        0,
        LANGS.findIndex((l) => l.id === value),
      ),
    );
    setOpen(true);
  };
  const choose = (id: LangId) => {
    onChange(id);
    setOpen(false);
    wrap.current?.querySelector<HTMLElement>(".model-btn")?.focus();
  };
  useEffect(() => {
    if (open) wrap.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" });
  }, [open, at]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length) setAt((a) => (a + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const l = shown[Math.min(at, shown.length - 1)];
      if (l) choose(l.id);
    }
  };
  return (
    <div className="menu-wrap ty-lang" ref={wrap}>
      <button
        type="button"
        className={`cp-tool model-btn${open ? " open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          }
        }}
        title={t("types.langTip")}
      >
        <span>{picked.name}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <input
            className="menu-find"
            autoFocus
            placeholder={t("types.findLang")}
            aria-label={t("types.findLang")}
            value={find}
            spellCheck={false}
            onKeyDown={keys}
            onChange={(e) => {
              setFind(e.target.value);
              setAt(0);
            }}
          />
          <div className="menu-list">
            {groups.map((g) => (
              <div key={g}>
                <div className="menu-head">
                  <span>{t(g)}</span>
                </div>
                {shown
                  .filter((l) => l.group === g)
                  .map((l) => {
                    const i = shown.indexOf(l);
                    return (
                      <button
                        type="button"
                        key={l.id}
                        role="option"
                        aria-selected={l.id === value}
                        className={`menu-item${l.id === value ? " on" : ""}${i === at ? " at" : ""}`}
                        onMouseMove={() => setAt(i)}
                        onClick={() => choose(l.id)}
                      >
                        <span className="grow">{l.name}</span>
                        {l.id === value ? <Check className="tick" /> : <span className="tick" />}
                      </button>
                    );
                  })}
              </div>
            ))}
            {!shown.length && <div className="menu-empty">{t("types.noLang")}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
