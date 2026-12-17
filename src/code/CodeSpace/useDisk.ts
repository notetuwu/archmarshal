// An open file changed on disk, or might have: its new text goes in, or the person is asked what to keep.
import { useCallback } from "react";
import { baseName, friendly, getFile } from "../files";
import type { WithOpen } from "./stages";

export function useDisk({ now, where, say, t, patch, texts, ed }: WithOpen) {
  /** The file changed on disk (or might have): if it's the same as here, nothing; if nothing is unsaved here (or
   *  `force`), its new text goes in where it differs and those lines light up; else the person is asked. */
  const disk = useCallback(
    async (path: string, force = false) => {
      const root = now.current.folder,
        first0 = now.current.docs[path];
      if (!root || !first0 || first0.readOnly || first0.state === "web") return;
      if (first0.saving) {
        window.setTimeout(() => disk(path, force), 200);
        return;
      } // (our own save: wait for its answer)
      let f;
      try {
        f = await getFile(where(path).root, where(path).rel);
      } catch (e) {
        if (force) say(t("codeSpace.read.error", { file: baseName(path), error: friendly(e) }));
        return;
      }
      const doc = now.current.docs[path],
        e = ed.current;
      if (!doc || now.current.folder !== root || doc.state === "loading") return;
      if (doc.saving) {
        window.setTimeout(() => disk(path, force), 200);
        return;
      }
      if (doc.state === "image") return patch(path, { mtime: f.mtime, size: f.size, gone: false });
      if (f.text == null) {
        if (doc.state !== "ready") patch(path, { state: f.tooBig ? "big" : "binary", size: f.size });
        return;
      }
      if (doc.state !== "ready" || !e || !e.has(path)) {
        if (!e) return;
        texts.current.set(path, f.text);
        return patch(path, {
          state: "ready",
          error: undefined,
          lang: e.set(path, f.text),
          mtime: f.mtime,
          size: f.size,
          head: f.head,
          dirty: false,
        });
      }
      if (f.text === texts.current.get(path) && !force)
        return patch(path, { mtime: f.mtime, head: f.head, gone: false, stale: undefined });
      if (doc.dirty && !force)
        return patch(path, { stale: { text: f.text, mtime: f.mtime, head: f.head }, gone: false });
      texts.current.set(path, f.text);
      const first = e.replace(path, f.text, true);
      patch(path, {
        mtime: f.mtime,
        size: f.size,
        head: f.head,
        stale: undefined,
        conflict: false,
        gone: false,
        dirty: false,
      });
      // Following: the view goes to where it changed.
      const s = now.current;
      if (first && s.follow && !s.paused && s.busy && e.shown(path)) e.reveal(path, first, false);
    },
    [patch, say, t],
  );
  return { disk };
}
export type DiskPart = ReturnType<typeof useDisk>;
