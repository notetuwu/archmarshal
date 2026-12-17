// A connection's problems: asked for (of the open files after each change, and of the folder's other files for the
// Problems tab, when the server answers for any file), kept by file, and put into a file's editor when it's shown.
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import type { Problem } from "./types";
import type { Conn } from "./conn";
import type { File } from "./workspace";
import { keyOf, nameFor } from "./uri";

export const problemOf = (path: string, d: lsp.Diagnostic, open: boolean): Problem => ({
  path,
  line: d.range.start.line + 1,
  col: d.range.start.character + 1,
  endCol: d.range.end.line === d.range.start.line ? d.range.end.character + 1 : d.range.start.character + 1,
  severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error",
  message: typeof d.message === "string" ? d.message : d.message.value,
  source: d.source ? `${d.source}${d.code != null ? ` ${d.code}` : ""}` : d.code != null ? String(d.code) : undefined,
  open,
});
/** Asks the server about each of the folder's files of its kinds that isn't open, one after the other. */
export async function sweepFiles(c: Conn) {
  if (!c.sweeps || !c.client.connected) return;
  if (c.sweeping) {
    c.sweepAgain = true;
    return;
  }
  c.sweeping = true;
  try {
    c.client.sync();
    const list = c.project!,
      open = new Set(c.workspace.files.map((f) => keyOf(f.uri))),
      seen = new Set<string>();
    let n = 0;
    for (const x of list) {
      const k = keyOf(x.uri);
      if (open.has(k) || seen.has(k)) continue;
      if (c.sweepAgain || c.project !== list || !c.client.connected) return;
      seen.add(k);
      const r = await c.client
        .request<lsp.DocumentDiagnosticParams, lsp.DocumentDiagnosticReport>("textDocument/diagnostic", {
          textDocument: { uri: x.uri },
        })
        .catch(() => null);
      if (r?.kind !== "full" || c.workspace.getFile(x.uri)) continue;
      if (r.items.length) c.others.set(k, { path: x.path, list: r.items });
      else c.others.delete(k);
      if (++n % 200 === 0) c.host.changed();
    }
    // (A file that's gone from the folder, or was opened meanwhile, has no problems of its own here any more.)
    for (const k of [...c.others.keys()]) if (!seen.has(k)) c.others.delete(k);
    c.host.changed();
  } finally {
    c.sweeping = false;
    if (c.sweepAgain) {
      c.sweepAgain = false;
      clearTimeout(c.sweepT);
      c.sweepT = window.setTimeout(() => void c.sweep(), 300);
    }
  }
}
export async function pullProblems(c: Conn) {
  if (c.state !== "ready" || !c.client.connected) return;
  if (c.pulling) {
    c.again = true;
    return;
  }
  c.pulling = true;
  try {
    c.client.sync();
    if (!c.client.serverCapabilities?.diagnosticProvider) return;
    const list = [...c.workspace.files].sort((a, b) => Number(!!b.getView()) - Number(!!a.getView()));
    for (const f of list) {
      const doc = f.doc;
      const r = await c.client
        .request<lsp.DocumentDiagnosticParams, lsp.DocumentDiagnosticReport>("textDocument/diagnostic", {
          textDocument: { uri: f.uri },
        })
        .catch(() => null);
      if (r?.kind === "full" && c.workspace.files.includes(f)) gotProblems(c, f.uri, r.items, doc);
    }
  } finally {
    c.pulling = false;
    if (c.again) {
      c.again = false;
      c.touched();
    }
  }
}
export function gotProblems(c: Conn, uri: string, list: lsp.Diagnostic[], doc: Text | undefined) {
  const f = c.workspace.getFile(uri);
  // (A file that isn't open: kept for the Problems tab, when it's in the view's folders.)
  if (!f) {
    void gotOther(c, uri, list);
    return;
  }
  if (!doc) return;
  c.problems.set(keyOf(uri), { list, doc });
  const v = f.getView();
  if (v) showProblems(c, f, v);
  c.host.changed();
}
async function gotOther(c: Conn, uri: string, list: lsp.Diagnostic[]) {
  const k = keyOf(uri);
  if (!list.length) {
    if (c.others.delete(k)) c.host.changed();
    return;
  }
  const path =
    c.others.get(k)?.path ??
    c.project?.find((x) => keyOf(x.uri) === k)?.path ??
    (await nameFor(uri, c.host, c.owner.open()));
  if (!path || c.workspace.getFile(uri)) return;
  c.others.set(k, { path, list });
  c.host.changed();
}
export function showProblems(c: Conn, f: File, view: EditorView) {
  const p = c.problems.get(keyOf(f.uri)),
    plugin = LSPPlugin.get(view);
  // (Problems about an older text than the server has now: newer ones are on their way.)
  if (!p || !plugin || p.doc !== f.doc) return;
  const doc = view.state.doc,
    synced = plugin.syncedDoc === f.doc ? plugin : null;
  const at = (pos: lsp.Position) => {
    try {
      const n = plugin.fromPosition(pos, f.doc);
      return synced ? synced.unsyncedChanges.mapPos(n) : Math.min(n, doc.length);
    } catch {
      return 0;
    }
  };
  const list: Diagnostic[] = p.list.map((d) => ({
    from: at(d.range.start),
    to: Math.max(at(d.range.start), at(d.range.end)),
    severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error",
    message: typeof d.message === "string" ? d.message : d.message.value,
    source: d.source ? `${d.source}${d.code != null ? ` ${d.code}` : ""}` : undefined,
  }));
  view.dispatch(setDiagnostics(view.state, list));
}
export function countProblems(c: Conn, path: string) {
  const f = c.workspace?.files.find((x) => x.path === path),
    p = f && c.problems.get(keyOf(f.uri));
  let errors = 0,
    warnings = 0;
  for (const d of p?.list || []) {
    if (d.severity == null || d.severity === 1) errors++;
    else if (d.severity === 2) warnings++;
  }
  return { errors, warnings };
}
