// Formatting with Prettier, as an editor with the Prettier extension does it (the page's side is
// src/code/ext/format/). A file is formatted by the folder's own Prettier when it has one (in a node_modules found
// walking up from the file), so its version, its plugins and its settings (.prettierrc in any of its forms,
// package.json's "prettier", .editorconfig, .prettierignore) are the ones that count; else by one downloaded into the
// data folder when the person asks for it (Settings → Code editor → Formatting). Prettier runs in a program of its
// own (the Node on the PATH, as the language servers do: ../editor/), one for each Prettier, kept a while for the
// next file; the page sends the text as it is in the editor, saved or not, and gets the formatted text back.
//
//   GET    /api/code/x/format?root=        which Prettier there is: downloaded, the folder's own  → FormatInfo
//   POST   /api/code/x/format {root, path, text, range?: [from, to]}
//            → {text, by, version} | {skip: "none" | "unknown" | "ignored"} | 422 {error, line?, col?}
//   POST   /api/code/x/format/install      downloads Prettier (with npm)  → FormatInfo
//   DELETE /api/code/x/format              removes the downloaded one     → FormatInfo
//
// The parts: common.rs (limits, staying in the folder), which.rs (which Prettier), runner.rs and runner.mjs (the
// script it runs in), workers.rs (the programs running), download.rs (the downloaded one), handle.rs (formatting a
// file, the routes). Finding a program on the PATH and the Node that runs it are the language servers' own.
mod common;
mod download;
mod handle;
mod runner;
#[cfg(test)]
mod tests;
mod which;
mod workers;

pub use handle::handle;
pub use workers::end_all;
