// The folder a code chat works in, as the page sees it (server/code/workspace/): places, folders, files, git and
// previews.
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum PlaceKind { Home = "home", Folder = "folder", Drive = "drive" }
}
/// GET /api/code/places: where a folder may be looked for (home, Documents, the drives…).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub path: String,
    pub name: String,
    pub kind: PlaceKind,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FolderEntry {
    pub name: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub modified: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FolderFile {
    pub name: String,
    pub path: String,
    pub size: i64,
    pub modified: i64,
}
/// GET /api/code/folders?path=: the folders in one, for the folder picker. `parent`: "" at the top.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FolderList {
    pub path: String,
    pub parent: String,
    pub folders: Vec<FolderEntry>,
    /// With ?files=1: the files in it too.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub files: Option<Vec<FolderFile>>,
    /// It has a .git: a hint that it's a project.
    pub git: bool,
}

str_enum! {
    /// A file's state in git: modified, added (new, untracked), deleted.
    pub enum GitMark { M = "M", A = "A", D = "D" }
}
/// One entry of a folder's listing. `path` is relative to the root, forward slashes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TreeEntry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub size: Option<i64>,
    /// Left out of the project by .gitignore, or one of the heavy folders (node_modules, .git, dist).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ignored: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub git: Option<GitMark>,
    /// A folder: whether it holds anything (drawn full or empty, as Drive draws its folders).
    #[serde(rename = "hasKids", skip_serializing_if = "Option::is_none", default)]
    pub has_kids: Option<bool>,
}
/// GET /api/code/tree?root=&dir=: one folder's entries (folders first, then files, by name).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TreeList {
    pub dir: String,
    pub entries: Vec<TreeEntry>,
}

/// GET /api/code/file?root=&path=. `text` is absent for a file that isn't text (`binary`) or is too big (`tooBig`).
/// `head`: the file as git last committed it, when it differs.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileText {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    pub size: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub mtime: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub binary: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub too_big: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub head: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitChange {
    pub path: String,
    pub git: GitMark,
}
/// GET /api/code/git?root=: the repository's state.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitState {
    pub repo: bool,
    pub branch: String,
    pub changes: Vec<GitChange>,
}

str_enum! {
    pub enum WatchKind { Add = "add", Change = "change", Remove = "remove" }
}
/// GET /api/code/watch?root= (server-sent events): what changed in the folder, as it happens, heavy folders left out.
/// "git": the repository's state changed (ask /api/code/git again).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum WatchEvent {
    Change { path: String, kind: WatchKind, dir: bool },
    Git,
    Ready,
}

/// One commit, for the timeline. `files`: how many it changed (when asked for the whole folder).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitCommit {
    pub id: String,
    pub short: String,
    pub subject: String,
    pub author: String,
    pub at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub files: Option<i64>,
}
/// GET /api/code/log?root=&path=&skip=&limit=: the commits that touched a file (or the repository's), newest first.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitLog {
    pub repo: bool,
    pub commits: Vec<GitCommit>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub more: Option<bool>,
}
/// GET /api/code/show?root=&path=&rev=: the file as it was at a commit, and just before it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitShow {
    pub path: String,
    pub rev: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub before: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub binary: Option<bool>,
}
/// GET /api/code/commit?root=&rev=: what a commit changed: its message in full and the files with their state.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GitCommitInfo {
    #[serde(flatten)]
    pub commit: GitCommit,
    pub body: String,
    pub changes: Vec<GitChange>,
}
