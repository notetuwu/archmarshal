// What a connection's client is made with: what it tells the server it can do, the problems the server sends by
// itself, typing reaching the server, and the server's progress (the status bar shows it).
import { EditorView } from "@codemirror/view";
import type { LSPClientConfig } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { lspCompletion } from "../ext/completion";
import { lspHover } from "../ext/hover";
import type { Conn } from "./conn";
import { Files } from "./workspace";
import { toUri } from "./uri";

export function clientOptions(conn: Conn): LSPClientConfig {
  return {
    rootUri: toUri(conn.root),
    timeout: 20000,
    workspace: (c) => (conn.workspace = new Files(c, conn)),
    extensions: [
      // (Completion and the hover, with the parameters of a call, are parts of their own: ext/completion/, ext/hover/.)
      lspCompletion,
      lspHover,
      {
        clientCapabilities: {
          window: { workDoneProgress: true },
          workspace: {
            configuration: true,
            workspaceFolders: true,
            applyEdit: true,
            workspaceEdit: { documentChanges: true },
            didChangeWatchedFiles: { dynamicRegistration: true },
          },
          textDocument: {
            publishDiagnostics: { versionSupport: false },
            diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false },
            documentSymbol: { hierarchicalDocumentSymbolSupport: true },
          },
        },
      },
      // Problems a server sends by itself: by file, and into its editor when it's shown (or when it's shown next).
      {
        notificationHandlers: {
          "textDocument/publishDiagnostics": (_c, p: lsp.PublishDiagnosticsParams) => {
            const f = conn.workspace.getFile(p.uri);
            conn.gotProblems(p.uri, p.diagnostics, f?.doc);
            return true;
          },
        },
      },
      // What's typed reaches the server a moment after typing stops (and the problems are asked for again then).
      EditorView.updateListener.of((u) => {
        if (u.docChanged) conn.touched();
      }),
    ],
    notificationHandlers: {
      "$/progress": (
        _c,
        p: { token: string | number; value: { kind: string; title?: string; message?: string; percentage?: number } },
      ) => {
        if (p.value.kind === "end") conn.progress.delete(p.token);
        else {
          const was = conn.progress.get(p.token) || "";
          conn.progress.set(
            p.token,
            [
              p.value.title || was.split(" · ")[0],
              p.value.message,
              p.value.percentage != null ? `${Math.round(p.value.percentage)}%` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          );
        }
        conn.host.changed();
        return true;
      },
      "window/logMessage": () => true,
    },
  };
}
