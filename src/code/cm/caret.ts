// The editor's gliding cursor (Settings → Theme → Motion): how long it takes follows the typing (caretPace.ts), for
// chat-words.css, which moves it.
import { EditorView, ViewPlugin } from "@codemirror/view";
import { caretPace } from "../../caretPace";

export const caretGlide = ViewPlugin.define((view: EditorView) => {
  const pace = caretPace();
  return {
    update(u) {
      if (u.selectionSet || u.docChanged) view.dom.style.setProperty("--caret-ms", `${pace()}ms`);
    },
  };
});
