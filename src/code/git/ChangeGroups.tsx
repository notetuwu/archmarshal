// The changed files of the Source control tab in their groups (Merge changes, Staged changes, Changes), with what
// their buttons do: stage, unstage, and throw changes away (discard.ts).
import { useTranslation } from "react-i18next";
import { Minus, Plus, Undo2 } from "lucide-react";
import type { GitFile, GitStatus } from "../git-types";
import type { GitPanelsProps, Run } from "./common";
import { discard as discardFiles } from "./discard";
import { Group } from "./Group";

export function ChangeGroups({
  st,
  any,
  busy,
  run,
  tell,
  onChange,
  onOpen,
}: {
  st: GitStatus;
  /** There is something to commit. */
  any: boolean;
  busy: string;
  run: Run;
  tell: (t: string) => void;
  onChange: GitPanelsProps["onChange"];
  onOpen?: GitPanelsProps["onOpen"];
}) {
  const { t } = useTranslation("codeTools");
  const discard = (list: GitFile[], all: boolean) => discardFiles(list, all, { st, run, tell, t });
  const stage = (list: GitFile[] | "all") =>
    run("stage", list === "all" ? { all: true } : { paths: list.map((c) => c.path) }, t("git.doing.staging"));
  const unstage = (list: GitFile[] | "all") =>
    run(
      "unstage",
      list === "all" ? { all: true } : { paths: list.flatMap((c) => (c.from ? [c.path, c.from] : [c.path])) },
      t("git.doing.unstaging"),
    );
  return (
    <div className="gt-changes">
      {st.conflicts.length > 0 && (
        <Group
          id="merge"
          title={t("git.group.merge")}
          list={st.conflicts}
          busy={busy}
          onChange={onChange}
          onOpen={onOpen}
          tools={
            <button
              type="button"
              className="icon-btn"
              disabled={!!busy}
              title={t("git.group.stageConflictsTip")}
              onClick={() => void stage(st.conflicts)}
            >
              <Plus />
            </button>
          }
          acts={(c) => (
            <button
              type="button"
              tabIndex={-1}
              className="icon-btn"
              disabled={!!busy}
              title={t("git.group.stageConflictTip")}
              onClick={() => void stage([c])}
            >
              <Plus />
            </button>
          )}
          onKey={(c, k) => {
            if (k === " ") void stage([c]);
          }}
        />
      )}
      {st.staged.length > 0 && (
        <Group
          id="staged"
          title={t("git.group.staged")}
          list={st.staged}
          busy={busy}
          onChange={onChange}
          onOpen={onOpen}
          tools={
            <button
              type="button"
              className="icon-btn"
              disabled={!!busy}
              title={t("git.group.unstageAllTip")}
              onClick={() => void unstage("all")}
            >
              <Minus />
            </button>
          }
          acts={(c) => (
            <button
              type="button"
              tabIndex={-1}
              className="icon-btn"
              disabled={!!busy}
              title={t("git.group.unstageTip")}
              onClick={() => void unstage([c])}
            >
              <Minus />
            </button>
          )}
          onKey={(c, k) => {
            if (k === " ") void unstage([c]);
          }}
        />
      )}
      {st.changes.length > 0 && (
        <Group
          id="changes"
          title={t("git.group.changes")}
          list={st.changes}
          busy={busy}
          onChange={onChange}
          onOpen={onOpen}
          tools={
            <>
              <button
                type="button"
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.discardAllTip")}
                onClick={() => void discard(st.changes, true)}
              >
                <Undo2 />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.stageAllTip")}
                onClick={() => void stage("all")}
              >
                <Plus />
              </button>
            </>
          }
          acts={(c) => (
            <>
              <button
                type="button"
                tabIndex={-1}
                className="icon-btn"
                disabled={!!busy}
                title={c.x === "U" ? t("git.group.deleteTip") : t("git.group.discardTip")}
                onClick={() => void discard([c], false)}
              >
                <Undo2 />
              </button>
              <button
                type="button"
                tabIndex={-1}
                className="icon-btn"
                disabled={!!busy}
                title={t("git.group.stageTip")}
                onClick={() => void stage([c])}
              >
                <Plus />
              </button>
            </>
          )}
          onKey={(c, k) => {
            if (k === " ") void stage([c]);
            else if (k === "Delete") void discard([c], false);
          }}
        />
      )}
      {!any && (
        <div className="cs-note">
          <span>{st.unborn ? t("git.noFiles") : t("git.noChanges")}</span>
        </div>
      )}
    </div>
  );
}
