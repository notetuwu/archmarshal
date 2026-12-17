// The snippets in the editor: what cm.ts puts into every file's editor (the completion list with them in it) and
// "Insert a snippet" of the command palette, which puts one in (around the selection when it has $TM_SELECTED_TEXT).
import i18n from "i18next";
import type { Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import { snippet } from "@codemirror/autocomplete";
import { pick, setEditorCommands, type PickItem } from "../../../commands";
import { closeLeftovers, completion } from "../completion";
import { fileOf, hostOf } from "../shared";
import { toTemplate } from "./parse";
import { snippetsFor, warmSnippets } from "./store";
import { describe } from "./builtin";

const rootOf = (view: EditorView) => {
  const path = view.state.facet(fileOf);
  return path ? (view.state.facet(hostOf)?.locate(path)?.root ?? null) : null;
};

/** Lists the file's snippets in the palette's box, and puts the picked one in at the cursor. */
function insertSnippet(view: EditorView): boolean {
  const path = view.state.facet(fileOf),
    host = view.state.facet(hostOf);
  if (!path || view.state.readOnly) return false;
  const list = snippetsFor(path, rootOf(view));
  if (!list.length) {
    host?.say(i18n.t("codeTools:snippets.none"));
    return true;
  }
  // (A snippet with two prefixes is listed once.)
  const once = list.filter((s) => !s.prefixes || s.prefixes[0] === s.prefix);
  const items: (PickItem & { body: string })[] = once.map((s) => ({
    label: s.prefixes && s.prefixes.length > 1 ? s.prefixes.join(", ") : s.prefix,
    description: [
      describe(s),
      ...(s.from === "built-in"
        ? []
        : s.from === "yours"
          ? [i18n.t("codeTools:snippets.fromYours")]
          : s.from === "pack"
            ? [s.pack?.title || ""]
            : [i18n.t("codeTools:snippets.fromFolder")]),
    ]
      .filter(Boolean)
      .join(" · "),
    body: s.body,
  }));
  void pick(i18n.t("codeTools:snippets.pickTitle"), items).then((it) => {
    if (!it || view.state.facet(fileOf) !== path) return;
    const sel = view.state.selection.main;
    snippet(toTemplate((it as (typeof items)[number]).body, view.state))(view, null, sel.from, sel.to);
    view.focus();
  });
  return true;
}
setEditorCommands({ "editor.insertSnippet": insertSnippet });

/** Goes into every file's editor (cm.ts): the completion list with the snippets in it. The person's and the folder's
 *  snippets are fetched when an editor first shows a file, so they're there by the time something is typed. (This is
 *  made again each time the editor is given another file's state: a list left open in that file is closed then.) */
export const snippets: Extension = [
  completion,
  ViewPlugin.define((view) => {
    warmSnippets(rootOf(view));
    closeLeftovers(view);
    return {};
  }),
];
