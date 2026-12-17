// Moving (or copying) something into a folder of the tree: from this folder, or from a project's other folder. A
// name that's taken there is asked about, what was done is said with a way back, and the open tabs follow.
import { useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { baseName, deleteEntry, dirName, friendly, joinPath, renameEntry } from "../files";
import { left } from "./drag-state";
import { under } from "./helpers";
import { moveApi, takenIn } from "./move-api";
import { placed, takenTitle } from "./move-words";
import type { MoveNotes } from "./useMoveNotes";
import type { Tree } from "./useTree";
import type { Hands } from "./types";

/** What moving, copying and bringing in need of the tree. */
export interface MoveCtx {
  root: string;
  tree: Tree;
  hands: RefObject<Hands>;
  notes: MoveNotes;
  setSel: (path: string) => void;
}

export function usePlace({ root, tree, hands, notes, setSel }: MoveCtx) {
  const { t } = useTranslation("code");
  const { tell, fail, asking } = notes;
  const openDirs = useRef(tree.expanded);
  openDirs.current = tree.expanded;
  /** A file or folder is somewhere else now: the open tabs follow, and so do the folders that were open in it. */
  const follow = (from: string, to: string, dir: boolean) => {
    const open = dir ? [...openDirs.current].filter((p) => under(p, from)) : [];
    hands.current.onRenamed(from, to);
    tree.changed(from, "remove", dir);
    tree.changed(to, "add", dir);
    for (const p of open) tree.toggle(to + p.slice(from.length), true);
  };
  /** Moves (or copies) something into one of this folder's folders: something of this folder, or of another one (a
   *  project's other folder, `item.root`). A name that's taken there is asked about. */
  const place = async (item: { path: string; dir: boolean; root?: string }, dir: string, copy: boolean) => {
    const from = item.path,
      name = baseName(from),
      other = item.root && item.root !== root ? item.root : "",
      was = other ? null : dirName(from);
    if (!other && item.dir && under(dir, from))
      return fail(copy ? t("fileTree.place.copyIntoItself") : t("fileTree.place.moveIntoItself"));
    if (!copy && dir === was) return;
    let to = joinPath(dir, name),
      heldId = "";
    try {
      const [hit] = await takenIn(root, dir, [name]);
      if (hit) {
        // (A copy dropped where the thing itself is: a second one beside it, and nothing to ask.)
        // (The folder there holds what's moved: it can't be replaced by its own inside, only kept beside.)
        const inIt = !other && under(from, to);
        const how =
          copy && dir === was
            ? "both"
            : await asking(
                takenTitle(t, name, dir),
                inIt ? t("fileTree.taken.inItText", { free: hit.free }) : t("fileTree.taken.text", { free: hit.free }),
                inIt,
              );
        if (!how) return;
        if (how === "both") to = joinPath(dir, hit.free);
        else {
          heldId = (await moveApi<{ id: string }>("hold", { root, path: to })).id;
          hands.current.onDeleted(to);
        }
      }
      try {
        if (copy) await moveApi("copy", { root, from, to, ...(other ? { fromRoot: other } : {}) });
        else if (other) await moveApi("move", { root, fromRoot: other, from, to });
        else await renameEntry(root, from, to);
      } catch (e) {
        if (heldId)
          await moveApi("restore", { root, id: heldId }).catch(() => {
            /* it stays kept for a while */
          });
        throw e;
      }
    } catch (e) {
      fail(
        copy
          ? t("fileTree.place.copyError", { name, error: friendly(e) })
          : t("fileTree.place.moveError", { name, error: friendly(e) }),
      );
      tree.load(dir, true);
      return;
    }
    if (copy || other) tree.changed(to, "add", item.dir);
    else follow(from, to, item.dir);
    if (other && !copy) left(other, from, item.dir);
    if (dir) tree.toggle(dir, true);
    await Promise.all([tree.load(dir, true), ...(was === null ? [] : [tree.load(was, true)])]);
    setSel(to);
    tell(placed(t, copy, name, dir, baseName(to) !== name ? baseName(to) : null), async () => {
      if (copy) {
        await deleteEntry(root, to);
        hands.current.onDeleted(to);
      }
      // (Back to the folder it came from: this tree lets go of it, that one reads the folder it was in again.)
      else if (other) {
        await moveApi("move", { root: other, fromRoot: root, from: to, to: from });
        hands.current.onDeleted(to);
        tree.changed(to, "remove", item.dir);
        left(other, dirName(from), true, true);
      } else {
        await renameEntry(root, to, from);
        follow(to, from, item.dir);
      }
      if (heldId) await moveApi("restore", { root, id: heldId });
      await Promise.all([tree.load(dir, true), ...(was === null ? [] : [tree.load(was, true)])]);
      if (!copy && !other) setSel(from);
    });
  };
  return place;
}
