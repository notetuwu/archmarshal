// Reading a file into its tab (a text, a picture, a page's preview, or a file as a commit left it), and taking a
// tab away.
import { useCallback } from "react";
import { friendly, getFile, getShow, isImage, unreachable } from "../files";
import { removeTab, type Tab } from "../space";
import { NEW_DOC } from "./common";
import type { Base } from "./stages";
import type { EditorsPart } from "./useEditors";

export function useLoadDoc({ setSpace, now, setDocs, where, texts, getEditors }: Base & EditorsPart) {
  /** Takes a tab away (without asking), and goes to the one beside it, or to `backTo`. */
  const dropTab = useCallback(
    (path: string, backTo?: string | null) => setSpace((s) => removeTab(s, path, backTo)),
    [],
  );
  /** Reads a file into its tab. `quiet`: a tab from last time, dropped if the file can't be read; `auto`: opened by
   *  follow, dropped if it isn't text (going back to the tab given). */
  const loadDoc = useCallback(
    async (tab: Tab, o: { quiet?: boolean; auto?: string | null } = {}) => {
      const root = now.current.folder,
        path = tab.path;
      if (!root) return;
      setDocs((d) => ({ ...d, [path]: NEW_DOC }));
      const still = () => now.current.folder === root && now.current.tabs.some((t) => t.path === path);
      try {
        // The pages' preview reads nothing here; a picture only needs its size and when it changed.
        if (tab.web) return setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "web" } }));
        if (isImage(path)) {
          const f = await getFile(where(path).root, where(path).rel);
          if (still()) setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "image", mtime: f.mtime, size: f.size } }));
          return;
        }
        if (tab.at) {
          // A file as a commit left it, against how it was before.
          const [f, e] = await Promise.all([
            getShow(where(tab.at.file).root, where(tab.at.file).rel, tab.at.rev),
            getEditors(),
          ]);
          if (!still()) return;
          if (f.binary) return setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "binary" } }));
          const lang = e.set(path, f.text ?? "", { name: tab.at.file, readOnly: true });
          return setDocs((d) => ({
            ...d,
            [path]: { ...NEW_DOC, state: "ready", lang, readOnly: true, head: f.before ?? "" },
          }));
        }
        const [f, e] = await Promise.all([getFile(where(path).root, where(path).rel), getEditors()]);
        if (!still()) return;
        if (f.text == null) {
          if (o.auto !== undefined || o.quiet) return dropTab(path, o.auto);
          return setDocs((d) => ({
            ...d,
            [path]: { ...NEW_DOC, state: f.tooBig ? "big" : "binary", mtime: f.mtime, size: f.size },
          }));
        }
        texts.current.set(path, f.text);
        const lang = e.set(path, f.text, tab.ro ? { readOnly: true } : {});
        setDocs((d) => ({
          ...d,
          [path]: {
            ...NEW_DOC,
            state: "ready",
            mtime: f.mtime,
            size: f.size,
            head: f.head,
            lang,
            ...(tab.ro ? { readOnly: true } : {}),
          },
        }));
      } catch (e) {
        if (now.current.folder !== root) return;
        // (A tab from last time whose file is gone just goes; but not while the server is merely away for a moment.)
        if (o.auto !== undefined || (o.quiet && !(unreachable(e) || /^5\d\d /.test((e as Error).message || ""))))
          dropTab(path, o.auto);
        else setDocs((d) => (d[path] ? { ...d, [path]: { ...NEW_DOC, state: "error", error: friendly(e) } } : d));
      }
    },
    [getEditors, dropTab],
  );
  return { dropTab, loadDoc };
}
export type LoadDocPart = ReturnType<typeof useLoadDoc>;
