// An editor in the page for one group of tabs: it shows one of the files at a time, and keeps each one's place.
import { EditorView } from "@codemirror/view";
import { lspOf } from "./commands";
import { FLASH_MS, flashNow, type EditorsCtx, type Shown } from "./parts";

export function editorView(ctx: EditorsCtx, parent: HTMLElement) {
  const { bufs, lsp, blank, release, cursor } = ctx;
  const s: Shown = { view: new EditorView({ parent, state: blank() }), path: null, timer: 0 };
  lspOf.set(s.view, lsp);
  return {
    /** Shows one of the files (null: none). The one shown before keeps its place; a file shown elsewhere comes here. */
    show(path: string | null) {
      if (path === s.path) return;
      release(s);
      const buf = path ? bufs.get(path) : undefined;
      if (!buf || !path) {
        s.view.setState(blank());
        return;
      }
      if (buf.at) {
        const other = buf.at;
        release(other);
        other.view.setState(blank());
      }
      // A highlight that ran out while the file wasn't looked at isn't played again.
      if (buf.flashAt && Date.now() - buf.flashAt > FLASH_MS) {
        buf.state = buf.state.update({ effects: flashNow.of(null) }).state;
        buf.flashAt = 0;
      }
      s.path = path;
      buf.at = s;
      s.view.setState(buf.state);
      if (buf.scroll) s.view.dispatch({ effects: buf.scroll });
      if (buf.flashAt)
        s.timer = window.setTimeout(() => {
          if (s.path === path && buf.at === s) s.view.dispatch({ effects: flashNow.of(null) });
        }, FLASH_MS);
      cursor(s.view);
    },
    destroy() {
      release(s);
      s.view.destroy();
    },
  };
}
