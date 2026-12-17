// The editor's language servers (the page's side; server/code/editor/ starts them): what makes it understand code —
// completion as you type, errors and warnings under the text, the type and docs on hover, the parameters of a call,
// go to definition, find references, rename, format. It's CodeMirror's LSP client (@codemirror/lsp-client), with a
// workspace of our own: the editor keeps every open file's state whether it's shown or not (cm/), so a file stays
// open to its server from when its tab opens until it closes, and what changed while it wasn't shown is sent too.
//
// One connection (one server process) per kind of server and folder, made when the first file of that kind opens,
// and let go a while after the last one closes. Go to definition, references and rename are done here rather than
// by the client's own commands, because those only know the files that are open: here a definition opens its file
// in a tab, references (and several definitions) show in a peek with every file (ext/peek/), and a rename changes the files that aren't open on disk.
//
// Here: types.ts (what the editor gives and gets), create.ts (the servers of one editor), conn.ts (one server's
// connection) with conn-problems.ts and server-requests.ts, workspace.ts (its open files), queries.ts and
// commands.ts (what the editor asks of them), navigate.ts and rename.ts (the commands that reach other files).
export { createLsp, type Lsp } from "./create";
export { lspList } from "./list";
export { fromUri, toUri } from "./uri";
export type { LspHost, LspInfo, LspReach, Problem, Sym } from "./types";
