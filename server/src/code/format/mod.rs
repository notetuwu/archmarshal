// Formatting with Biome, a program of its own (the page's side is src/code/ext/format/). A file is formatted by the
// folder's own Biome when it has one (its program in a node_modules found walking up from the file), else by the one
// downloaded with the language servers (data/lsp/biome: Settings → Code editor → Formatting, or Language servers).
// The folder's biome.json counts as it is; without one, what its Prettier settings (.prettierrc written as data,
// package.json's "prettier") and .editorconfig say about width, tabs, quotes, semicolons and trailing commas is
// passed to Biome as options, and .prettierignore still leaves files out. The page sends the text as it is in the
// editor, saved or not, and gets the formatted text back. Biome formats whole files only, and not Less, JSON5, Vue,
// MDX or Handlebars, which Prettier did: those say "unknown", and the language server may do them.
//
//   GET    /api/code/x/format?root=        which Biome there is: downloaded, the folder's own  → FormatInfo
//   POST   /api/code/x/format {root, path, text, range?: [from, to]}
//            → {text, by, version} | {skip: "none" | "unknown" | "ignored" | "big"} | 422 {error, line?, col?}
//   POST   /api/code/x/format/install      downloads Biome  → FormatInfo
//   DELETE /api/code/x/format              removes the downloaded one  → FormatInfo
//
// The parts: common.rs (limits, staying in the folder), which.rs (which Biome), style.rs and editorconfig.rs (the
// folder's settings, .prettierignore), run.rs (running it), download.rs (the downloaded one), handle.rs (a file, the
// routes).
mod common;
mod download;
mod editorconfig;
mod handle;
mod run;
mod style;
#[cfg(test)]
mod tests;
mod which;

pub use handle::handle;
