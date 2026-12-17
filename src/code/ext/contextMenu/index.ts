// The right-click menu of the code, as an editor has one: where a name leads (definition, type, implementations,
// references: only those that lead somewhere from this place, see "What the language server says" below), what
// changes the text (rename, format, change all occurrences), cut, copy and paste, then what's
// Archmarshal's own (search for this in all files, make a type from the selection) and the command palette. Every
// entry is a command (../../../commands/), run through run() and shown with the keys the person set for it; one that
// can't work now (no language server, nothing selected, a file that can't be changed) is greyed, and its tooltip
// says why. A right click puts the cursor where it was made, unless that's inside the selection. Shift+F10 (the
// command "editor.contextMenu") opens the menu at the cursor.
//
// The menu is the kit's .menu, as the file tree's is (.menu.cs-ctx), drawn on the page's body so nothing cuts it off;
// what's its own is in ../../css/contextmenu.css. The keyboard goes into it while it's open: arrows, Home and End move,
// Enter picks, Escape closes it and gives the keyboard back to the text.
//
// Here: commands.ts (the menu's own commands), probe.ts (what the server says is at the cursor), entries.ts and
// nav-entries.ts (the entries), Menu.tsx (the menu), open.tsx (opening and closing it).
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import "./commands";
import { closeMenu, openAtCursor, openMenu, openOn } from "./open";

export const contextMenu: Extension = [
  EditorView.domEventHandlers({
    contextmenu(e, view) {
      const target = e.target as HTMLElement;
      // (The find field and the like keep the browser's menu: it's their text that's meant.)
      if (target.closest?.(".cm-panels, .cm-tooltip, input, textarea")) return false;
      e.preventDefault();
      // (From the keyboard's menu key: at the cursor.)
      if (e.button !== 2) {
        openAtCursor(view);
        return true;
      }
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
      if (!view.state.selection.ranges.some((r) => !r.empty && r.from <= pos && pos <= r.to))
        view.dispatch({ selection: { anchor: pos }, userEvent: "select.pointer" });
      openMenu(view, e.clientX, e.clientY);
      return true;
    },
  }),
  // The menu goes with the text it was opened on (another file shown in the editor, or the editor gone).
  ViewPlugin.define((view) => ({
    destroy() {
      if (openOn(view)) closeMenu(false, true);
    },
  })),
];
