// Making, renaming, deleting and opening what's in the tree (a row's click, Enter, F2, Delete, its menu).
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { askConfirm } from "../../Ask";
import type { TreeEntry } from "../../../shared/code";
import { deleteEntry, dirName, friendly, joinPath, newEntry, renameEntry } from "../files";
import { homeOf } from "./helpers";
import type { Tree } from "./useTree";
import type { FileTreeProps, Hands, Making } from "./types";

export function useEntryEdits({
  root,
  tree,
  box,
  hands,
  making,
  setMaking,
  setNaming,
  setSel,
  onOpen,
  onError,
}: {
  root: string;
  tree: Tree;
  box: RefObject<HTMLDivElement | null>;
  hands: RefObject<Hands>;
  making: Making | null;
  setMaking: (m: Making | null) => void;
  setNaming: (path: string) => void;
  setSel: (path: string) => void;
  onOpen: FileTreeProps["onOpen"];
  onError: FileTreeProps["onError"];
}) {
  const { t } = useTranslation("code");
  const startMaking = (kind: "file" | "folder", near: TreeEntry | null | undefined) => {
    const dir = homeOf(near);
    if (dir) tree.toggle(dir, true);
    setMaking({ kind, dir });
  };
  const make = async (name: string) => {
    const m = making;
    setMaking(null);
    if (!m || !name.trim()) return box.current?.focus();
    const path = joinPath(
      m.dir,
      name
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, ""),
    );
    try {
      await newEntry(root, path, m.kind === "folder");
      await tree.load(m.dir, true);
      setSel(path);
      if (m.kind === "file") onOpen(path, { pin: true });
      else tree.toggle(path, true);
    } catch (e) {
      onError(
        t(m.kind === "folder" ? "fileTree.newFolder.error" : "fileTree.newFile.error", {
          name: name.trim(),
          error: friendly(e),
        }),
      );
    }
    box.current?.focus();
  };
  const rename = async (e: TreeEntry, name: string) => {
    setNaming("");
    box.current?.focus();
    const to = joinPath(dirName(e.path), name.trim());
    if (!name.trim() || to === e.path) return;
    try {
      await renameEntry(root, e.path, to);
      hands.current.onRenamed(e.path, to);
      await tree.load(dirName(e.path), true);
      setSel(to);
    } catch (err) {
      onError(t("fileTree.rename.error", { name: e.name, error: friendly(err) }));
    }
  };
  const remove = async (e: TreeEntry) => {
    if (
      !(await askConfirm({
        ask: e.dir
          ? t("fileTree.delete.folderConfirm", { name: e.name })
          : t("fileTree.delete.fileConfirm", { name: e.name }),
        ok: t("common:actions.delete"),
        danger: true,
      }))
    )
      return;
    try {
      await deleteEntry(root, e.path);
      hands.current.onDeleted(e.path);
      await tree.load(dirName(e.path), true);
    } catch (err) {
      onError(t("fileTree.delete.error", { name: e.name, error: friendly(err) }));
    }
    box.current?.focus();
  };
  const act = (e: TreeEntry, pin: boolean) => {
    setSel(e.path);
    if (e.dir) tree.toggle(e.path);
    else onOpen(e.path, { pin });
  };
  return { startMaking, make, rename, remove, act };
}
