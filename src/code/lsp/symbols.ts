// The names a file defines, nested as its server says (the breadcrumbs, Breadcrumbs.tsx).
import type * as lsp from "vscode-languageserver-protocol";
import type { Sym } from "./types";
import type { Conn } from "./conn";
import type { File } from "./workspace";

/** null: no server is running for it, or it can't say. Lines and columns from 1. */
export async function fileSymbols(conn: Conn, file: File): Promise<Sym[] | null> {
  if (conn.state !== "ready" || !conn.client.connected) return null;
  const caps = conn.client.serverCapabilities;
  if (caps && !caps.documentSymbolProvider) return null;
  conn.client.sync();
  const r = await conn.client
    .request<lsp.DocumentSymbolParams, (lsp.DocumentSymbol | lsp.SymbolInformation)[] | null>(
      "textDocument/documentSymbol",
      { textDocument: { uri: file.uri } },
    )
    .catch(() => null);
  if (!r) return null;
  const at = (p: lsp.Position) => ({ line: p.line + 1, col: p.character + 1 });
  const make = (s: lsp.DocumentSymbol | lsp.SymbolInformation): Sym =>
    "location" in s
      ? {
          name: s.name,
          kind: s.kind,
          from: at(s.location.range.start),
          to: at(s.location.range.end),
          at: at(s.location.range.start),
          kids: [],
        }
      : {
          name: s.name,
          detail: s.detail,
          kind: s.kind,
          from: at(s.range.start),
          to: at(s.range.end),
          at: at(s.selectionRange.start),
          kids: (s.children || []).map(make),
        };
  return r.map(make);
}
