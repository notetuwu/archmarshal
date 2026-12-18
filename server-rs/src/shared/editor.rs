// What the code editor's own server part says (server/code/editor/): the language servers that make the editor
// understand code (completion, errors, go to definition), and the keyboard shortcuts the person changed.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

str_enum! {
    /// "download": Archmarshal downloads it (from npm's or PyPI's registry, without npm, into its data folder); "path":
    /// a program of its own the person
    /// installs (rust-analyzer, gopls, clangd), found on the PATH.
    pub enum LspSource { Download = "download", Path = "path" }
}
/// One language server: where it comes from, and whether it's here.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LspServerInfo {
    pub id: String,
    /// "TypeScript and JavaScript"
    pub name: String,
    /// The kinds of file it understands, as extensions without the dot.
    pub exts: Vec<String>,
    pub source: LspSource,
    /// It can be started now.
    pub ready: bool,
    /// Being installed.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub installing: Option<bool>,
    /// Why the last install failed, or why it can't be found.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub error: Option<String>,
    /// For one on the PATH: the program's name; for a download: what's installed (with its version once it is).
    pub what: String,
    /// What npm installed for it before ("pyright 1.1.405"), which needs Node.js; used until it's downloaded anew.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub old: Option<String>,
    /// How big the download is, roughly, in MB.
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub size: Option<f64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LspList {
    pub servers: Vec<LspServerInfo>,
    /// A download can be installed (always: it needs no npm now; the name stays for the page).
    pub npm: bool,
}
/// The shortcuts the person changed: by command, the keys it has now ([] = none). Commands not named keep theirs.
pub type KeyBindings = IndexMap<String, Vec<String>>;
