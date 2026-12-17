// What goes into every file's editor for the box: its field, the box as wide as the text in sight, and Escape in
// the text closing it.
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from "@codemirror/view";
import { askField } from "./field";

/** Per editor: the box as wide as the text that's in sight (not the longest line), and Escape in the text closing it. */
const askView = ViewPlugin.fromClass(
  class {
    private measure = {
      key: "cs-ask-w",
      read: (view: EditorView) => {
        const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters");
        const left = gutters ? gutters.offsetWidth : 0;
        return { left, width: Math.max(120, view.scrollDOM.clientWidth - left) };
      },
      write: ({ left, width }: { left: number; width: number }, view: EditorView) => {
        view.dom.style.setProperty("--cs-ask-l", `${left}px`);
        view.dom.style.setProperty("--cs-ask-w", `${width}px`);
      },
    };
    constructor(view: EditorView) {
      if (view.state.field(askField, false)) view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      const was = u.startState.field(askField, false),
        now = u.state.field(askField, false);
      if (was && was.m !== now?.m && !was.m.closed) {
        was.m.stop();
        was.m.closed = true;
      }
      if (now && (u.geometryChanged || was !== now)) u.view.requestMeasure(this.measure);
    }
  },
);
const escape = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      const a = view.state.field(askField, false);
      if (!a) return false;
      a.m.close(true);
      return true;
    },
  },
]);

// (Ahead of the editor's own Escape, which would only make a selection a cursor while the box stays.)
export const inlineAsk: Extension = [askField, askView, Prec.high(escape)];
