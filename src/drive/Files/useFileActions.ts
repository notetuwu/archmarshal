// What can be done to the things in the file list: open (a folder goes there, a picture opens in the picture viewer,
// the rest in Drive's viewer), download, rename (in place), delete (to the bin), move, a new text file, and showing
// one in Explorer. Each says how it went in a toast and has the list read again.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../../shared/drive";
import { openPictures } from "../../PictureView";
import { fileUrl, q as onDrive, recordOpened, send, viewUrl } from "../api";
import { useDrive } from "../context";
import type { ViewItem } from "../Viewer";
import { VIEWABLE } from "./prefs";
import type { Selection } from "./useSelection";

export type FileActions = ReturnType<typeof useFileActions>;

/** `sorted`: the list as shown (the viewer steps through it in that order); `setDragged`: what's faint while being
 *  moved, cleared when a move failed. */
export function useFileActions(
  sorted: DriveEntry[],
  selection: Selection,
  setPreview: (p: { items: ViewItem[]; index: number }) => void,
  setDragged: (s: Set<string>) => void,
) {
  const { t } = useTranslation("drive");
  const { sel, go, toast, changed } = useDrive();
  const { setSelected, anchor } = selection;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const fail = (e: unknown) => toast((e as Error).message, true);
  const rel = (name: string) => (sel.rel ? `${sel.rel}/${name}` : name);

  const openEntry = (e: DriveEntry) => {
    if (e.dir) return go({ drive: sel.drive, rel: rel(e.name) });
    if (!VIEWABLE.has(e.kind)) return toast(t("act.notViewable", { name: e.name }), true);
    recordOpened(sel.drive, rel(e.name)); // (the activity's "open", and the sidebar's "Last opened")
    // (A picture opens in the picture viewer the rest of Archmarshal uses, with the folder's other pictures to click
    // through; videos, PDFs and texts in Drive's own viewer, the arrows stepping through those of the folder.)
    if (e.kind === "image") {
      const pics = sorted.filter((x) => !x.dir && x.kind === "image");
      return openPictures(
        pics.map((x) => ({ src: viewUrl(sel.drive, rel(x.name)), title: x.name })),
        pics.findIndex((x) => x.name === e.name),
      );
    }
    const items = sorted
      .filter((x) => !x.dir && VIEWABLE.has(x.kind) && x.kind !== "image")
      .map((x) => ({ path: rel(x.name), name: x.name, kind: x.kind as ViewItem["kind"] }));
    setPreview({
      items,
      index: Math.max(
        0,
        items.findIndex((x) => x.name === e.name),
      ),
    });
  };
  const download = (e: DriveEntry) => {
    const a = document.createElement("a");
    a.href = fileUrl(sel.drive, rel(e.name), e.name);
    a.download = e.name;
    a.click();
  };
  const startRename = (name: string) => {
    setRenaming(name);
    setRenameTo(name);
  };
  const doRename = (from: string) => {
    const to = renameTo.trim();
    setRenaming(null);
    if (!to || to === from) return;
    send(`/rename${onDrive(sel.drive)}`, { dir: sel.rel, from, to }).then(() => {
      toast(t("act.renamedTo", { name: to }));
      changed();
    }, fail);
  };
  const doDelete = (names: string[]) =>
    send(`/delete${onDrive(sel.drive)}`, { items: names.map(rel) }).then(() => {
      toast(names.length === 1 ? t("act.trashed", { name: names[0] }) : t("act.trashedMany", { count: names.length }));
      setSelected(new Set());
      changed();
    }, fail);
  const doMove = (names: string[], to: string) =>
    send(`/move${onDrive(sel.drive)}`, { from: sel.rel, to, items: names }).then(
      () => {
        toast(names.length === 1 ? t("act.moved", { name: names[0] }) : t("act.movedMany", { count: names.length }));
        setSelected(new Set());
        anchor.current = null;
        changed();
      },
      (e) => {
        setDragged(new Set());
        fail(e);
        changed();
      },
    ); // (some of them may have gone before the one that didn't)
  const newText = () =>
    send<{ name: string }>(`/write${onDrive(sel.drive)}`, {
      dir: sel.rel,
      name: t("act.newTextName"),
      content: "",
      create: true,
    }).then((r) => {
      changed();
      startRename(r.name);
    }, fail);
  const reveal = (p: string) => () => void send(`/reveal${onDrive(sel.drive)}`, { path: p }).catch(fail);
  return {
    rel,
    fail,
    renaming,
    setRenaming,
    renameTo,
    setRenameTo,
    openEntry,
    download,
    startRename,
    doRename,
    doDelete,
    doMove,
    newText,
    reveal,
  };
}
