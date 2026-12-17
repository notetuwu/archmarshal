// Saving a file (formatted first when Settings says so), and keeping one's own text over what changed on disk.
import { useCallback } from "react";
import { baseName, friendly, saveFile } from "../files";
import { activeOf } from "../space";
import { autoSave } from "../autosave";
import { gitMoved } from "../git-prefs";
import type { WithOpen } from "./stages";

export function useSave({ now, ed, patch, where, say, t, texts }: WithOpen) {
  // ---- Saving ----
  const save = useCallback(
    async (path: string | null = activeOf(now.current.space), overwrite = false) => {
      const root = now.current.folder,
        doc = path ? now.current.docs[path] : undefined,
        e = ed.current;
      if (
        !root ||
        !path ||
        !doc ||
        doc.readOnly ||
        doc.state !== "ready" ||
        !e ||
        doc.saving ||
        (!doc.dirty && !overwrite && !doc.gone)
      )
        return;
      patch(path, { saving: true });
      // (Formatted first when Settings says so: ext/format.ts. When that fails, the file is saved as it is, with a note.)
      if (autoSave().format) {
        const note = await import("../ext/format").then(
          (m) => m.formatForSave(path, where(path), e),
          (err) => t("codeSpace.format.error", { error: friendly(err) }),
        );
        if (note) say(note);
      }
      if (e.docText(path) == null) return patch(path, { saving: false });
      const text = e.text(path);
      try {
        const r = await saveFile(
          where(path).root,
          where(path).rel,
          text,
          overwrite || doc.gone ? undefined : doc.mtime,
        );
        if ("conflict" in r) return patch(path, { saving: false, conflict: true });
        texts.current.set(path, text);
        e.saved(path, text);
        gitMoved();
        patch(path, {
          saving: false,
          mtime: r.mtime,
          conflict: false,
          stale: undefined,
          gone: false,
          size: new Blob([text]).size,
        });
      } catch (err) {
        patch(path, { saving: false });
        say(t("codeSpace.save.error", { file: baseName(path), error: friendly(err) }));
      }
    },
    [patch, say, t],
  );
  const keepMine = useCallback(
    (path: string) => {
      const st = now.current.docs[path]?.stale;
      if (!st) return;
      texts.current.set(path, st.text);
      ed.current?.saved(path, st.text);
      patch(path, { stale: undefined, mtime: st.mtime, head: st.head });
    },
    [patch],
  );
  return { save, keepMine };
}
export type SavePart = ReturnType<typeof useSave>;
