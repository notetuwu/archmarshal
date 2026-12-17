// The tree's right-click menu: open, see the changes, add to the chat, make, rename, delete, cut, copy, paste, copy
// the path, show in the file manager. It closes on a click elsewhere, Escape, or when the window loses the pointer.
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  ClipboardPaste,
  Copy,
  ExternalLink,
  FileDiff,
  FilePlus,
  FolderOpen,
  FolderPlus,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Scissors,
  Trash2,
} from "lucide-react";
import type { TreeEntry } from "../../../shared/code";
import { baseName, friendly, revealInExplorer } from "../files";
import type { Clip } from "./treeKeys";
import type { Tree } from "./useTree";
import type { FileTreeProps, GitMark } from "./types";

/** Where the menu is, and for which row (none: the empty part of the tree). */
export type TreeMenuAt = { x: number; y: number; e: TreeEntry | null };

export function useTreeMenu() {
  const [menu, setMenu] = useState<TreeMenuAt | null>(null);
  // The right-click menu closes on a click elsewhere, Escape, or when the window loses the pointer.
  useEffect(() => {
    if (!menu) return;
    const close = (ev: Event) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".cs-ctx"))
        setMenu(null);
    };
    const gone = () => setMenu(null);
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [menu]);
  return [menu, setMenu] as const;
}

export function TreeMenu({
  root,
  tree,
  box,
  menu,
  setMenu,
  clip,
  setClip,
  paste,
  mark,
  startMaking,
  setNaming,
  remove,
  onOpen,
  onError,
}: {
  root: string;
  tree: Tree;
  box: RefObject<HTMLDivElement | null>;
  menu: TreeMenuAt;
  setMenu: (m: TreeMenuAt | null) => void;
  clip: Clip | null;
  setClip: (c: Clip | null) => void;
  paste: (near: TreeEntry | null | undefined) => void;
  mark: (e: TreeEntry) => GitMark | undefined;
  startMaking: (kind: "file" | "folder", near: TreeEntry | null | undefined) => void;
  setNaming: (path: string) => void;
  remove: (e: TreeEntry) => void;
  onOpen: FileTreeProps["onOpen"];
  onError: FileTreeProps["onError"];
}) {
  const { t } = useTranslation("code");
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {
      /* not allowed */
    });
  };
  const reveal = (e: TreeEntry) => {
    revealInExplorer(root, e.path).catch((err) =>
      onError(t("fileTree.reveal.error", { name: e.name, error: friendly(err) })),
    );
  };
  const item = (Icon: typeof Copy, label: string, run: () => void, hint = "") => (
    <button
      type="button"
      className="menu-item"
      onClick={() => {
        setMenu(null);
        run();
      }}
    >
      <Icon />
      <span className="grow">{label}</span>
      {hint && <span className="cap">{hint}</span>}
    </button>
  );

  return createPortal(
    <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
      {menu.e &&
        !menu.e.dir &&
        item(FolderOpen, t("fileTree.menu.open"), () => onOpen(menu.e!.path, { pin: true }), "Enter")}
      {menu.e &&
        !menu.e.dir &&
        mark(menu.e) &&
        item(FileDiff, t("fileTree.menu.changes"), () => onOpen(menu.e!.path, { pin: true, diff: true }))}
      {menu.e &&
        !menu.e.dir &&
        item(MessageSquarePlus, t("fileTree.menu.addToChat"), () =>
          box.current?.dispatchEvent(
            new CustomEvent("cs:chat-ref", { bubbles: true, detail: { root, path: menu.e!.path } }),
          ),
        )}
      {item(FilePlus, t("fileTree.menu.newFile"), () => startMaking("file", menu.e))}
      {item(FolderPlus, t("fileTree.menu.newFolder"), () => startMaking("folder", menu.e))}
      {menu.e && <hr />}
      {menu.e && item(Pencil, t("fileTree.menu.rename"), () => setNaming(menu.e!.path), "F2")}
      {menu.e && item(Trash2, t("common:actions.delete"), () => remove(menu.e!), "Del")}
      {menu.e && <hr />}
      {menu.e &&
        item(
          Scissors,
          t("fileTree.menu.cut"),
          () => {
            setClip({ path: menu.e!.path, dir: menu.e!.dir, cut: true });
            box.current?.focus();
          },
          "Ctrl+X",
        )}
      {menu.e &&
        item(
          Copy,
          t("fileTree.menu.copy"),
          () => {
            setClip({ path: menu.e!.path, dir: menu.e!.dir, cut: false });
            box.current?.focus();
          },
          "Ctrl+C",
        )}
      {clip &&
        item(ClipboardPaste, t("fileTree.menu.paste", { name: baseName(clip.path) }), () => paste(menu.e), "Ctrl+V")}
      {menu.e && <hr />}
      {menu.e &&
        item(Copy, t("fileTree.menu.copyPath"), () =>
          copy(
            `${root.replace(/[\\/]+$/, "")}${root.includes("\\") ? "\\" : "/"}${root.includes("\\") ? menu.e!.path.replace(/\//g, "\\") : menu.e!.path}`,
          ),
        )}
      {menu.e && item(Copy, t("fileTree.menu.copyRelativePath"), () => copy(menu.e!.path))}
      {menu.e && item(ExternalLink, t("fileTree.menu.reveal"), () => reveal(menu.e!))}
      {!menu.e && item(RefreshCw, t("common:actions.refresh"), tree.refresh)}
    </div>,
    document.body,
  );
}
