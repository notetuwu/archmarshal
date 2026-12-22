// A project's menu in the left bar ("…", or a right-click on its line): open it, pin it, rename it, pick its icon and colour, show its folder, or take it
// out of the list (its chats stay).
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, FolderOpen, Pencil, Pin, PinOff, Shapes, Trash2 } from "lucide-react";
import type { ProjectSummary } from "../../shared/projects";
import { revealInExplorer } from "../code/files";
import { Item, Pop } from "../ContextMenu";
import { pickProjectIcon } from "../IconPick";
import { Projects, pinProject } from "../projects/runs";

interface Props {
  menu: { p: ProjectSummary; x: number; y: number };
  setMenu: (m: null) => void;
  setNaming: (id: string) => void;
  onProjectChat: (project: string) => void;
  onDeleteProject: (p: ProjectSummary) => void;
}

export function ProjectMenu({ menu, setMenu, setNaming, onProjectChat, onDeleteProject }: Props) {
  const { t } = useTranslation("common");
  const { refresh } = useContext(Projects);
  const { p } = menu,
    close = () => setMenu(null);
  const does = (run: () => void) => () => {
    close();
    run();
  };
  return (
    <Pop page at={menu} onClose={close} label={t("sidebar.projectMenuTip")}>
      <Item icon={FolderOpen} label={t("contextMenu.open")} hint="Enter" onClick={does(() => onProjectChat(p.id))} />
      <Item
        icon={p.pinned ? PinOff : Pin}
        label={p.pinned ? t("contextMenu.unpin") : t("contextMenu.pin")}
        onClick={does(() => void pinProject(p, refresh))}
      />
      <Item icon={Pencil} label={t("actions.rename")} hint="F2" onClick={does(() => setNaming(p.id))} />
      <Item icon={Shapes} label={t("contextMenu.projectIcon")} onClick={does(() => pickProjectIcon(p, refresh))} />
      <Item
        icon={ExternalLink}
        label={t("contextMenu.showFolder")}
        onClick={does(() => void revealInExplorer(p.folder, "").catch(() => {}))}
      />
      <hr />
      <Item
        icon={Trash2}
        label={t("sidebar.removeProject")}
        title={t("sidebar.removeProjectTip")}
        onClick={does(() => onDeleteProject(p))}
      />
    </Pop>
  );
}
