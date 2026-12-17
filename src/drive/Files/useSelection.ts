// What's selected in the file list, as Windows selects (click, Ctrl+click, Shift+click from the anchor), and what the
// sidebar shows without a selection: the folder on screen ("Properties" on blank space), scrolled to its facts.
import { useEffect, useRef, useState } from "react";
import type { DriveEntry } from "../../../shared/drive";
import { useDrive } from "../context";

export type Selection = ReturnType<typeof useSelection>;

/** `sorted`: the list as it's shown (Shift+click selects a stretch of it); `here`: the folder on screen's name. */
export function useSelection(sorted: DriveEntry[], here: string) {
  const { sel } = useDrive();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  // The sidebar shows the one selected thing; with nothing selected, "Properties" on blank space shows the folder on
  // screen (its own panel), and the menu's Properties item scrolls the sidebar to the thing's file details.
  const [folderPanel, setFolderPanel] = useState<{ rel: string; name: string } | null>(null);
  const [scrollFacts, setScrollFacts] = useState(0);
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [sel.drive, sel.rel]);
  // (Navigation clears the folder panel.)
  useEffect(() => {
    setFolderPanel(null);
  }, [sel.drive, sel.rel]);

  /** Nothing selected (and, with `panel`, no folder panel either: the sidebar closes). */
  const clear = (panel = false) => {
    setSelected(new Set());
    anchor.current = null;
    if (panel) setFolderPanel(null);
  };
  /** The one thing selected, and the sidebar scrolled to its file details (the menu's Properties). */
  const properties = (name: string) => {
    setSelected(new Set([name]));
    anchor.current = name;
    setFolderPanel(null);
    setScrollFacts((n) => n + 1);
  };

  const clickRow = (ev: React.MouseEvent, name: string, right = false) => {
    setFolderPanel(null); // (the sidebar follows the selection now, not the folder panel)
    if (right) {
      if (!selected.has(name)) {
        setSelected(new Set([name]));
        anchor.current = name;
      }
      return;
    }
    if (ev.ctrlKey || ev.metaKey) {
      setSelected((p) => {
        const n = new Set(p);
        if (n.has(name)) n.delete(name);
        else n.add(name);
        return n;
      });
      anchor.current = name;
    } else if (ev.shiftKey && anchor.current) {
      const a = sorted.findIndex((x) => x.name === anchor.current),
        b = sorted.findIndex((x) => x.name === name);
      if (a >= 0 && b >= 0) setSelected(new Set(sorted.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.name)));
    } else {
      setSelected(new Set([name]));
      anchor.current = name;
    }
  };

  /** "Properties" on blank space (and Alt+Enter with nothing selected): the sidebar shows the folder on screen,
   *  scrolled to its file details. */
  const showFolderDetails = () => {
    clear();
    setFolderPanel({ rel: sel.rel, name: here });
    setScrollFacts((n) => n + 1);
  };

  return {
    selected,
    setSelected,
    anchor,
    folderPanel,
    setFolderPanel,
    scrollFacts,
    setScrollFacts,
    clear,
    properties,
    clickRow,
    showFolderDetails,
  };
}
