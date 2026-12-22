// The side bar's other panes: Source control (../git), the panels that are files of their own (../side/; two of them in
// the panel at the bottom of the window, usePanelParts.ts), and a project's office. A panel is made when its tab is first shown, and keeps what's in it after.
import { createPortal } from "react-dom";
import { isPart } from "../../term/panel";
import { GitPanels } from "../git";
import type { Core } from "./core";
import { SIDE_TABS } from "./sideTabs";

export function SidePanes({ c, folder }: { c: Core; folder: string }) {
  const {
    say,
    docs,
    git,
    gitN,
    activeTab,
    active,
    openChange,
    openCommitFile,
    took,
    openFile,
    openAt,
    sideTab,
    sideSeen,
    sideRoots,
    editors,
    getEditors,
    siteN,
    railed,
    isHidden,
    setBadges,
    office,
    inside,
    partEl,
    partShown,
  } = c;
  return (
    <>
      <div className="cs-pane cs-pane-git" data-tab="git" hidden={sideTab !== "git"}>
        <GitPanels
          pane
          say={say}
          unsaved={Object.keys(docs).filter((p) => docs[p]?.dirty)}
          root={folder}
          git={git}
          gitN={gitN}
          file={
            activeTab?.web
              ? activeTab.web.site
                ? null
                : activeTab.web.path
              : activeTab?.at
                ? activeTab.at.file
                : active
          }
          onChange={openChange}
          onCommitFile={openCommitFile}
          onOpen={(p) => {
            took();
            openFile(p, { pin: true, focus: true });
          }}
          onOpenAt={(p, line) => openAt(p, line ? { line } : undefined)}
        />
      </div>
      {inside && (
        <div className="cs-pane" data-tab="chats" hidden={sideTab !== "chats"}>
          {inside.chats}
        </div>
      )}
      {SIDE_TABS.filter((t) => t.Panel && sideSeen.includes(t.id)).map((t) => {
        const below = partEl && isPart(t.id) ? partEl[t.id] : null;
        const body = t.Panel!({
          root: folder,
          roots: sideRoots,
          active: activeTab?.at || activeTab?.web ? null : active,
          open: openAt,
          editors,
          wake: () => void getEditors(),
          say,
          changeN: siteN,
          shown: below ? partShown === t.id : sideTab === t.id && !railed,
          hidden: isHidden,
          badge: (n) => setBadges((b) => ((b[t.id] || 0) === (n || 0) ? b : { ...b, [t.id]: n || 0 })),
        });
        if (below) return createPortal(body, below, t.id);
        return (
          <div className="cs-pane" data-tab={t.id} key={t.id} hidden={sideTab !== t.id}>
            {body}
          </div>
        );
      })}
      {office && sideSeen.includes("office") && (
        <div className="cs-pane" data-tab="office" hidden={sideTab !== "office"}>
          {office.view(sideTab === "office" && !railed)}
        </div>
      )}
    </>
  );
}
