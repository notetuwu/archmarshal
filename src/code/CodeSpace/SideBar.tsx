// Code mode's side bar: with no folder, a start (open one, or one of the recent ones); else the folder's name, the
// tabs, each tab's pane, and at its foot the branch and whether changes on disk reach the page.
import { useTranslation } from "react-i18next";
import { Folder, FolderOpen, GitBranch, TriangleAlert } from "lucide-react";
import { baseName } from "../files";
import type { Core } from "./core";
import { FilesPane } from "./FilesPane";
import { InsideFoot, InsideHead } from "./InsideHead";
import { SideHead } from "./SideHead";
import { SidePanes } from "./SidePanes";

export function SideBar({ c }: { c: Core }) {
  const { t } = useTranslation("code");
  const { folder, locked, setPicking, info, onFolder, git, changes, link, inside } = c;
  return (
    <nav className="cs-side" aria-label={t("codeSpace.filesAria")}>
      {!folder ? (
        <div className="cs-start">
          <FolderOpen className="cs-start-ico" />
          <b>{t("codeSpace.start.title")}</b>
          <p>{locked ? t("codeSpace.start.locked") : t("codeSpace.start.empty")}</p>
          {!locked && (
            <button type="button" className="btn primary" onClick={() => setPicking(true)}>
              <Folder /> {t("codeSpace.start.open")}
            </button>
          )}
          {!locked && !!info?.recent.length && (
            <div className="cs-recent">
              <div className="menu-head">{t("codeSpace.start.recent")}</div>
              {info.recent.slice(0, 6).map((r) => (
                <button type="button" key={r} className="cs-recent-row" title={r} onClick={() => onFolder(r)}>
                  <Folder />
                  <span>
                    <b>{baseName(r)}</b>
                    <small>{r}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {inside ? <InsideHead c={c} inside={inside} /> : <SideHead c={c} folder={folder} />}
          <FilesPane c={c} folder={folder} />
          <SidePanes c={c} folder={folder} />
          <div className="cs-side-foot">
            {git?.repo ? (
              <span
                className="cs-branch"
                title={
                  changes
                    ? t("codeSpace.branch.changedTip", { branch: git.branch, count: changes })
                    : t("codeSpace.branch.cleanTip", { branch: git.branch })
                }
              >
                <GitBranch />
                <span>{git.branch || t("codeSpace.branch.none")}</span>
                {changes > 0 && <b>{changes}</b>}
              </span>
            ) : (
              <span className="cs-branch" />
            )}
            {link === "off" && (
              <span className="cs-offline" title={t("codeSpace.offline.tip")}>
                <TriangleAlert /> {t("codeSpace.offline.label")}
              </span>
            )}
            {inside && <InsideFoot inside={inside} />}
          </div>
        </>
      )}
    </nav>
  );
}
