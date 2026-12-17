// Terminals (server/term/, src/term/): a shell on the server, kept running while the page is elsewhere or being
// reloaded, with its output streamed over a WebSocket; and the terminals saved in the sidebar, which open from
// anywhere — an SSH session with a click, its password (when one is kept, encrypted on this computer) typed with
// Enter at the question.
use serde::{Deserialize, Serialize};

/// A shell found on this computer, one pick of the menu that opens a new terminal.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ShellInfo {
    pub id: String,
    pub label: String,
}
str_enum! {
    pub enum TermKind { Local = "local", Ssh = "ssh" }
}
/// A terminal saved in the sidebar (data/terminals.json): opened with a click from any page.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SavedTerm {
    pub id: String,
    pub name: String,
    pub kind: TermKind,
    /// A local one: the shell's id (GET /api/term/shells; empty: the first found, PowerShell on Windows).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shell: Option<String>,
    /// A local one: the folder it starts in (empty: home).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub folder: Option<String>,
    /// An SSH one: where it goes, who it goes as, and the port when it isn't 22.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub port: Option<i64>,
}
/// The chat that last ran a command in a terminal, and whether that command still runs.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TermChat {
    pub id: String,
    pub title: String,
    pub busy: bool,
}
/// One terminal session on the server. Its output is kept (a short while) so a page that attaches late, or
/// reloads, sees what happened in it; it ends with the server.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TermInfo {
    pub id: String,
    pub title: String,
    pub kind: TermKind,
    /// A saved one: the entry it was started from (its name follows the entry).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub saved_id: Option<String>,
    /// An ad-hoc one: the shell's id, so it can be started again after the server restarted.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shell: Option<String>,
    pub folder: String,
    pub alive: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub exit_code: Option<i64>,
    pub cols: i64,
    pub rows: i64,
    pub started_at: i64,
    /// The chat that last ran a command in it (server/own/terminals/): the tab wears a mark for it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chat: Option<TermChat>,
}
/// What the server says over a session's WebSocket besides the output itself (binary frames).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum TermEvent {
    Hello {
        alive: bool,
        #[serde(rename = "exitCode", skip_serializing_if = "Option::is_none", default)]
        exit_code: Option<i64>,
    },
    /// The shell ended (its exit code), on its own or because the terminal was closed elsewhere.
    Exit { code: i64 },
    /// The session is gone (closed elsewhere, or the server restarted); nothing will come of it again.
    Gone,
    /// Something to tell the person (a password that couldn't be typed); shown beside the tabs.
    Note { text: String },
}
