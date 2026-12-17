// A project's menu in the left bar ("…"): rename it, or take it out of the list (its chats stay). It closes on a
// click elsewhere or Escape.
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Trash2 } from "lucide-react";
import type { ProjectSummary } from "../../shared/projects";

interface Props {
  menu: { p: ProjectSummary; x: number; y: number };
  setMenu: (m: null) => void;
  setNaming: (id: string) => void;
  onDeleteProject: (p: ProjectSummary) => void;
}

export function ProjectMenu({ menu, setMenu, setNaming, onDeleteProject }: Props) {
  const { t } = useTranslation("common");
  const menuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuEl.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);
  return (
    <div ref={menuEl} className="menu pj-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
      <button
        className="menu-item"
        role="menuitem"
        onClick={() => {
          setNaming(menu.p.id);
          setMenu(null);
        }}
      >
        <Pencil />
        <span className="grow">{t("actions.rename")}</span>
      </button>
      <button
        className="menu-item"
        role="menuitem"
        title={t("sidebar.removeProjectTip")}
        onClick={() => {
          const p = menu.p;
          setMenu(null);
          onDeleteProject(p);
        }}
      >
        <Trash2 />
        <span className="grow">{t("sidebar.removeProject")}</span>
      </button>
    </div>
  );
}
