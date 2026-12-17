// The head of a project's page: the project's name (a click goes to its Overview), the chat in front (ChatSwitch.tsx),
// splitting its tile right or down, the tests' button, and the project's menu (HeadMenu.tsx).
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Columns2, House, Rows2 } from "lucide-react";
import type { ProjectSummary } from "../../../shared/projects";
import type { ProjectTests } from "../../../shared/tests";
import { canSplit, focusedOf, moveTab, type Space } from "../../code/space";
import { TestsButton } from "../tests";
import { ChatSwitch } from "./ChatSwitch";
import { HeadMenu } from "./HeadMenu";
import { HOME } from "./types";

export function PageHead({
  project,
  space,
  setSpace,
  tests,
  showTests,
  onTests,
  switcher,
  menu,
}: {
  project: ProjectSummary;
  space: Space;
  setSpace: (f: (s: Space) => Space) => void;
  /** The project's tests, when it has a test command; `showTests`: a new number opens their pop-up. */
  tests: ProjectTests | null;
  showTests: number;
  onTests: () => void;
  switcher: ComponentProps<typeof ChatSwitch>;
  menu: Omit<ComponentProps<typeof HeadMenu>, "folder" | "onTests">;
}) {
  const { t } = useTranslation("projects");
  const { at, goHome } = switcher;
  const group = focusedOf(space),
    canTile = !!group && at !== HOME && canSplit(space, at, group.id);
  return (
    <div className="pj-head">
      <button
        type="button"
        className={`pj-head-name${at === HOME ? " on" : ""}`}
        title={t("head.overviewTip", { folder: project.folder })}
        onClick={goHome}
      >
        <House />
        <b>{project.name}</b>
      </button>
      <ChatSwitch {...switcher} />
      <span className="fill" />
      <button
        type="button"
        className="icon-btn"
        disabled={!canTile}
        title={canTile ? t("head.splitRight") : t("head.splitOffTip")}
        onClick={() => group && setSpace((s) => moveTab(s, at, { edge: "right", of: group.id }))}
      >
        <Columns2 />
      </button>
      <button
        type="button"
        className="icon-btn"
        disabled={!canTile}
        title={canTile ? t("head.splitDown") : t("head.splitOffTip")}
        onClick={() => group && setSpace((s) => moveTab(s, at, { edge: "down", of: group.id }))}
      >
        <Rows2 />
      </button>
      {tests && <TestsButton project={project.id} tests={tests} show={showTests} onSettings={onTests} />}
      <HeadMenu folder={project.folder} onTests={onTests} {...menu} />
    </div>
  );
}
