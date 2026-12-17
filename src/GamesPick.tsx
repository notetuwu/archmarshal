// Settings → Local models → Game mode: the menu of programs running now, to pick one that counts as a game.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "./api";

/** The Pick button and its menu; `extra`: the programs added already (left out of it). */
export function GamesPick({ extra, onAdd }: { extra: string[]; onAdd: (path: string) => void }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false),
    [programs, setPrograms] = useState<{ name: string; path: string }[] | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setPrograms(null);
    api<{ name: string; path: string }[]>("/api/games/running").then(setPrograms, () => setPrograms([]));
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  const fresh = programs?.filter((p) => !extra.some((x) => x.toLowerCase() === p.path.toLowerCase()));
  const add = (p: string) => {
    onAdd(p);
    setOpen(false);
  };
  return (
    <div className="menu-wrap" ref={wrap}>
      <button className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t("gameMode.pick")} <ChevronDown />
      </button>
      {open && (
        <div className="menu up games-menu" role="menu">
          {!fresh ? (
            <span className="menu-head">
              <LoaderCircle className="spin" />
            </span>
          ) : fresh.length ? (
            fresh.map((p) => (
              <button
                key={p.path}
                type="button"
                role="menuitem"
                className="menu-item"
                title={p.path}
                onClick={() => add(p.path)}
              >
                <span>{p.name}</span>
              </button>
            ))
          ) : (
            <span className="menu-head">{t("gameMode.pickNone")}</span>
          )}
        </div>
      )}
    </div>
  );
}
