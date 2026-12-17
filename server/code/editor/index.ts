// The code editor's server part: the language servers that make it understand code (completion, errors as you type,
// go to definition, rename), and the keyboard shortcuts the person changed (shared/editor.ts says what goes over the
// line; the page's side is src/code/lsp/ and src/commands/).
//
// A language server is a program of its own that speaks the Language Server Protocol over its stdin and stdout. The
// page talks to one over a WebSocket (`/api/code/lsp/ws?server=…&root=…`), and this passes the messages through,
// adding and taking off the protocol's "Content-Length" headers. Each connection is a process of its own, started
// in the folder and ended when the page lets go of it. TypeScript and JavaScript are TypeScript 7's own server (the
// native one, `tsc --lsp`): the folder's own TypeScript when it has 7 or later, else one downloaded. That one and
// those for Python (pyright) and CSS, HTML and JSON are downloaded with npm into the data folder when the person asks
// for them (Settings → Language servers, or the editor's status bar); rust-analyzer, gopls and clangd are the
// person's own, found on the PATH.
//
//   GET    /api/code/lsp?root=            what's there (for a folder: its own TypeScript counts) → LspList
//   GET    /api/code/lsp/real?path=       a file's path as the disk spells it (servers may write it in small letters)
//   POST   /api/code/lsp/<id>/install     downloads a server (and the others that come in the same package)
//   DELETE /api/code/lsp/<id>             removes a downloaded one
//   GET    /api/code/keys                 the shortcuts the person changed   → {bindings}
//   PUT    /api/code/keys {bindings}      saves them
//
// The parts: servers.ts (which there are), find.ts (where their programs are), install.ts (downloads, the list),
// running.ts and connect.ts (the processes, the WebSocket), keys.ts (the shortcuts), handle.ts (the REST routes).
export { handleEditor } from "./handle";
export { lspUpgrade } from "./connect";
