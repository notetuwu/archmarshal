// Opening a peek, and what goes into every file's editor for it: the box as wide as the text in sight, a peek left
// over closed, and Escape in the text closing it.
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, closeHoverTooltips, keymap, type ViewUpdate } from "@codemirror/view";
import { fileOf } from "../shared";
import type { PeekFill } from "./types";
import { Model } from "./model";
import { currentPeek, setCurrentPeek } from "./current";
import { peekField, setPeek } from "./field";

/** Opens a peek under the cursor's line, saying it's looking for `what` ("reference"); what it gives fills it. */
export function peekOpen(view: EditorView, what: string): PeekFill {
  currentPeek()?.close(false);
  const st = view.state,
    head = st.selection.main.head,
    line = st.doc.lineAt(head),
    word = st.wordAt(head);
  const m = new Model(view, line.to, what, word ? st.sliceDoc(word.from, word.to) : "", {
    path: st.facet(fileOf),
    line: line.number - 1,
    ch: head - line.from,
  });
  setCurrentPeek(m);
  // (The box about the name under the pointer would lie over it.)
  view.dispatch({ effects: [setPeek.of(m), closeHoverTooltips] });
  return (places) => m.fill(places);
}

/** Per editor: the box as wide as the text that's in sight (not the longest line), closing a peek left over, and
 *  Escape in the text closing it. */
const peekView = ViewPlugin.fromClass(
  class {
    private measure = {
      key: "cs-pk-w",
      read: (view: EditorView) => {
        const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters");
        const left = gutters ? gutters.offsetWidth : 0;
        // (Clear of the editor's own scroll bar down the right (scrollbar.ts), which lies over the text: the peek's
        // list has a bar of its own there.)
        const bar = view.dom.querySelector<HTMLElement>(":scope > .cs-sb-v");
        return { left, width: Math.max(200, view.scrollDOM.clientWidth - left - (bar ? bar.offsetWidth : 0)) };
      },
      write: ({ left, width }: { left: number; width: number }, view: EditorView) => {
        view.dom.style.setProperty("--cs-pk-l", `${left}px`);
        view.dom.style.setProperty("--cs-pk-w", `${width}px`);
      },
    };
    constructor(readonly view: EditorView) {
      const m = view.state.field(peekField, false);
      if (m && m !== currentPeek())
        queueMicrotask(() => {
          if (view.state.field(peekField, false) === m) view.dispatch({ effects: setPeek.of(null) });
        });
      view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      const was = u.startState.field(peekField, false),
        now = u.state.field(peekField, false);
      if (was && was !== now && currentPeek() === was) setCurrentPeek(null);
      if (u.geometryChanged || was !== now) u.view.requestMeasure(this.measure);
      // (A box about the name the pointer rested on before the peek opened (asked for by the click that put the cursor
      // there) comes after it and would lie over the text: it's closed when it comes within a moment of opening.)
      if (now && now === currentPeek() && Date.now() - now.opened < 1500)
        queueMicrotask(() => {
          if (u.view.dom.querySelector(".cm-tooltip-hover")) u.view.dispatch({ effects: closeHoverTooltips });
        });
    }
    destroy() {
      if (currentPeek()?.view === this.view) setCurrentPeek(null);
    }
  },
);
const escape = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      const m = view.state.field(peekField, false);
      if (!m) return false;
      m.close(true);
      return true;
    },
  },
]);

// (Ahead of the editor's own Escape, which would only make a selection a cursor while the peek stays.)
export const peek: Extension = [peekField, peekView, Prec.high(escape)];
