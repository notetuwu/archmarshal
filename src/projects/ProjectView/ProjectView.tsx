// A project's page. Its head says where you are: the project's name (a click goes to its Overview), and the chat
// that's open (a click lists the project's chats, open or not, to go to one: ChatMenu.tsx). Under it, the folder and
// files at the left (CodeSpace) and the project's chats at the right, tiled like the files (ChatTiles.tsx): one tile
// or several, each with its own tabs. The first tab is the project's home, the Overview (Overview.tsx): where you left
// off, what needs you, a message box that starts a new chat, and all the chats. Follow mode and the files follow the
// chat in the tile that has the focus. A chat that works in a separate copy of the project says so in one line above
// it, with the way to look at what it changed and to bring that into the project.
// The page is left as it was found: the tiles, their tabs, the one in front and the tile that had the focus, when each
// chat was last in sight and the files opened last are kept with the project (keep.ts), so opening it again (after a
// reload, a restart, from another address) lands exactly there.
import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import type { ProjectLayout } from "../../../shared/projects";
import { kept } from "../../code/files";
import { InsideProject } from "../inside";
import { knownLayout, loadLayout, restoreCode } from "../keep";
import { ProjectPage } from "./ProjectPage";
import type { Props } from "./types";
import "../css/overview-head.css";
import "../css/overview-recent.css";
import "../css/overview-find.css";
import "../css/overview-lines.css";
import "../css/chat-switch.css";

/** The page, once it's known how it was left (at once when this page knew it already). */
export function ProjectView(props: Props) {
  const { t } = useTranslation("projects");
  const { project } = props;
  const frame = useContext(InsideProject);
  const [layout, setLayout] = useState<ProjectLayout | null>(() => knownLayout(project.id));
  useEffect(() => {
    if (layout) return;
    let over = false;
    // (The code view's open files and widths come back first, where the browser doesn't have them: it reads them as it starts.)
    loadLayout(project.id).then((l) => {
      if (over) return;
      restoreCode(project.folder, l);
      setLayout(l);
    });
    return () => {
      over = true;
    };
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!layout)
    return (
      <div className="pj pj-wait" hidden={props.hidden}>
        {frame.layout.side === "project" && !frame.out && (
          <div className="pj-wait-side" style={{ width: kept.get("code-side-w", 250) }} />
        )}
        <div className="empty frame-wait">
          <LoaderCircle className="spin" /> {t("page.opening")}
        </div>
      </div>
    );
  return <ProjectPage {...props} layout={layout} />;
}
