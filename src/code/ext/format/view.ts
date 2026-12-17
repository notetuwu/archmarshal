// Formatting as the editor asks for it: "Format the file" and "Format the selection" on a view, why they can't work
// now (for the menus), and formatting a file as it's saved.
import i18n from "i18next";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import { fileOf, hostOf } from "../shared";
import { extOf, langOf, PRETTIER_KNOWS, serverFormats } from "./langs";
import { formatFile, type FormatJob } from "./file";

const locked = () => i18n.t("codeTools:menu.readOnly");

/** A job for the file a view shows. */
function jobOf(view: EditorView, range?: [number, number]): FormatJob {
  const path = view.state.facet(fileOf),
    host = view.state.facet(hostOf);
  return {
    path,
    at: path ? (host?.locate(path) ?? null) : null,
    view,
    range,
    text: () => (view.state.facet(fileOf) === path ? view.state.doc.toString() : null),
    apply: (changes) => {
      if (view.state.facet(fileOf) !== path || view.state.readOnly) return false;
      view.dispatch({ changes, userEvent: "format" });
      return true;
    },
  };
}
/** "Format the file" and "Format the selection", run on a view: says how it went. `noServer`: what to say instead
 *  when nothing can format it (lsp.ts says what's up with the language server). */
export async function formatView(view: EditorView, o: { selection?: boolean; noServer?: () => void } = {}) {
  const say = (text: string, ok?: boolean) => view.state.facet(hostOf)?.say(text, ok);
  if (view.state.readOnly) return say(locked());
  const sel = view.state.selection.main;
  if (o.selection && sel.empty) return say(i18n.t("codeTools:format.selectFirst"));
  const r = await formatFile(jobOf(view, o.selection ? [sel.from, sel.to] : undefined));
  // (A kind of file only a language server formats, and that isn't running: lsp.ts says what's up with it.)
  const p = LSPPlugin.get(view),
    path = view.state.facet(fileOf),
    lang = langOf(path);
  // (Its server never formats, Pyright say: installing or starting it wouldn't help.)
  if (r.none && lang && !PRETTIER_KNOWS.has(extOf(path)) && !serverFormats(lang.id))
    return say(i18n.t("codeTools:format.nothingFormats", { lang: lang.name }));
  if (r.none && o.noServer && !PRETTIER_KNOWS.has(extOf(path)) && !(p && p.client.connected)) return o.noServer();
  say(r.note, r.ok);
}
/** Why "Format the file" (or the selection) can't work in this view now ("": it can, or it's for the command to
 *  find out: Prettier is asked only when it's run). */
export function formatOff(state: EditorState, view: EditorView, selection = false): string {
  if (state.readOnly) return locked();
  if (selection && state.selection.main.empty) return i18n.t("codeTools:format.selectFirst");
  const path = state.facet(fileOf),
    host = state.facet(hostOf);
  if (path && host?.locate(path) && PRETTIER_KNOWS.has(extOf(path))) return "";
  const p = LSPPlugin.get(view),
    caps = p && p.client.connected ? p.client.serverCapabilities : null;
  if (!p || !p.client.connected) return i18n.t("codeTools:format.offNoServer");
  if (caps && !(selection ? caps.documentRangeFormattingProvider : caps.documentFormattingProvider))
    return selection ? i18n.t("codeTools:format.offSelection") : i18n.t("codeTools:format.offFile");
  return "";
}

/** Formats a file as it's saved (CodeSpace.tsx, when Settings → Code editor → Saving says so), shown or not: what to
 *  say when it couldn't be ("" when it was, or when nothing formats this kind of file). */
export async function formatForSave(
  path: string,
  at: { root: string; rel: string } | null,
  e: {
    docText(path: string): string | null;
    edit(path: string, changes: { from: number; to: number; insert: string }[]): boolean;
    viewOf(path: string): EditorView | null;
  },
): Promise<string> {
  const r = await formatFile({
    path,
    at,
    view: e.viewOf(path),
    text: () => e.docText(path),
    apply: (changes) => e.edit(path, changes),
  });
  if (r.ok) return r.fell ? r.note : "";
  return r.none && !r.fell
    ? ""
    : i18n.t("codeTools:format.savedUnformatted", {
        file: path.split("/").pop(),
        reason: r.note.replace(` ${i18n.t("codeTools:format.unchanged")}`, ""),
      });
}
