// Files (and folders) dropped in from the computer's file manager are copied into a folder of the tree, in batches,
// within the limits; a name that's taken is asked about, and the whole of it can be undone.
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";
import { baseName, deleteEntry, fmtSize, friendly, joinPath } from "../files";
import { BATCH, base64, filesOf, grab, MAX_DROP_ALL, MAX_DROP_FILE, MAX_DROP_FILES, type Dropped } from "./drop-files";
import { moveApi, takenIn } from "./move-api";
import { placed, takenTitle } from "./move-words";
import type { MoveCtx } from "./usePlace";

export function useBringIn({ root, tree, hands, notes, setSel }: MoveCtx) {
  const { t } = useTranslation("code");
  const { tell, fail, asking, setDone } = notes;
  /** Files (and folders) dropped in from the computer's file manager are copied into a folder. */
  const bringIn = async (got: ReturnType<typeof grab>, dir: string) => {
    let all: Dropped;
    try {
      all = await filesOf(got);
    } catch {
      return fail(t("fileTree.drop.readError"));
    }
    if (!all.files.length && !all.dirs.length) return;
    const big = all.files.find((f) => f.file.size > MAX_DROP_FILE),
      total = all.files.reduce((n, f) => n + f.file.size, 0);
    if (all.files.length > MAX_DROP_FILES)
      return fail(t("fileTree.drop.tooMany", { limit: formatNumber(MAX_DROP_FILES) }));
    if (big)
      return fail(
        t("fileTree.drop.tooBigFile", {
          name: big.file.name,
          size: fmtSize(big.file.size),
          limit: fmtSize(MAX_DROP_FILE),
        }),
      );
    if (total > MAX_DROP_ALL)
      return fail(t("fileTree.drop.tooBigAll", { size: fmtSize(total), limit: fmtSize(MAX_DROP_ALL) }));
    const tops = [...new Set([...all.dirs, ...all.files.map((f) => f.path)].map((p) => p.split("/")[0]))];
    const renamed = new Map<string, string>(),
      heldIds: string[] = [];
    const named = (p: string) => {
      const i = p.indexOf("/"),
        top = i < 0 ? p : p.slice(0, i);
      return (renamed.get(top) || top) + (i < 0 ? "" : p.slice(i));
    };
    /** Takes back what was brought in, and puts back what it replaced. */
    const undo = async () => {
      for (const top of tops) {
        const p = joinPath(dir, named(top));
        await deleteEntry(root, p).then(
          () => hands.current.onDeleted(p),
          () => {
            /* it never got there */
          },
        );
      }
      for (const id of heldIds) await moveApi("restore", { root, id });
      await tree.load(dir, true);
    };
    let skipped = 0,
      sending = false;
    try {
      const taken = await takenIn(root, dir, tops);
      if (taken.length) {
        const one = taken.length === 1 ? taken[0] : null;
        const how = await asking(
          one
            ? takenTitle(t, one.name, dir)
            : dir
              ? t("fileTree.taken.manyTitle", { count: taken.length, folder: baseName(dir) })
              : t("fileTree.taken.manyTitleTop", { count: taken.length }),
          one ? t("fileTree.taken.text", { free: one.free }) : t("fileTree.taken.manyText"),
        );
        if (!how) return;
        for (const tk of taken) {
          if (how === "both") renamed.set(tk.name, tk.free);
          else {
            const p = joinPath(dir, tk.name);
            heldIds.push((await moveApi<{ id: string }>("hold", { root, path: p })).id);
            hands.current.onDeleted(p);
          }
        }
      }
      sending = true;
      tell(t("fileTree.drop.copying", { count: all.files.length }), undefined, true);
      const send = async (dirs: string[], files: { path: string; data: string }[]) => {
        skipped += (await moveApi<{ skipped: string[] }>("upload", { root, dir, dirs, files })).skipped.length;
      };
      for (let i = 0; i < all.dirs.length; i += 400) await send(all.dirs.slice(i, i + 400).map(named), []);
      let batch: { path: string; data: string }[] = [],
        size = 0;
      for (const f of all.files) {
        if (batch.length && (batch.length >= 200 || size + f.file.size > BATCH)) {
          await send([], batch);
          batch = [];
          size = 0;
        }
        batch.push({ path: named(f.path), data: await base64(f.file) });
        size += f.file.size;
      }
      if (batch.length) await send([], batch);
    } catch (e) {
      // (Half of it isn't left lying there: what came is taken back, what was replaced is put back.)
      // (Before sending began, only what was put aside goes back: the names there are still the old things.)
      if (sending)
        await undo().catch(() => {
          /* what's there stays */
        });
      else
        for (const id of heldIds)
          await moveApi("restore", { root, id }).catch(() => {
            /* it stays kept for a while */
          });
      if (!sending && heldIds.length) await tree.load(dir, true);
      setDone(null);
      fail(t("fileTree.drop.error", { error: friendly(e) }));
      return;
    }
    if (dir) tree.toggle(dir, true);
    await tree.load(dir, true);
    const first = joinPath(dir, named(tops[0]));
    setSel(first);
    const n = all.files.length,
      folder = baseName(dir);
    const copied =
      tops.length === 1
        ? placed(t, true, baseName(first), dir, null)
        : n
          ? dir
            ? t("fileTree.drop.copiedFiles", { count: n, folder })
            : t("fileTree.drop.copiedFilesTop", { count: n })
          : dir
            ? t("fileTree.drop.copiedFolders", { count: all.dirs.length, folder })
            : t("fileTree.drop.copiedFoldersTop", { count: all.dirs.length });
    tell(skipped ? `${copied}. ${t("fileTree.drop.skipped", { count: skipped })}` : copied, undo);
  };
  return bringIn;
}
