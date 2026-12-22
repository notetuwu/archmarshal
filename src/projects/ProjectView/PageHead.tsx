// The head of a project's page: the project's name (a click goes to its Overview), the chat in front (ChatSwitch.tsx),
// the tests' and the automations' buttons, and the project's menu (HeadMenu.tsx).
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Columns2, House, Rows2 } from "lucide-react";
import type { ProjectSummary } from "../../../shared/projects";
import type { ProjectShows } from "../../../shared/theme";
import type { ProjectTests } from "../../../shared/tests";
import { canSplit, focusedOf, moveTab, type Space } from "../../code/space";
import { AutomationsButton } from "../automations";
import { TestsButton } from "../tests";
import { ChatSwitch } from "./ChatSwitch";
import { HeadMenu } from "./HeadMenu";
import { ShowSwitch } from "./ShowSwitch";
import { HOME } from "./types";

export function PageHead({
  project,
  inside,
  space,
  setSpace,
  tests,
  showTests,
  onTests,
  switcher,
  menu,
}: {
  project: ProjectSummary;
  /** What the page shows, and whether the name is needed here (`named`: the project's own side bar is away for now). */
  inside: { shows: ProjectShows; setShows: (s: ProjectShows) => void; named: boolean };
  space: Space;
  setSpace: (f: (s: Space) => Space) => void;
  /** The project's tests, when it has a test command; `showTests`: a new number opens their pop-up. */
  tests: ProjectTests | null;
  showTests: number;
  onTests: () => void;
  switcher: ComponentProps<typeof ChatSwitch>;
  menu: Omit<ComponentProps<typeof HeadMenu>, "folder" | "onTests" | "splits">;
}) {
  const { t } = useTranslation("projects");
  const { at, goHome } = switcher;
  const group = focusedOf(space),
    canTile = !!group && at !== HOME && canSplit(space, at, group.id);
  const split = (edge: "right" | "down") => () => group && setSpace((s) => moveTab(s, at, { edge, of: group.id }));
  const splits = [
    { edge: "right", icon: Columns2, name: t("head.splitRight"), does: split("right") },
    { edge: "down", icon: Rows2, name: t("head.splitDown"), does: split("down") },
  ];
  return (
    <div className="pj-head">
      {(inside.named || at === HOME) && (
        <button
          type="button"
          className={`pj-head-name${at === HOME ? " on" : ""}`}
          title={t("head.overviewTip", { folder: project.folder })}
          onClick={goHome}
        >
          <House />
          <b>{project.name}</b>
        </button>
      )}
      <ChatSwitch {...switcher} />
      <span className="fill" />
      {tests && <TestsButton project={project.id} tests={tests} show={showTests} onSettings={onTests} />}
      <AutomationsButton project={project.id} onOpen={menu.onAutomations} />
      <HeadMenu folder={project.folder} onTests={onTests} {...menu} splits={canTile ? splits : []} />
      {/* (Last, so it stays under the pointer whichever part of the page the head stands over.) */}
      <ShowSwitch shows={inside.shows} setShows={inside.setShows} />
    </div>
  );
}
