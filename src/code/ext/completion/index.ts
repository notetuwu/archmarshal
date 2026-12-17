// Completion as you type: one list from the file's language server (when it has one), the snippets for its language
// (../snippets/) and, where no server answers, what the editor's own language knows (CSS properties and values,
// HTML tags, Python's names) and the words of the file. The list is filtered and put in order
// here rather than by CodeMirror: what starts with what was typed comes first (the same capitals before others),
// then names whose parts start with it ("gEBI" finds getElementById), then the rest; within that the server's own
// order holds. Each entry has a glyph for its kind, the letters that matched marked, its type at the right, and its
// docs in a panel beside the list (asked for when the entry is chosen: completionItem/resolve). A server's snippets
// get tab stops, and what an entry brings along (the import of a name from another file) goes in when it's picked.
//
// Here: source.ts (the list's source) with server-entry.ts, accept.ts, snippet-entry.ts and local.ts (the entries of
// each kind), build.ts and match.ts (filtering and order), meta.ts, kinds.ts (glyphs), none-note.ts.
import i18n from "i18next";
import { Prec, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionStatus,
  type Completion,
} from "@codemirror/autocomplete";
import type { LSPClientExtension } from "@codemirror/lsp-client";
import { GLYPHS, KIND_NAMES } from "./kinds";
import { el, metas } from "./meta";
import { complete } from "./source";
import { noneAt, noneNote } from "./none-note";

export { kindGlyph } from "./kinds";
export { closeLeftovers } from "./none-note";

// ---- How an entry is drawn ----
function glyph(c: Completion) {
  const kind = metas.get(c)?.kind || "text";
  const span = el("span", `cmp-ico k-${kind}`);
  span.title = KIND_NAMES[kind] ? i18n.t(KIND_NAMES[kind], { ns: "codeTools" }) : "";
  span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${GLYPHS[kind] || GLYPHS.text}</svg>`;
  return span;
}

/** Goes into every file's editor (snippets.ts puts it there): the list, its look and its keys. Enter and the arrows
 *  are the editor's own (cm.ts); Tab takes the chosen entry too, also while a snippet is being filled in (with the list
 *  closed, Tab goes on to the snippet's next place). Escape closes the list, and only then leaves a snippet. */
export const completion: Extension = [
  autocompletion({
    override: [complete],
    icons: false,
    defaultKeymap: false,
    activateOnTypingDelay: 60,
    maxRenderedOptions: 120,
    tooltipClass: () => "cmp-pop",
    optionClass: (c) => {
      const m = metas.get(c);
      return m?.old ? "cmp-old" : m?.kind === "snippet" ? "cmp-snip" : "";
    },
    addToOptions: [
      { position: 20, render: glyph },
      {
        position: 60,
        render: (c) => {
          const sig = metas.get(c)?.sig;
          return sig ? el("span", "cmp-sig", sig) : null;
        },
      },
      {
        position: 90,
        render: (c) => {
          const tag = metas.get(c)?.tag;
          return tag ? el("span", "cmp-tag", tag) : null;
        },
      },
    ],
  }),
  noneNote,
  Prec.highest(
    keymap.of([
      // (Tab takes the entry first, then the model's suggestion (inlineAi.ts), then a snippet's next place, then indents.)
      { key: "Tab", run: acceptCompletion },
      // (Escape with the list up only closes the list: a snippet being filled in goes on, as in VS Code.)
      { key: "Escape", run: (view) => completionStatus(view.state) !== null && closeCompletion(view) },
      {
        key: "Escape",
        run: (view) => view.state.field(noneNote, false) != null && (view.dispatch({ effects: noneAt.of(null) }), true),
      },
    ]),
  ),
];

/** Goes to a file's language server with its connection (lsp.ts): what the list can take from it, beyond what the
 *  client says by itself (snippets, Markdown docs). The list itself is `completion` above, there with or without a
 *  server. (Only what the client doesn't already say is named here: it merges lists into something that isn't one.) */
export const lspCompletion: LSPClientExtension = {
  clientCapabilities: {
    textDocument: {
      completion: {
        completionItem: {
          deprecatedSupport: true,
          preselectSupport: true,
          labelDetailsSupport: true,
          commitCharactersSupport: true,
          tagSupport: { valueSet: [1] },
          resolveSupport: { properties: ["documentation", "detail", "additionalTextEdits"] },
        },
      },
    },
  },
  editorExtension: [],
};
