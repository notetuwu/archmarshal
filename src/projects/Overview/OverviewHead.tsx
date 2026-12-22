// The Overview's head, above the message box that starts a new chat: the project's name (renamed in place), its
// folders, the branch and what changed since the last commit, how many chats work right now, and what happened since
// the person was last here.
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileDiff, Folder, GitBranch, LoaderCircle, Lock, Pencil, TriangleAlert, X } from "lucide-react";
import type { GitState } from "../../../shared/code";
import { folderName, getGit } from "../../code/files";
import { ProjectIcon } from "../ProjectIcon";
import { RenameField } from "../Rename";
import { agoWords } from "./helpers";
import type { HomeProps } from "./types";

/** The head: the project's name, then a line of facts (its folders, the branch and what changed, what works now) and
 *  a line of what happened since the person was last here. `lines`: the project's folders and what's kept from the
 *  model, with the ways to change them. */
export function OverviewHead({
  project,
  runs,
  opened,
  left,
  shown,
  folders,
  hide,
  note,
  onAddFolder,
  onDropFolder,
  onKept,
  onRenameProject,
}: Pick<HomeProps, "project" | "runs" | "opened" | "left" | "shown" | "onRenameProject"> & {
  folders: { path: string; name?: string }[];
  hide: string[];
  note: string;
  onAddFolder: () => void;
  onDropFolder: (path: string) => void;
  onKept: () => void;
}) {
  const { t } = useTranslation("projects");
  const [naming, setNaming] = useState(false);
  const [git, setGit] = useState<GitState | null>(null);
  const working = project.chats.filter((c) => runs[c.id]?.state === "working").length;
  const waiting = project.chats.filter((c) => runs[c.id]?.state === "waiting").length;
  // (Read when it's shown, and again when a chat stops working: it may have changed files.)
  useEffect(() => {
    if (shown) getGit(project.folder).then(setGit, () => setGit(null));
  }, [project.folder, shown, working]);
  const changed = git?.changes.length || 0;
  // What happened since the person was last here: chats that finished, or stopped to wait for them, meanwhile.
  const since = useMemo(() => {
    if (!left) return null;
    let done = 0,
      failed = 0;
    for (const c of project.chats) {
      const r = runs[c.id];
      if (!r || r.since <= Math.max(left, opened[c.id] || 0)) continue;
      if (r.state === "idle") done++;
      else if (r.state === "error") failed++;
    }
    return done || failed ? { done, failed } : null;
  }, [project.chats, runs, left, opened]);
  return (
    <div className="pj-ov-head">
      <div className="pj-ov-title">
        <ProjectIcon p={project} open />
        {naming ? (
          <RenameField
            title={project.name}
            onDone={(n) => {
              setNaming(false);
              if (n) onRenameProject(n);
            }}
          />
        ) : (
          <h1 title={t("overviewHead.nameTip", { name: project.name })} onDoubleClick={() => setNaming(true)}>
            {project.name}
          </h1>
        )}
        {!naming && (
          <button
            type="button"
            className="icon-btn pj-ov-rename"
            title={t("overviewHead.renameTip")}
            onClick={() => setNaming(true)}
          >
            <Pencil />
          </button>
        )}
      </div>
      <div className="pj-ov-facts">
        <span className="pj-ov-fact" title={t("overviewHead.mainFolderTip", { folder: project.folder })}>
          <Folder />
          <span>{folderName(project.folder)}</span>
        </span>
        {folders.map((f) => (
          <span key={f.path} className="pj-ov-fact" title={t("overviewHead.extraFolderTip", { folder: f.path })}>
            <Folder />
            <span>{f.name || folderName(f.path)}</span>
            <button
              type="button"
              className="pj-line-x"
              title={t("head.removeFolderTip")}
              onClick={() => onDropFolder(f.path)}
            >
              <X />
            </button>
          </span>
        ))}
        <button type="button" className="link-btn" title={t("overviewHead.addFolderTip")} onClick={onAddFolder}>
          {t("overviewHead.addFolder")}
        </button>
        {git?.repo && (
          <span className="pj-ov-fact" title={t("overviewHead.branchTip")}>
            <GitBranch />
            <span>{git.branch || t("overviewHead.noBranch")}</span>
          </span>
        )}
        {git?.repo && (
          <span
            className={`pj-ov-fact${changed ? "" : " quiet"}`}
            title={
              changed
                ? git.changes
                    .slice(0, 12)
                    .map((c) => `${c.git} ${c.path}`)
                    .join("\n") + (changed > 12 ? `\n${t("overviewHead.moreChanges", { count: changed - 12 })}` : "")
                : t("overviewHead.noChangesTip")
            }
          >
            <FileDiff />
            <span>{changed ? t("overviewHead.changed", { count: changed }) : t("overviewHead.noChanges")}</span>
          </span>
        )}
        {git && !git.repo && (
          <span className="pj-ov-fact quiet" title={t("overviewHead.noRepoTip")}>
            <GitBranch />
            <span>{t("overviewHead.noRepo")}</span>
          </span>
        )}
        {working > 0 && (
          <span className="pj-ov-fact working">
            <LoaderCircle className="spin" />
            <span>{t("overviewHead.working", { count: working })}</span>
          </span>
        )}
        {waiting > 0 && (
          <span className="pj-ov-fact waiting">
            <span className="row-mark waiting">
              <i />
            </span>
            <span>{t("overviewHead.waiting", { count: waiting })}</span>
          </span>
        )}
        <span className="pj-ov-fact quiet" title={t("overviewHead.privateTip")}>
          <Lock />
          <span>{hide.length ? t("overviewHead.private") : t("overviewHead.noPrivate")}</span>
          <button type="button" className="link-btn" onClick={onKept}>
            {t("overviewHead.change")}
          </button>
        </span>
      </div>
      {since && (
        <p className="pj-ov-since">
          {since.done ? (
            <>
              {t("overviewHead.sinceFinished", { count: since.done, when: agoWords(left) })}
              {since.failed > 0 && <> {t("overviewHead.sinceFailedToo", { count: since.failed })}</>}
            </>
          ) : (
            t("overviewHead.sinceFailed", { count: since.failed, when: agoWords(left) })
          )}
        </p>
      )}
      {note && (
        <p className="pj-ov-note">
          <TriangleAlert />
          <span>{note}</span>
        </p>
      )}
    </div>
  );
}
