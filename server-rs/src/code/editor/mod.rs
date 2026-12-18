// The code editor's server part: the language servers that make it understand code (completion, errors as you type,
// go to definition, rename), and the keyboard shortcuts the person changed (shared/editor.rs says what goes over the
// line; the page's side is src/code/lsp/ and src/commands/).
//
// A language server is a program of its own that speaks the Language Server Protocol over its stdin and stdout. The
// page talks to one over a WebSocket (`/api/code/lsp/ws?server=…&root=…`), and this passes the messages through,
// adding and taking off the protocol's "Content-Length" headers. Each connection is a process of its own, started
// in the folder and ended when the page lets go of it. TypeScript and JavaScript are TypeScript 7's own server (the
// native one, `tsc --lsp`): the folder's own TypeScript when it has 7 or later, else one downloaded. That one, Python's
// (Pyrefly) and Biome (CSS, HTML and JSON: errors and formatting) are programs of their own, downloaded from npm's
// registry or PyPI without npm into the data folder when the person asks for them (Settings → Language servers, or
// the editor's status bar); rust-analyzer, gopls and clangd are the person's own, found on the PATH. What npm
// installed before (pyright, vscode-langservers-extracted) still runs while Node is on the PATH.
//
//   GET    /api/code/lsp?root=            what's there (for a folder: its own TypeScript counts) → LspList
//   GET    /api/code/lsp/real?path=       a file's path as the disk spells it (servers may write it in small letters)
//   POST   /api/code/lsp/<id>/install     downloads a server (and the others that come in the same package)
//   DELETE /api/code/lsp/<id>             removes a downloaded one
//   GET    /api/code/keys                 the shortcuts the person changed   → {bindings}
//   PUT    /api/code/keys {bindings}      saves them
//
// The parts: servers.rs (which there are), find.rs (where their programs are), install.rs (downloads, the list),
// fetch.rs and unpack.rs (a download from a registry),
// running.rs, connect.rs and pipe.rs (the processes, the WebSocket), keys.rs (the shortcuts), handle.rs (the routes).
mod connect;
mod fetch;
pub mod find;
mod handle;
pub mod install;
mod keys;
mod pipe;
mod running;
pub mod servers;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_fetch;
#[cfg(test)]
mod tests_real;
mod unpack;

pub use connect::lsp_upgrade;
pub use find::{NO_NODE, Node, absolute, node, on_path};
pub use handle::handle_editor;
pub use running::end_all;
