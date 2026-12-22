// What the project shows, in its head: the chat, both, or the code (useShows.ts), as three small icon buttons.
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { CodeXml, MessageSquare, PanelLeft, PanelRight } from "lucide-react";
import type { ProjectShows } from "../../../shared/theme";
import { InsideProject } from "../inside";

const WAYS = [
  { id: "chat", icon: MessageSquare, tip: "head.showChat" },
  { id: "both", icon: PanelRight, tip: "head.showBoth" },
  { id: "code", icon: CodeXml, tip: "head.showCode" },
] as const;

export function ShowSwitch({ shows, setShows }: { shows: ProjectShows; setShows: (s: ProjectShows) => void }) {
  const { t } = useTranslation("projects");
  const left = useContext(InsideProject).layout.chatSide === "left";
  return (
    <div className="pj-shows" role="group" aria-label={t("head.showAria")}>
      {WAYS.map((w) => {
        const Icon = w.id === "both" && left ? PanelLeft : w.icon;
        return (
          <button
            key={w.id}
            type="button"
            className={`icon-btn${shows === w.id ? " on" : ""}`}
            aria-pressed={shows === w.id}
            title={t(w.tip)}
            onClick={() => setShows(w.id)}
          >
            <Icon />
          </button>
        );
      })}
    </div>
  );
}
