// Going from one project straight to another, from the head of a project's own side bar (CodeSpace/InsideHead.tsx): its
// name opens a menu of all projects, and under it stand the ones opened lately, each with a tiny mark for what its chats are doing.
import { Check, ChevronDown, LoaderCircle, Pin, PinOff, X } from "lucide-react";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectSummary } from "../../shared/projects";
import { keysOf, label } from "../commands";
import { Pop, openMenu, under, type Place } from "../ContextMenu";
import { loopRun, useLoops } from "../loop/loop";
import { projectClosed, useOpenProjects } from "./openOnes";
import { RunMark, helpersOf, stateOfAll } from "./parts";
import { ProjectIcon } from "./ProjectIcon";
import { Projects, pinProject } from "./runs";
import "./switch.css";

/** The project's first letters, where it has no icon of its own: six plain folders say nothing. */
const letters = (name: string) => {
  const words = name.split(/[\s_.-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
};

/** What a project's chats are doing, as one; "done" when nothing goes on and one the person started has finished since
 *  the project was last on the screen (never for the one shown: `here`). */
function useStates(here: string) {
  const { runs } = useContext(Projects),
    loops = useLoops(),
    { left } = useOpenProjects();
  return (p: ProjectSummary) => {
    const run = (id: string) => loopRun(id, runs[id], loops[id]);
    const s = stateOfAll(p, (id) => run(id)?.state);
    if (s !== "idle" || p.id === here || !left[p.id]) return s;
    return helpersOf(p).own.some((c) => (run(c.id)?.since || 0) > left[p.id]) ? "done" : s;
  };
}

const MARK = { working: <LoaderCircle className="spin" />, done: <Check />, waiting: "?", error: "!" };

/** The project's name; a click lists them all. */
export function ProjectName({ id, name, folder }: { id: string; name: string; folder: string }) {
  const { t } = useTranslation("projects");
  const { projects, openProject } = useContext(Projects);
  const state = useStates(id);
  const [at, setAt] = useState<Place | null>(null);
  return (
    <>
      <button
        type="button"
        className={`ins-name${at ? " open" : ""}`}
        title={`${t("switch.tip")}\n${folder}`}
        aria-haspopup="menu"
        aria-expanded={!!at}
        // (Before the menu hears of the press and closes: a second click closes it for good.)
        onMouseDown={(e) => at && e.stopPropagation()}
        onClick={(e) => setAt(at ? null : under(e.currentTarget))}
      >
        <b>{name}</b>
        <ChevronDown />
      </button>
      {at && (
        <Pop at={at} onClose={() => setAt(null)} label={t("switch.all")} className="pj-row-menu">
          {projects.map((p) => {
            const s = state(p);
            return (
              <button
                key={p.id}
                type="button"
                role="menuitem"
                className={`menu-item${p.id === id ? " on" : ""}`}
                onClick={() => {
                  setAt(null);
                  if (p.id !== id) openProject(p.id);
                }}
              >
                <ProjectIcon p={p} open={p.id === id} />
                <span className="grow">{p.name}</span>
                <RunMark run={s === "done" ? undefined : { chatId: "", state: s, since: 0 }} unread={s === "done"} />
              </button>
            );
          })}
        </Pop>
      )}
    </>
  );
}

/** The pinned ones, then those opened lately, once there are two. */
export function ProjectRow({ id }: { id: string }) {
  const { t } = useTranslation("projects");
  const { projects, openProject, refresh } = useContext(Projects);
  const { row: lately } = useOpenProjects();
  const state = useStates(id),
    row = [
      ...projects.filter((p) => p.pinned),
      ...lately.map((x) => projects.find((p) => p.id === x)).filter((p) => !!p && !p.pinned),
    ].filter((p) => !!p);
  if (row.length < 2) return null;
  const key = keysOf("project.last")[0];
  return (
    <div className="pj-row" role="tablist" aria-label={t("switch.recent")}>
      {row.map((p) => {
        const s = state(p);
        const says = s === "idle" ? "" : `\n${t(`switch.${s}`)}`;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={p.id === id}
            aria-label={says ? `${p.name}:${says}` : p.name}
            className={`${s}${p.id === id ? " on" : ""}`}
            title={`${p.name}${says}${key ? `\n${t("switch.lastTip", { key: label(key) })}` : ""}`}
            style={p.color ? { color: p.color } : undefined}
            onClick={() => p.id !== id && openProject(p.id)}
            onContextMenu={(e) =>
              openMenu(e, [
                {
                  icon: p.pinned ? PinOff : Pin,
                  label: t(p.pinned ? "common:contextMenu.unpin" : "common:contextMenu.pin"),
                  run: () => void pinProject(p, refresh),
                },
                p.id !== id && !p.pinned && { icon: X, label: t("switch.takeOut"), run: () => projectClosed(p.id) },
              ])
            }
          >
            {p.icon ? <ProjectIcon p={p} /> : <span>{letters(p.name)}</span>}
            {s !== "idle" && <i aria-hidden="true">{MARK[s]}</i>}
          </button>
        );
      })}
    </div>
  );
}
