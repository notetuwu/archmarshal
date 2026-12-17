// Per editor: the pane's right edge for the messages to end at (kept on the layer), and the click on a message.
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { lensField } from "./rows";
import { open } from "./tip";

/** Per editor: the pane's right edge for the messages to end at, and the click on one. */
export const pane = ViewPlugin.fromClass(
  class {
    private last = "";
    private layer: HTMLElement | null = null;
    private measure = {
      key: "cs-lens-w",
      read: (view: EditorView) => `${view.scrollDOM.clientWidth + view.scrollDOM.scrollLeft}px`,
      // (On the layer, not the scroller: only the messages have to be laid out again while scrolling sideways.)
      write: (w: string, view: EditorView) => {
        if (!this.layer?.isConnected) {
          this.layer = view.scrollDOM.querySelector<HTMLElement>(".cs-lens-layer");
          this.last = "";
        }
        if (this.layer && w !== this.last) this.layer.style.setProperty("--cs-lens-w", (this.last = w));
      },
    };
    private scroll = () => this.view.requestMeasure(this.measure);
    private down = (e: MouseEvent) => {
      const el = e.button === 0 ? (e.target as HTMLElement).closest?.<HTMLElement>(".cs-lens-msg") : null;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const row = this.view.state.field(lensField).rows.find((r) => r.from === Number(el.dataset.from));
      this.view.focus();
      if (row) open(this.view, row);
    };
    constructor(readonly view: EditorView) {
      view.scrollDOM.addEventListener("scroll", this.scroll, { passive: true });
      view.scrollDOM.addEventListener("mousedown", this.down);
      view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      if (u.geometryChanged) u.view.requestMeasure(this.measure);
    }
    destroy() {
      this.view.scrollDOM.removeEventListener("scroll", this.scroll);
      this.view.scrollDOM.removeEventListener("mousedown", this.down);
    }
  },
);
