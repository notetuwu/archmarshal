// The editor's gliding cursor (Settings → Theme → Motion). CodeMirror puts its cursors where they belong; before the
// page is painted each is moved back to where it was seen, and glides from there (caretGlide.ts).
import { EditorView, ViewPlugin } from "@codemirror/view";
import { caretGlide } from "../../caretGlide";

type Glide = { x: number; y: number; glide: ReturnType<typeof caretGlide> };

export const glidingCursors = ViewPlugin.define((view: EditorView) => {
  let known = new Map<HTMLElement, Glide>();
  const look = () => {
    const smooth = document.documentElement.dataset.caret === "smooth",
      now = new Map<HTMLElement, Glide>();
    for (const el of view.scrollDOM.querySelectorAll<HTMLElement>(":scope > .cm-cursorLayer > .cm-cursor")) {
      const x = parseFloat(el.style.left) || 0,
        y = parseFloat(el.style.top) || 0;
      let k = known.get(el);
      if (!k) {
        const made: Glide = {
          x,
          y,
          glide: caretGlide((gx, gy) => {
            const [dx, dy] = [gx - made.x, gy - made.y];
            el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
          }),
        };
        // (Where it's first seen it simply is.)
        made.glide.to(x, y, true);
        k = made;
      } else if (k.x !== x || k.y !== y) {
        [k.x, k.y] = [x, y];
        k.glide.to(x, y, !smooth);
      }
      now.set(el, k);
    }
    for (const [el, k] of known) if (!now.has(el)) k.glide.stop();
    known = now;
  };
  const seen = new MutationObserver(look);
  const watch = () => {
    const layer = view.scrollDOM.querySelector(":scope > .cm-cursorLayer");
    if (layer) seen.observe(layer, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    look();
  };
  // (The layer is there once every plugin is made.)
  queueMicrotask(watch);
  return {
    destroy() {
      seen.disconnect();
      for (const k of known.values()) k.glide.stop();
    },
  };
});
