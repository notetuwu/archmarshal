// Projects (the Projects section of the left bar): a folder with several chats that can work at the same time, each
// with its own model, and that can message each other and start one another. Kept in data/projects/.
use crate::shared::automations::Automation;
use crate::shared::code::CodeAllow;
use crate::shared::office::ProjectOffice;
use crate::shared::tests::ProjectTests;
use serde::{Deserialize, Serialize};

mod layout;
mod summary;
pub use crate::shared::runs::{FromChat, Queued};
pub use layout::*;
pub use summary::*;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ProjectDefaults {
    pub model: String,
    pub allow: CodeAllow,
}
/// One of a project's other folders. `name`: what it's shown by (its last part when unset).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ProjectFolder {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub name: Option<String>,
}
/// A project: its folder, its chats (newest first), and what a new chat in it starts with.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub chats: Vec<String>,
    pub defaults: ProjectDefaults,
    /// Standing instructions every chat of the project is given (like a CLAUDE.md the person writes here).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub instructions: Option<String>,
    /// More folders that belong to the project, besides `folder`: every chat of the project can read and change
    /// files in them too. A chat that works in a copy of its own has only the main folder copied: these are shared.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub folders: Option<Vec<ProjectFolder>>,
    /// Files the model must not read or change: patterns, each relative to any of the project's folders. Unset:
    /// DEFAULT_HIDE; an empty list: nothing is kept from it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub hide: Option<Vec<String>>,
    /// The project's tests. Set only from the project's page, never by a model's tool or an app.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tests: Option<ProjectTests>,
    /// What runs by itself in it. Set only from the project's page, or from a chat's proposal the person said yes to.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub automations: Option<Vec<Automation>>,
    /// The project's office: its rooms, their looks, who sits where. Unset: one open office.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub office: Option<ProjectOffice>,
    /// What it wears in the lists: an icon's name or a picture ("pic:<file>"), and a colour (#rrggbb).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub color: Option<String>,
    /// It stands first in the lists.
    #[serde(skip_serializing_if = "std::ops::Not::not", default)]
    pub pinned: bool,
}

/// What's kept from the model in a project that doesn't say otherwise: keys and credentials, .env files, databases
/// and their backups.
pub const DEFAULT_HIDE: &[&str] = &[
    "**/.env",
    "**/.env.*",
    "**/*.pem",
    "**/*.key",
    "**/*_key",
    "**/*_key.pub",
    "**/id_rsa*",
    "**/id_ed25519*",
    "**/*.db",
    "**/*.sqlite",
    "**/*.sqlite3",
    "**/data/backups/**",
];

str_enum! {
    pub enum ChatPlaceKind { Folder = "folder", Worktree = "worktree" }
}
str_enum! {
    pub enum PlaceEnded { Merged = "merged", Discarded = "discarded" }
}
/// Where a project's chat works: in the project's folder itself, or in a copy of its own (a git worktree on a branch
/// of its own, under data/worktrees/).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ChatPlace {
    pub kind: ChatPlaceKind,
    /// The folder it works in (the project's, or its worktree's).
    pub path: String,
    /// A worktree's branch, and the commit it started from.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub base: Option<String>,
    /// A worktree whose work went back into the project's folder ("merged"), or was thrown away.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ended: Option<PlaceEnded>,
}
