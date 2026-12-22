// The head of code mode's side bar: the folder's name (a click picks another, unless the chat is bound to it), the
// tabs with their counts, and the button that folds the side bar to a rail.
import { useTranslation } from "react-i18next";
import { ChevronDown, Folder, LoaderCircle, PanelLeftClose } from "lucide-react";
import { folderName } from "../files";
import type { Core } from "./core";
import { tabsMenu } from "./hiddenTabs";

export function SideHead({ c, folder }: { c: Core; folder: string }) {
  const { t } = useTranslation("code");
  const { locked, named, setPicking, sideTabs, changes, office, badges, sideTab, withKey, showSide, busy, setRailed } =
    c;
  return (
    <>
      {/* (The folder's name, unless the page's head already says it: a project named as its folder.) */}
      {!(locked && named && named.trim().toLowerCase() === folderName(folder).toLowerCase()) && (
        <div className="cs-side-top">
          {locked ? (
            <span className="cs-folder" title={`${folder}\n${t("codeSpace.folder.lockedTip")}`}>
              <Folder />
              <b>{folderName(folder)}</b>
            </span>
          ) : (
            <button
              type="button"
              className="cs-folder"
              title={`${folder}\n${t("codeSpace.folder.changeTip")}`}
              onClick={() => setPicking(true)}
            >
              <Folder />
              <b>{folderName(folder)}</b>
              <ChevronDown />
            </button>
          )}
        </div>
      )}
      <div className="cs-side-strip">
        <div
          className="cs-side-tabs"
          role="tablist"
          aria-label={t("codeSpace.sideAria")}
          onContextMenu={(e) => tabsMenu(e, c)}
        >
          {sideTabs.map((x) => {
            const n = x.id === "git" ? changes : x.id === "office" ? office!.badge : badges[x.id] || 0;
            return (
              <button
                type="button"
                key={x.id}
                role="tab"
                aria-selected={sideTab === x.id}
                className={`cs-side-tab${sideTab === x.id ? " on" : ""}`}
                title={withKey(t(x.name), x.command)}
                onClick={() => showSide(x.id)}
                onContextMenu={(e) => tabsMenu(e, c, x.id)}
              >
                <x.icon />
                {n > 0 && <b>{n > 99 ? "99+" : n}</b>}
              </button>
            );
          })}
        </div>
        <div className="cs-side-acts">
          {busy && (
            <span className="cs-working" title={t("codeSpace.workingTip")}>
              <LoaderCircle className="spin" />
            </span>
          )}
          <button type="button" className="icon-btn" title={t("codeSpace.collapseTip")} onClick={() => setRailed(true)}>
            <PanelLeftClose />
          </button>
        </div>
      </div>
    </>
  );
}
