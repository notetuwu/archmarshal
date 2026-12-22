// The head of a project's page: the project's name (a click goes to its Overview), the chat in front (ChatSwitch.tsx),
// splitting its tile right or down, the tests' and the automations' buttons, and the project's menu (HeadMenu.tsx).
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
  /** With the project's own side bar: what the page shows, and whether the name is needed here (`named`: that bar is
   *  away for now). */
  inside?: { shows: ProjectShows; setShows: (s: ProjectShows) => void; named: boolean };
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
      {(!inside || inside.named || at === HOME) && (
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
      {/* (With the project's own side bar the head is quieter: these are in the menu.) */}
      {!inside &&
        splits.map((x) => (
          <button
            key={x.edge}
            type="button"
            className="icon-btn pj-head-split"
            disabled={!canTile}
            title={canTile ? x.name : t("head.splitOffTip")}
            onClick={x.does}
          >
            <x.icon />
          </button>
        ))}
      {tests && <TestsButton project={project.id} tests={tests} show={showTests} onSettings={onTests} />}
      <AutomationsButton project={project.id} onOpen={menu.onAutomations} />
      <HeadMenu folder={project.folder} onTests={onTests} {...menu} splits={inside && canTile ? splits : []} />
      {/* (Last, so it stays under the pointer whichever part of the page the head stands over.) */}
      {inside && <ShowSwitch shows={inside.shows} setShows={inside.setShows} />}
    </div>
  );
}
