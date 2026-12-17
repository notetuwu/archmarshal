// The head's switcher on a project's page: the chat in front's name (a click lists the project's chats to go to one,
// ChatMenu.tsx; a double click renames it), or on the Overview how many chats are open.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, House, Pencil } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { keysOf, label } from "../../commands";
import { ChatMenu, type ChatGroup } from "../ChatMenu";
import { RenameField } from "../Rename";
import { RunMark } from "../parts";
import { HOME } from "./types";

export function ChatSwitch({
  at,
  runs,
  chatOf,
  titleOf,
  renameOf,
  openCount,
  switchGroups,
  goTo,
  goHome,
}: {
  /** The tab in front of the focused tile. */
  at: string;
  runs: Record<string, ChatRun>;
  chatOf: (key: string) => string;
  titleOf: (key: string) => string;
  renameOf: (key: string) => ((title: string) => void) | undefined;
  /** How many chats are open as tabs. */
  openCount: number;
  switchGroups: () => ChatGroup[];
  goTo: (key: string) => void;
  goHome: () => void;
}) {
  const { t } = useTranslation("projects");
  const [naming, setNaming] = useState(false);
  const [switching, setSwitching] = useState<HTMLElement | null>(null);
  const goKey = keysOf("project.goToChat")[0];
  return (
    <>
      {at !== HOME && (
        <>
          <ChevronRight className="pj-head-sep" />
          {naming && renameOf(at) ? (
            <span className="pj-head-chat">
              <RunMark run={runs[chatOf(at)]} />
              <RenameField
                title={titleOf(at)}
                onDone={(n) => {
                  setNaming(false);
                  if (n) renameOf(at)!(n);
                }}
              />
            </span>
          ) : (
            <button
              type="button"
              className={`pj-head-chat pj-head-switch${switching ? " open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={!!switching}
              title={[
                titleOf(at),
                goKey ? t("head.switchKeyTip", { key: label(goKey) }) : t("head.switchTip"),
                renameOf(at) ? t("head.renameHint") : "",
              ]
                .filter(Boolean)
                .join("\n")}
              onClick={(e) => {
                const b = e.currentTarget;
                setSwitching((w) => (w ? null : b));
              }}
              onDoubleClick={() => {
                if (renameOf(at)) {
                  setSwitching(null);
                  setNaming(true);
                }
              }}
            >
              <RunMark run={runs[chatOf(at)]} />
              <span className="pj-head-title">{titleOf(at)}</span>
              <ChevronDown className="pj-head-down" />
            </button>
          )}
        </>
      )}
      {at === HOME && openCount > 0 && (
        <button
          type="button"
          className={`pj-head-switch quiet${switching ? " open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={!!switching}
          title={goKey ? t("head.switchKeyTip", { key: label(goKey) }) : t("head.switchTip")}
          onClick={(e) => {
            const b = e.currentTarget;
            setSwitching((w) => (w ? null : b));
          }}
        >
          <span className="pj-head-title">{t("head.openChats", { count: openCount })}</span>
          <ChevronDown className="pj-head-down" />
        </button>
      )}
      {switching && (
        <ChatMenu
          anchor={switching}
          label={t("head.menuAria")}
          groups={switchGroups()}
          onPick={(e) => goTo(e.key)}
          onClose={() => setSwitching(null)}
          foot={[
            { icon: <House />, label: t("head.overview"), run: goHome },
            ...(at !== HOME && renameOf(at)
              ? [{ icon: <Pencil />, label: t("head.renameChat"), run: () => setNaming(true) }]
              : []),
          ]}
        />
      )}
    </>
  );
}
