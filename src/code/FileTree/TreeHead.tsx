// The head above the tree: its title and the buttons to make a file or folder, read it again, and close every folder.
import { useTranslation } from "react-i18next";
import { ChevronsDownUp, FilePlus, FolderPlus, RefreshCw } from "lucide-react";
import type { TreeEntry } from "../../../shared/code";
import type { Tree } from "./useTree";

export function TreeHead({
  tree,
  selEntry,
  startMaking,
}: {
  tree: Tree;
  /** The row the keyboard is on (something new goes into it or beside it). */
  selEntry: TreeEntry | undefined;
  startMaking: (kind: "file" | "folder", near: TreeEntry | null | undefined) => void;
}) {
  const { t } = useTranslation("code");
  const { expanded } = tree;
  return (
    <div className="cs-tree-head">
      <span>{t("fileTree.title")}</span>
      <button
        type="button"
        className="icon-btn"
        title={t("fileTree.newFileTip")}
        onClick={() => startMaking("file", selEntry)}
      >
        <FilePlus />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("fileTree.newFolderTip")}
        onClick={() => startMaking("folder", selEntry)}
      >
        <FolderPlus />
      </button>
      <button type="button" className="icon-btn" title={t("common:actions.refresh")} onClick={tree.refresh}>
        <RefreshCw />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("fileTree.collapseAllTip")}
        disabled={!expanded.size}
        onClick={tree.collapseAll}
      >
        <ChevronsDownUp />
      </button>
    </div>
  );
}
