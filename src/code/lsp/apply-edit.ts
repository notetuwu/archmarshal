// Changes a server asks for (a rename, a fix), to any file: open ones in their editors (one step to undo), the others
// on disk. Says how many edits were made.
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { getFile, saveFile } from "../files";
import type { LspHost } from "./types";
import { fromUri, nameFor, posIn } from "./uri";

export async function applyEdit(
  host: LspHost,
  open: () => Iterable<{ uri: string; path: string }>,
  edit: lsp.WorkspaceEdit | undefined,
): Promise<number> {
  if (!edit) return 0;
  const byUri = new Map<string, lsp.TextEdit[]>();
  for (const [uri, list] of Object.entries(edit.changes || {})) byUri.set(uri, list);
  for (const dc of edit.documentChanges || [])
    if ("edits" in dc)
      byUri.set(dc.textDocument.uri, [...(byUri.get(dc.textDocument.uri) || []), ...(dc.edits as lsp.TextEdit[])]);
  let n = 0,
    onDisk = 0;
  const skipped: string[] = [];
  for (const [uri, edits] of byUri) {
    const path = edits.length ? await nameFor(uri, host, open()) : null;
    if (!path || !edits.length) {
      if (edits.length) skipped.push(fromUri(uri));
      continue;
    }
    const doc = host.doc(path);
    if (doc) {
      host.apply(path, {
        changes: edits.map((e) => ({
          from: posIn(doc, e.range.start),
          to: posIn(doc, e.range.end),
          insert: e.newText,
        })),
        userEvent: "rename",
      });
    } else {
      const at = host.locate(path);
      if (!at) {
        skipped.push(path);
        continue;
      }
      const f = await getFile(at.root, at.rel);
      if (f.text == null) {
        skipped.push(path);
        continue;
      }
      const eol = /\r\n/.test(f.text) ? "\r\n" : "\n",
        lines = f.text.split(/\r?\n/);
      const off = (p: lsp.Position) => {
        let o = 0;
        for (let i = 0; i < Math.min(p.line, lines.length); i++) o += lines[i].length + 1;
        return o + Math.min(p.character, (lines[p.line] ?? "").length);
      };
      let text = lines.join("\n");
      for (const e of [...edits].sort((a, b) => off(b.range.start) - off(a.range.start)))
        text = text.slice(0, off(e.range.start)) + e.newText + text.slice(off(e.range.end));
      await saveFile(at.root, at.rel, eol === "\n" ? text : text.replace(/\n/g, eol), f.mtime);
      onDisk++;
    }
    n += edits.length;
  }
  if (skipped.length) host.say(i18n.t("code:lsp.edit.skipped", { count: skipped.length }));
  else if (onDisk)
    host.say(
      `${i18n.t("code:lsp.edit.changed", { count: byUri.size })} ${i18n.t("code:lsp.edit.saved", { count: onDisk })}`,
    );
  return n;
}
