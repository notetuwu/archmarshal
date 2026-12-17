// The box's widget: a block of the editor whose inside React draws (AskBox.tsx).
import { WidgetType, type EditorView } from "@codemirror/view";
import { createRoot, type Root } from "react-dom/client";
import type { AskModel } from "./model";
import { AskBox } from "./AskBox";

const roots = new WeakMap<HTMLElement, Root>();
export class AskWidget extends WidgetType {
  constructor(readonly m: AskModel) {
    super();
  }
  eq(o: AskWidget) {
    return o.m === this.m;
  }
  get estimatedHeight() {
    return this.m.lastHeight || 140;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement("div");
    dom.className = "cs-ask";
    // (Its keys are its own: the commands of the text don't run while the keyboard is in it. ../../commands.ts)
    dom.setAttribute("data-own-keys", "");
    this.m.view = view;
    const root = createRoot(dom);
    roots.set(dom, root);
    root.render(<AskBox m={this.m} dom={dom} />);
    return dom;
  }
  destroy(dom: HTMLElement) {
    const root = roots.get(dom);
    if (root) {
      roots.delete(dom);
      setTimeout(() => root.unmount());
    }
    // (Closed while the keyboard was in it: the keyboard goes back to the text.)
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
