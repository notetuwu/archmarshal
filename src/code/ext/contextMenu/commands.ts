// What the menu's own commands do: cut, copy and paste (what's selected, or the whole lines the cursors are on),
// search for this in all files, and make a type from the selection.
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import i18n from "i18next";
import { run, setEditorCommands } from "../../../commands";
import { hostOf } from "../shared";
import { subject } from "./entries";
import { openAtCursor } from "./open";

const say = (view: EditorView, text: string) => view.state.facet(hostOf)?.say(text);
const locked = () => i18n.t("codeTools:menu.readOnly");
/** What cut and copy take: what's selected, or (nothing selected) the lines the cursors are on, whole. */
function taken(state: EditorState) {
  const parts: string[] = [],
    ranges: { from: number; to: number }[] = [];
  for (const r of state.selection.ranges)
    if (!r.empty) {
      parts.push(state.sliceDoc(r.from, r.to));
      ranges.push({ from: r.from, to: r.to });
    }
  if (parts.length) return { text: parts.join(state.lineBreak), ranges };
  let upto = -1;
  for (const r of state.selection.ranges) {
    const line = state.doc.lineAt(r.from);
    if (line.number > upto) {
      parts.push(line.text);
      ranges.push({ from: line.from, to: Math.min(state.doc.length, line.to + 1) });
    }
    upto = line.number;
  }
  return { text: parts.join(state.lineBreak) + state.lineBreak, ranges };
}
const clipboardSays = (e: unknown) =>
  (e as Error)?.name === "NotAllowedError"
    ? i18n.t("codeTools:menu.clipboardBlocked")
    : (e as Error)?.message || String(e);
function copy(view: EditorView) {
  const { text } = taken(view.state);
  navigator.clipboard
    .writeText(text)
    .catch((e) => say(view, i18n.t("codeTools:menu.copyError", { error: clipboardSays(e) })));
  return true;
}
function cut(view: EditorView) {
  const state = view.state;
  if (state.readOnly) {
    say(view, locked());
    return true;
  }
  const { text, ranges } = taken(state);
  navigator.clipboard.writeText(text).then(
    // (Taken out once it's safely copied, and only if nothing changed meanwhile.)
    () => {
      if (view.state === state) view.dispatch({ changes: ranges, scrollIntoView: true, userEvent: "delete.cut" });
    },
    (e) => say(view, i18n.t("codeTools:menu.cutError", { error: clipboardSays(e) })),
  );
  return true;
}
function paste(view: EditorView) {
  if (view.state.readOnly) {
    say(view, locked());
    return true;
  }
  navigator.clipboard.readText().then(
    (text) => {
      if (text && !view.state.readOnly)
        view.dispatch(view.state.replaceSelection(text.replace(/\r\n?/g, "\n")), {
          scrollIntoView: true,
          userEvent: "input.paste",
        });
    },
    (e) => say(view, i18n.t("codeTools:menu.pasteError", { error: clipboardSays(e) })),
  );
  return true;
}
/** Shows a tab of the side bar and hands it something to start from. A tab is made the first time it's shown, so
 *  what it's given is sent once it's there to hear it. */
function toSide(tab: string, event: string, detail: Record<string, string>) {
  if (!run(`side.${tab}`)) return;
  const send = () => dispatchEvent(new CustomEvent(event, { detail }));
  const there = () => !!document.querySelector(`.cs-pane[data-tab="${tab}"]`);
  if (there()) return send();
  let tries = 0;
  const wait = () => {
    if (there()) setTimeout(send, 30);
    else if (++tries < 60) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
function searchThis(view: EditorView) {
  const query = subject(view.state).split("\n")[0].trim();
  if (!query) {
    say(view, i18n.t("codeTools:menu.searchNothing"));
    return true;
  }
  toSide("search", "cs:search", { query });
  return true;
}
function typeOfSelection(view: EditorView) {
  const sel = view.state.selection.main,
    text = view.state.sliceDoc(sel.from, sel.to);
  if (!text.trim()) {
    say(view, i18n.t("codeTools:menu.typeNothing"));
    return true;
  }
  toSide("types", "cs:types", { text });
  return true;
}
setEditorCommands({
  "editor.cut": cut,
  "editor.copy": copy,
  "editor.paste": paste,
  "editor.searchSelection": searchThis,
  "editor.typeFromSelection": typeOfSelection,
  "editor.contextMenu": (view) => {
    openAtCursor(view);
    return true;
  },
});
