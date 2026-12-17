// Files as the protocol names them (file:// URIs), as the code view names them, and places in a text.
import type { Text } from "@codemirror/state";
import type * as lsp from "vscode-languageserver-protocol";
import { api } from "../../api";
import type { LspHost } from "./types";

export function toUri(abs: string): string {
  const p = abs.replace(/\\/g, "/").replace(/^\/+/, "");
  return `file:///${p
    .split("/")
    .map((s, i) => (i === 0 && /^[a-z]:$/i.test(s) ? s : encodeURIComponent(s)))
    .join("/")}`;
}
export function fromUri(uri: string): string {
  let p = decodeURIComponent(uri.replace(/^file:\/\//i, ""));
  if (/^\/[a-z]:/i.test(p)) p = p.slice(1).replace(/\//g, "\\");
  return p;
}
/** One spelling of a file's URI (servers write the drive letter and the colon in different ways). */
export const keyOf = (uri: string) => {
  const p = fromUri(uri);
  return /^[a-z]:/i.test(p) ? p.toLowerCase() : p;
};
/** A file a server names, as the code view names it: an open one's own name, else the path as the disk spells it
 *  (TypeScript 7 writes paths in small letters), in the view's folders; null when it isn't in them. */
export async function nameFor(
  uri: string,
  host: LspHost,
  open: Iterable<{ uri: string; path: string }>,
): Promise<string | null> {
  const k = keyOf(uri);
  for (const f of open) if (keyOf(f.uri) === k) return f.path;
  const abs = fromUri(uri);
  const real = await api<{ path: string }>(`/api/code/lsp/real?${new URLSearchParams({ path: abs })}`).then(
    (r) => r.path,
    () => abs,
  );
  return host.nameOf(real);
}

/** A protocol position in a text (UTF-16 columns, which is what the editor counts too). */
export function posIn(doc: Text, p: lsp.Position) {
  if (p.line >= doc.lines) return doc.length;
  const line = doc.line(p.line + 1);
  return Math.min(line.to, line.from + p.character);
}
/** A file's URI from its folder and its path there. */
export const uriOf = (at: { root: string; rel: string }) => toUri(`${at.root.replace(/[\\/]+$/, "")}/${at.rel}`);
