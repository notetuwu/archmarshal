// The peek's widget: a block of the editor whose inside React draws (PeekBox.tsx).
import { WidgetType } from "@codemirror/view";
import { createRoot, type Root } from "react-dom/client";
import type { Model } from "./model";
import { currentPeek } from "./current";
import { PeekBox } from "./PeekBox";

const roots = new WeakMap<HTMLElement, Root>();
export class PeekWidget extends WidgetType {
  constructor(readonly m: Model) {
    super();
  }
  eq(o: PeekWidget) {
    return o.m === this.m;
  }
  get estimatedHeight() {
    return this.m.height;
  }
  toDOM() {
    const dom = document.createElement("div");
    dom.className = "cs-pk";
    dom.style.height = `${this.m.height}px`;
    // (A peek left in a file's state while it wasn't shown is closed before anything of it is drawn.)
    if (currentPeek() !== this.m) return dom;
    const root = createRoot(dom);
    roots.set(dom, root);
    root.render(<PeekBox m={this.m} dom={dom} />);
    return dom;
  }
  destroy(dom: HTMLElement) {
    const root = roots.get(dom);
    if (root) {
      roots.delete(dom);
      setTimeout(() => root.unmount());
    }
    // (Closed by a change of the text while the keyboard was in it: the keyboard goes back to the text.)
    const view = this.m.view;
    if (dom.contains(document.activeElement))
      queueMicrotask(() => {
        if (document.activeElement === document.body && view.dom.isConnected) view.focus();
      });
  }
  // (Everything in it is its own: the editor around it doesn't take its keys, clicks or selection.)
  ignoreEvent() {
    return true;
  }
}
