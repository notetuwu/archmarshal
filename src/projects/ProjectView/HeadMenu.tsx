// The project's menu in the head of its page (…): its folders (another added, one taken away), its tests' settings, its automations,
// and which files are kept from the model.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Ellipsis, FlaskConical, Folder, FolderPlus, Lock, Workflow, X, type LucideIcon } from "lucide-react";
import type { Project } from "../../../shared/projects";
import { folderName } from "../../code/files";
import { useAway } from "../useAway";

export function HeadMenu({
  folder,
  folders,
  onAddFolder,
  onDropFolder,
  onTests,
  onAutomations,
  onKept,
  splits,
}: {
  /** The project's own folder. */
  folder: string;
  /** Its other folders. */
  folders: NonNullable<Project["folders"]>;
  onAddFolder: () => void;
  onDropFolder: (path: string) => void;
  onTests: () => void;
  onAutomations: () => void;
  onKept: () => void;
  /** Splitting the chat's tile, when the head has no buttons for it. */
  splits: { edge: string; icon: LucideIcon; name: string; does: () => void }[];
}) {
  const { t } = useTranslation("projects");
  const [menu, setMenu] = useState(false),
    menuEl = useAway(menu, () => setMenu(false));
  return (
    <div className="menu-wrap pj-head-more" ref={menuEl}>
      <button
        type="button"
        className={`icon-btn${menu ? " on" : ""}`}
        title={t("head.settingsTip")}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
      >
        <Ellipsis />
      </button>
      {menu && (
        <div className="menu down pj-pop right" role="menu">
          {splits.map((x) => (
            <button
              key={x.edge}
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setMenu(false);
                x.does();
              }}
            >
              <x.icon />
              <span className="grow">{x.name}</span>
            </button>
          ))}
          <div className="menu-head">
            <span>{t("head.folders")}</span>
          </div>
          <div className="menu-item pj-pop-folder" title={folder}>
            <Folder />
            <span className="grow">{folderName(folder)}</span>
          </div>
          {folders.map((f) => (
            <div key={f.path} className="menu-item pj-pop-folder" title={f.path}>
              <Folder />
              <span className="grow">{f.name || folderName(f.path)}</span>
              <button
                type="button"
                className="icon-btn"
                title={t("head.removeFolderTip")}
                onClick={() => onDropFolder(f.path)}
              >
                <X />
              </button>
            </div>
          ))}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setMenu(false);
              onAddFolder();
            }}
          >
            <FolderPlus />
            <span className="grow">{t("head.addFolder")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setMenu(false);
              onTests();
            }}
          >
            <FlaskConical />
            <span className="grow">{t("head.tests")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setMenu(false);
              onAutomations();
            }}
          >
            <Workflow />
            <span className="grow">{t("head.automations")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item foot"
            onClick={() => {
              setMenu(false);
              onKept();
            }}
          >
            <Lock />
            <span className="grow">{t("head.private")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
