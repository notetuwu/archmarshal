// A language server's entry is picked: its text goes in (a snippet with its tab stops), with what it brings along
// (the import of a name from another file), and what the server wants done after it.
import type { ChangeSpec, Text, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  insertCompletionText,
  pickedCompletion,
  snippet,
  startCompletion,
  type Completion,
} from "@codemirror/autocomplete";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { showSignatureHelp } from "../hover/signature";
import { toTemplate } from "../snippets/parse";
import type { Asked } from "./server-entry";

const offsetIn = (doc: Text, p: lsp.Position) => {
  if (p.line >= doc.lines) return doc.length;
  const l = doc.line(p.line + 1);
  return Math.min(l.to, l.from + p.character);
};
export interface Picked {
  item: lsp.CompletionItem;
  asked: Asked;
  back: number;
  ahead: number;
  text: string;
  asSnippet: boolean;
}
/** An entry of the server's is picked: its text goes in (a snippet with its tab stops), with what it brings along —
 *  what the list already said, or else what the server says when asked now (an import, mostly), put in once it
 *  answers. */
export function accept(view: EditorView, c: Completion, from: number, to: number, p: Picked) {
  const { asked, item } = p,
    state = view.state;
  const start = Math.max(0, from - p.back),
    end = Math.min(state.doc.length, to + p.ahead);
  // What came with the list is placed as things were then: before the word nothing has changed since, and what's
  // after it has moved by as much as was typed.
  const extra: ChangeSpec[] = [];
  const moved = (o: number) => (o <= asked.from - p.back ? o : o >= asked.to ? o + (to - asked.to) : -1);
  for (const e of item.additionalTextEdits || []) {
    const a = moved(offsetIn(asked.doc, e.range.start)),
      b = moved(offsetIn(asked.doc, e.range.end));
    if (a >= 0 && b >= a && b <= state.doc.length) extra.push({ from: a, to: b, insert: e.newText });
  }
  const live = LSPPlugin.get(view),
    client = live?.client.connected ? live.client : null;
  const later = !item.additionalTextEdits && asked.canResolve && client && live!.uri === asked.plugin.uri;
  if (later) {
    // (The server gets the text as it is before the entry goes in; the places it answers with are followed from there.)
    const uri = live!.uri;
    client.sync();
    void client
      .withMapping((mapping) =>
        client.request<lsp.CompletionItem, lsp.CompletionItem | null>("completionItem/resolve", item).then((full) => {
          const edits = full?.additionalTextEdits;
          if (!edits?.length || LSPPlugin.get(view)?.uri !== uri) return;
          const changes = edits
            .map((e) => ({
              from: mapping.mapPosition(uri, e.range.start, 1),
              to: mapping.mapPosition(uri, e.range.end, -1),
              insert: e.newText,
            }))
            .filter((x) => x.to >= x.from);
          view.dispatch({ changes, userEvent: "input.complete" });
        }),
      )
      .catch(() => {
        /* it goes in without what it would have brought */
      });
  }
  if (p.asSnippet) {
    snippet(toTemplate(p.text, state))(
      {
        state,
        dispatch: (tr) =>
          view.dispatch(extra.length ? state.update(tr as unknown as TransactionSpec, { changes: extra }) : tr),
      },
      c,
      start,
      end,
    );
  } else {
    view.dispatch(
      { ...insertCompletionText(state, p.text, start, end), annotations: pickedCompletion.of(c) },
      ...(extra.length ? [{ changes: extra }] : []),
    );
  }
  // What a server wants done after its entry: only what the editor has itself.
  const cmd = item.command?.command;
  if (cmd === "editor.action.triggerSuggest") setTimeout(() => startCompletion(view), 0);
  else if (cmd === "editor.action.triggerParameterHints") setTimeout(() => showSignatureHelp(view), 0);
}
