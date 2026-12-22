// The keys of the file list: Ctrl+A, F5, F2, Delete, Escape, Alt+Enter, Enter and Backspace (not while Drive is out
// of sight, or something else has the keyboard: a field, a dialog, a menu).
import { useEffect } from "react";
import type { DriveEntry } from "../../../shared/drive";
import { useDrive } from "../context";
import type { FileActions } from "./useFileActions";
import type { Selection } from "./useSelection";

/** `menuOpen`: a right-click menu is open, and has the keys. */
export function useListKeys(
  sorted: DriveEntry[],
  byName: Map<string, DriveEntry>,
  selection: Selection,
  act: FileActions,
  can: { delete: boolean; rename: boolean },
  menuOpen: boolean,
) {
  const { sel, up, changed, active } = useDrive();
  const { selected, setSelected, anchor, setScrollFacts, showFolderDetails } = selection;
  const { startRename, doDelete, openEntry } = act;
  // (Again after every render, with what's on screen now.)
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, dialog, .ctx-box, [contenteditable]") || menuOpen)
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(sorted.map((x) => x.name)));
      } else if (e.key === "F5") {
        e.preventDefault();
        changed();
      } else if (e.key === "F2" && selected.size === 1 && can.rename) {
        e.preventDefault();
        startRename([...selected][0]);
      } else if (e.key === "Delete" && selected.size && can.delete) {
        e.preventDefault();
        void doDelete([...selected]);
      } else if (e.key === "Escape" && selected.size) {
        setSelected(new Set());
        anchor.current = null;
      } else if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        if (selected.size === 1) setScrollFacts((n) => n + 1);
        else showFolderDetails();
      } else if (e.key === "Enter" && selected.size === 1) {
        const one = byName.get([...selected][0]);
        if (one) openEntry(one);
      } else if (e.key === "Backspace" && sel.rel) {
        e.preventDefault();
        up();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
}
