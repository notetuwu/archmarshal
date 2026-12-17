// Where the cursor is in the file in front, kept outside React's state: it changes on every key and, while a selection
// is dragged, on every move of the mouse, and the code view (CodeSpace.tsx) is too big a tree to draw again each
// time. The status bar's "Ln, Col (n selected)" is a small component of its own that follows every change; what costs
// more to follow (the chat's reference chip, chatRef.tsx) gets the cursor a moment after it settles.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

export interface CursorAt {
  path: string;
  line: number;
  col: number;
  sel: number;
}

export class CursorStore {
  private now: CursorAt = { path: "", line: 1, col: 1, sel: 0 };
  private subs = new Set<() => void>();
  get = () => this.now;
  sub = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
  set(path: string, line: number, col: number, sel: number) {
    const c = this.now;
    if (c.path === path && c.line === line && c.col === col && c.sel === sel) return;
    this.now = { path, line, col, sel };
    for (const f of this.subs) f();
  }
}

/** The cursor, changed only once it has stayed put for `ms`. */
export function useSettledCursor(store: CursorStore, ms = 150): CursorAt {
  const [at, setAt] = useState(store.get);
  useEffect(() => {
    let timer = 0;
    const off = store.sub(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setAt(store.get()), ms);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [store, ms]);
  return at;
}

/** "Ln 12, Col 5 (40 selected)" for the status bar, while the file in front is `path`. */
export function CursorPos({ store, path }: { store: CursorStore; path: string | null }) {
  const { t } = useTranslation("code");
  const c = useSyncExternalStore(store.sub, store.get);
  if (c.path !== path) return null;
  return (
    <span title={t("cursorPos.tip")}>
      {c.sel
        ? t("cursorPos.selected", { line: c.line, col: c.col, count: c.sel })
        : t("cursorPos.at", { line: c.line, col: c.col })}
    </span>
  );
}
