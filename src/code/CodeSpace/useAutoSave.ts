// Saving by itself (Settings → Code editor → Saving; ../autosave.ts): a moment after typing, or when the keyboard
// leaves the file.
import { useCallback, useEffect, useRef } from "react";
import { autoSave } from "../autosave";
import type { WithSave } from "./stages";

export function useAutoSave({ now, save, rootEl, active }: WithSave) {
  // ---- Saving by itself (Settings → Code editor → Saving; autosave.ts) ----
  /** Saves a file's changes if nothing stands against it (one that changed on disk meanwhile is the person's to settle). */
  const saveQuietly = useCallback(
    (path: string) => {
      const d = now.current.docs[path];
      if (d?.dirty && !d.stale && !d.conflict && !d.gone && !d.readOnly) save(path);
    },
    [save],
  );
  const saveTimers = useRef(new Map<string, number>());
  const typed = useCallback(
    (path: string) => {
      const s = autoSave();
      clearTimeout(saveTimers.current.get(path));
      if (s.mode === "delay")
        saveTimers.current.set(
          path,
          window.setTimeout(() => {
            saveTimers.current.delete(path);
            saveQuietly(path);
          }, s.delay),
        );
    },
    [saveQuietly],
  );
  // "When I leave the file": the keyboard went out of a file's text, or the window lost it.
  useEffect(() => {
    const el = rootEl.current;
    const all = () => {
      if (autoSave().mode === "leave") for (const t of now.current.tabs) saveQuietly(t.path);
    };
    const out = (e: FocusEvent) => {
      const from = (e.target as HTMLElement).closest?.(".cm-editor");
      if (from && !from.contains(e.relatedTarget as Node | null)) window.setTimeout(all, 0);
    };
    el?.addEventListener("focusout", out);
    window.addEventListener("blur", all);
    return () => {
      el?.removeEventListener("focusout", out);
      window.removeEventListener("blur", all);
      for (const t of saveTimers.current.values()) clearTimeout(t);
    };
  }, [saveQuietly]);
  // (Going to another file in the same editor, by a tab or a key, leaves the one it showed too.)
  const leftFrom = useRef<string | null>(null);
  useEffect(() => {
    const was = leftFrom.current;
    leftFrom.current = active;
    if (was && was !== active && autoSave().mode === "leave") saveQuietly(was);
  }, [active, saveQuietly]);
  return { typed };
}
export type AutoSavePart = ReturnType<typeof useAutoSave>;
