// Formatting by the file's language server (textDocument/formatting, or rangeFormatting for a selection), when it's
// running and knows how; and what's noted once a file was formatted.
import i18n from "i18next";
import { indentUnit } from "@codemirror/language";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { fileOf } from "../shared";
import { noteFormatted } from "./store";
import { langOf, serverName, serverOf } from "./langs";
import type { FormatJob, Formatted } from "./file";

export function done(path: string, by: string, changed: boolean, note: string): Formatted {
  noteFormatted(path, by);
  return { ok: true, changed, by, note };
}

/** The file's language server formats it, when it's running and knows how (null: it can't). */
export async function byServer(job: FormatJob, sent: string): Promise<Formatted | null> {
  const view = job.view,
    p = view && LSPPlugin.get(view);
  if (!view || !p || !p.client.connected || view.state.facet(fileOf) !== job.path) return null;
  const caps = p.client.serverCapabilities;
  if (job.range ? !caps?.documentRangeFormattingProvider : !caps?.documentFormattingProvider) return null;
  const doc = view.state.doc,
    unit = view.state.facet(indentUnit);
  const options: lsp.FormattingOptions = { tabSize: view.state.tabSize, insertSpaces: !unit.includes("\t") };
  const lang = langOf(job.path),
    by = serverName(lang && serverOf(lang.id));
  let edits: lsp.TextEdit[] | null;
  try {
    p.client.sync();
    edits = job.range
      ? await p.client.request<lsp.DocumentRangeFormattingParams, lsp.TextEdit[] | null>(
          "textDocument/rangeFormatting",
          {
            textDocument: { uri: p.uri },
            range: { start: p.toPosition(job.range[0], doc), end: p.toPosition(job.range[1], doc) },
            options,
          },
        )
      : await p.client.request<lsp.DocumentFormattingParams, lsp.TextEdit[] | null>("textDocument/formatting", {
          textDocument: { uri: p.uri },
          options,
        });
  } catch (e) {
    return {
      ok: false,
      by,
      note: i18n.t("codeTools:format.serverError", { server: by, error: (e as Error)?.message || String(e) }),
    };
  }
  if (!edits?.length)
    return done(
      job.path,
      by,
      false,
      job.range ? i18n.t("codeTools:format.selectionAlready") : i18n.t("codeTools:format.already"),
    );
  if (job.text() !== sent || view.state.doc !== doc)
    return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
  const changes = edits.map((e) => ({
    from: p.fromPosition(e.range.start, doc),
    to: p.fromPosition(e.range.end, doc),
    insert: e.newText.replace(/\r\n?/g, "\n"),
  }));
  if (!job.apply(changes)) return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
  return done(job.path, by, true, i18n.t("codeTools:format.done", { formatter: by }));
}
