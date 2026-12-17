// Rename: the name at the cursor, asked for in a small dialog over the text, changed by the server in every file
// (the files that aren't open on disk).
import { showDialog, type EditorView } from "@codemirror/view";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { ask, spotAt } from "../ext/here";
import type { LspCtx } from "./types";

export async function renameAt(ctx: LspCtx, view: EditorView) {
  const { host } = ctx;
  const p = ctx.ready(view);
  if (!p) return ctx.noServer(view);
  const head = view.state.selection.main.head,
    spot = spotAt(view.state, head);
  let word = spot.word;
  if (!word || (spot.kind !== "name" && spot.kind !== "string"))
    return host.say(
      spot.kind === "comment"
        ? i18n.t("code:lsp.rename.comment")
        : spot.kind === "keyword"
          ? i18n.t("code:lsp.rename.keyword", { word: spot.text })
          : i18n.t("code:lsp.rename.blank"),
    );
  // (When the server can say beforehand whether it can be renamed, and what the name is, it's asked.)
  const rp = p.client.serverCapabilities?.renameProvider;
  if (rp && typeof rp === "object" && rp.prepareProvider) {
    p.client.sync();
    let why = "";
    const r = await ask<lsp.PrepareRenameResult | null>(
      p.client,
      "textDocument/prepareRename",
      { textDocument: { uri: p.uri }, position: p.toPosition(head) },
      3000,
      (m) => (why = m),
    );
    if (r === null || why)
      return host.say(
        spot.kind === "string"
          ? why
            ? i18n.t("code:lsp.rename.stringWhy", { reason: why })
            : i18n.t("code:lsp.rename.string")
          : why
            ? i18n.t("code:lsp.rename.cantWhy", { name: spot.text, reason: why })
            : i18n.t("code:lsp.rename.cant", { name: spot.text }),
      );
    const range = r && ("range" in r ? r.range : "start" in r ? r : null);
    if (range && view.state.doc === p.syncedDoc) {
      const from = p.fromPosition(range.start),
        to = p.fromPosition(range.end);
      if (from < to) word = { from, to };
    }
  }
  const old = view.state.sliceDoc(word.from, word.to);
  const { close, result } = showDialog(view, {
    label: i18n.t("code:lsp.rename.label", { name: old }),
    input: { name: "name", value: old },
    focus: true,
    submitLabel: i18n.t("common:actions.rename"),
    class: "cs-rename",
    top: true,
  });
  const form = await result;
  view.dispatch({ effects: close });
  const name = (form?.elements.namedItem("name") as HTMLInputElement | null)?.value.trim();
  if (!name || name === old) return;
  p.client.sync();
  try {
    const edit = await p.client.request<lsp.RenameParams, lsp.WorkspaceEdit | null>("textDocument/rename", {
      textDocument: { uri: p.uri },
      position: p.toPosition(word.from),
      newName: name,
    });
    if (!edit) return host.say(i18n.t("code:lsp.rename.cant", { name: old }));
    const n = await ctx.applyEdit(edit);
    if (
      n > 0 &&
      !(edit.changes && Object.keys(edit.changes).length > 1) &&
      !(edit.documentChanges && edit.documentChanges.length > 1)
    )
      host.say(i18n.t("code:lsp.rename.done", { count: n }));
  } catch (e) {
    host.say(i18n.t("code:lsp.rename.error", { error: (e as Error)?.message || e }));
  }
  view.focus();
}
