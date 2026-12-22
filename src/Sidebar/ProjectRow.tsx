// One project in the left bar, as a line: its name, and at the right whether one of its chats works or waits (else
// how many chats it has); its menu ("…") under the pointer. Double-click or F2 renames it in place.
import { useTranslation } from "react-i18next";
import { Ellipsis } from "lucide-react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import { ProjectIcon } from "../projects/ProjectIcon";
import { RunMark } from "../projects/parts";

interface Props {
  p: ProjectSummary;
  /** Its page is the one shown. */
  here: boolean;
  stateOf: (chatId: string) => ChatRun["state"] | undefined;
  naming: string;
  setNaming: (id: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onProjectChat: (project: string) => void;
  onNearProject: (project: string) => void;
  onMenu: (m: { p: ProjectSummary; x: number; y: number }) => void;
}

export function ProjectRow({
  p,
  here,
  stateOf,
  naming,
  setNaming,
  onRenameProject,
  onProjectChat,
  onNearProject,
  onMenu,
}: Props) {
  const { t } = useTranslation("common");
  const state = p.chats.some((c) => stateOf(c.id) === "waiting")
    ? "waiting"
    : p.chats.some((c) => stateOf(c.id) === "working")
      ? "working"
      : p.chats.some((c) => stateOf(c.id) === "error")
        ? "error"
        : "idle";
  const says =
    state === "waiting"
      ? t("sidebar.projectWaiting")
      : state === "working"
        ? t("sidebar.projectWorking")
        : state === "error"
          ? t("sidebar.projectError")
          : "";
  return naming === p.id ? (
    <input
      className="rename"
      autoFocus
      defaultValue={p.name}
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const now = e.currentTarget.value.trim();
        setNaming("");
        if (now && now !== p.name) onRenameProject(p.id, now);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setNaming("");
      }}
    />
  ) : (
    <div
      role="button"
      tabIndex={0}
      className={`nav row pj-side-head${here ? " on" : ""}`}
      title={`${p.name}${says ? `\n${says}` : ""}\n${p.folder}`}
      onPointerEnter={() => onNearProject(p.id)}
      onClick={() => onProjectChat(p.id)}
      onDoubleClick={() => setNaming(p.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ p, x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") onProjectChat(p.id);
        if (e.key === "F2") setNaming(p.id);
      }}
    >
      <ProjectIcon p={p} open={here} className="pj-folder" />
      <span className="grow">{p.name}</span>
      <span className="row-time">
        {state === "idle" ? (
          <span title={t("sidebar.chatCount", { count: p.chats.length })}>{p.chats.length || ""}</span>
        ) : (
          <RunMark run={{ chatId: "", state, since: 0, doing: says }} />
        )}
      </span>
      <span className="row-acts">
        <button
          className="icon-btn"
          title={t("sidebar.projectMenuTip")}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onMenu({ p, x: r.left, y: r.bottom + 4 });
          }}
        >
          <Ellipsis />
        </button>
      </span>
    </div>
  );
}
