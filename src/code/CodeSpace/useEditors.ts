// The editor (../cm/): fetched and made when the first file is opened, with the hooks by which it tells code
// mode's place what happens in it.
import { useCallback, useEffect, useRef } from "react";
import type { EditorHooks } from "../cm";
import { groupOf, mapTabs, tabsOf } from "../space";
import type { Base } from "./stages";

export function useEditors({
  editorsP,
  patch,
  fn,
  setSpace,
  cursorAt,
  now,
  where,
  pathOf,
  setLspN,
  hiddenNow,
  ed,
  setEditors,
}: Base) {
  const revs = useRef(new Map<string, number>()),
    revN = useRef(0);
  /** The editor: fetched and made when the first file is opened. */
  const getEditors = useCallback(
    () =>
      (editorsP.current ??= import("../cm").then((m) => {
        const hooks: EditorHooks = {
          // (A file changed while it isn't shown, by a rename or a replace in all files, is saved by itself too.)
          onDirty: (path, dirty) => {
            patch(path, { dirty });
            if (dirty) fn.current.typed(path);
            if (dirty)
              setSpace((s) =>
                tabsOf(s).some((t) => t.path === path && t.preview)
                  ? mapTabs(s, (t) => (t.path === path ? { ...t, preview: false } : t))
                  : s,
              );
          },
          onCursor: (path, line, col, sel) => cursorAt.set(path, line, col, sel),
          onType: (path) => {
            fn.current.took();
            fn.current.typed(path);
          },
          // (What's shown beside the text is made again a moment after the last change.)
          onChange: (path) => {
            clearTimeout(revs.current.get(path));
            revs.current.set(
              path,
              window.setTimeout(() => {
                revs.current.delete(path);
                patch(path, { rev: ++revN.current });
              }, 120),
            );
          },
          onFocus: (path) =>
            setSpace((s) => {
              const g = groupOf(s, path);
              return g && g.id !== s.focus ? { ...s, focus: g.id } : s;
            }),
          locate: (path) => {
            if (!now.current.folder || path.startsWith("git:") || path.startsWith("web:")) return null;
            const w = where(path);
            return { root: w.root, rel: w.rel };
          },
          nameOf: (abs) => pathOf(abs),
          display: (path) => fn.current.display(path),
          openAt: (path, at) => fn.current.openAt(path, at),
          onLsp: () => setLspN((n) => n + 1),
          say: (text, ok) => fn.current.say(text, ok),
          hidden: (path) => !!hiddenNow.current?.(where(path).rel),
          onJump: (path, from) => fn.current.jumped(path, from),
        };
        const e = m.createEditors(hooks);
        ed.current = e;
        setEditors(e);
        return e;
      })),
    [patch, where, pathOf],
  );
  // The language servers end with the view.
  useEffect(
    () => () => {
      ed.current?.destroy();
    },
    [],
  );
  return { getEditors };
}
export type EditorsPart = ReturnType<typeof useEditors>;
