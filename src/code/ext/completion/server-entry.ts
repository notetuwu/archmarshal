// A language server's entry in the completion list: the stretch of the line it replaces, its kind and type, and its
// docs (asked for when it's chosen: completionItem/resolve). Picking it is in accept.ts.
import type { Text } from "@codemirror/state";
import type { Completion } from "@codemirror/autocomplete";
import type { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { KINDS } from "./kinds";
import { docBox, el, metas, type Entry } from "./meta";
import { accept } from "./accept";

export type Plugin = NonNullable<ReturnType<typeof LSPPlugin.get>>;
export interface Asked {
  plugin: Plugin;
  doc: Text;
  from: number;
  to: number;
  canResolve: boolean;
}
const oneLine = (s: string | undefined) => (s || "").replace(/\s+/g, " ").trim();

export function serverEntry(
  item: lsp.CompletionItem,
  defaults: lsp.CompletionList["itemDefaults"],
  asked: Asked,
  commit: readonly string[] | undefined,
): Entry {
  const { doc, from, to } = asked;
  const edit = item.textEdit,
    dflt = defaults?.editRange;
  const range = edit
    ? "range" in edit
      ? edit.range
      : edit.insert
    : dflt
      ? "insert" in dflt
        ? dflt.insert
        : dflt
      : null;
  const line = doc.lineAt(to);
  // Its own stretch of the line, when it isn't just the word before the cursor.
  let back = 0,
    ahead = 0;
  if (range && range.start.line === line.number - 1 && range.end.line === line.number - 1) {
    back = from - Math.min(to, line.from + range.start.character);
    ahead = Math.max(0, Math.min(line.to, line.from + range.end.character) - to);
  }
  const text = edit?.newText ?? item.textEditText ?? item.insertText ?? item.label;
  const asSnippet = (item.insertTextFormat ?? defaults?.insertTextFormat) === 2;
  const kind = KINDS[item.kind || 0] || "text";
  const old = !!item.deprecated || !!item.tags?.includes(1);
  const details = item.labelDetails;
  let resolved: Promise<lsp.CompletionItem> | null = null;
  const resolve = () =>
    (resolved ??= asked.canResolve
      ? asked.plugin.client.request<lsp.CompletionItem, lsp.CompletionItem>("completionItem/resolve", item).then(
          (r) => r || item,
          () => item,
        )
      : Promise.resolve(item));
  const show = (it: lsp.CompletionItem) => {
    const sig = it.detail && it.detail.trim() !== item.label ? el("pre", "cmp-doc-sig", it.detail.trim()) : null;
    let docs: HTMLElement | null = null;
    if (it.documentation && (typeof it.documentation === "string" ? it.documentation : it.documentation.value).trim()) {
      docs = el("div", "cmp-doc-text");
      docs.innerHTML = asked.plugin.docToHTML(it.documentation);
      // (Links in the docs open outside, not in place of the app.)
      for (const a of docs.querySelectorAll("a")) {
        a.target = "_blank";
        a.rel = "noreferrer";
      }
    }
    return docBox(old ? el("div", "cmp-doc-note", i18n.t("codeTools:completion.deprecated")) : null, sig, docs);
  };
  const c: Completion = {
    label: item.label,
    type: kind,
    detail: oneLine(details?.description ?? item.detail) || undefined,
    // (Asked for when the entry is chosen; what the list already had is shown at once when that's all there is.)
    info: () => (asked.canResolve ? resolve().then(show) : show(item)),
    apply: (view, completion, from, to) =>
      accept(view, completion, from, to, { item, asked, back, ahead, text, asSnippet }),
  };
  const chars = item.commitCharacters ?? commit;
  if (chars?.length) c.commitCharacters = chars;
  metas.set(c, { kind, sig: oneLine(details?.detail) || undefined, old });
  const filter = item.filterText || item.label;
  return {
    c,
    filter,
    lower: filter.toLowerCase(),
    sort: item.preselect ? "" : item.sortText || item.label,
    group: 0,
    back,
  };
}
