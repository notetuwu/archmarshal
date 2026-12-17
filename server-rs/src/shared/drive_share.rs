// Sharing Drive folders with other people over the internet (server/share/): what the server, the person's own page
// and the guest's page agree on.
//
// A share is one folder of one drive (or one file), open to one email address. "view" reads the folder; "upload"
// reads and adds files (never in another's place). Apart from that, `may` grants a folder share's guest more, each on
// its own and none by default: "delete" (into the drive's trash), "rename", "move" (inside the share) and "mkdir" (new
// folders). Nothing ever takes the place of a file that's there. A share's rel names a folder or a file inside the
// drive; a file share gives its view of that one file (never an upload, never more).
//
// An override is one path of one drive, one email address, and what it does to that path and everything under it:
// "view" or "upload", with its own `may`, replace what the shares would give there; "none" removes access. The nearest
// one above a path holds for it, but "none" closes everything below: nothing under it can be opened again. It never
// grants access on its own — a path is served only where a share covers it too.
use crate::base::Soon;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::rc::Rc;

str_enum! {
    /// What a guest may do with the shared folder.
    pub enum ShareRole { View = "view", Upload = "upload" }
}
str_enum! {
    /// What a share or an override may grant besides its role.
    pub enum GuestPower { Delete = "delete", Rename = "rename", Move = "move", Mkdir = "mkdir" }
}
pub const GUEST_POWERS: &[GuestPower] = GuestPower::ALL;
/// The powers of a list as kept: only known ones, each once, in GUEST_POWERS' order.
pub fn clean_powers(x: &Value) -> Vec<GuestPower> {
    match x.as_array() {
        Some(a) => GUEST_POWERS.iter().copied().filter(|p| a.iter().any(|v| v.as_str() == Some(p.as_str()))).collect(),
        None => Vec::new(),
    }
}
/// One share: a folder or a file (a drive id and the path inside it), the email it's shared with, and what they may do.
// (`fid`: which folder on the disk was shared, so another one that takes its name later isn't; `file`: it was a file
// that was shared, so a folder that takes its name later isn't; server/share/store/. `may`: missing on shares made
// before 2026-12-16, which grants nothing more.)
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareRecord {
    pub id: String,
    pub drive: String,
    pub rel: String,
    pub email: String,
    pub role: ShareRole,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub may: Option<Vec<GuestPower>>,
    pub created: i64,
    pub last_seen: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub fid: Option<String>,
    /// Always true when set.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub file: Option<bool>,
}
str_enum! {
    /// What an override does at its path: "view" or "upload" replace the shares' union there, "none" removes access.
    pub enum OverrideRole { View = "view", Upload = "upload", None = "none" }
}
/// One override: a path (a drive id and the path inside it), the email it's for, and what it does there.
// (`fid`: which folder or file on the disk it was set on, so it stays with it when it's renamed or moved outside
// Archmarshal; `born`, `sole` and `was`: a file's creation time, whether no other in its folder has the same, and the
// numbers it had before a program saved it anew; server/share/store/.)
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OverrideRecord {
    pub id: String,
    pub drive: String,
    pub rel: String,
    pub email: String,
    pub role: OverrideRole,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub may: Option<Vec<GuestPower>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub fid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub born: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub sole: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub was: Option<Vec<String>>,
}
/// The share server's routes a guest's changes come by, each with a small JSON body (server/share/edits).
pub const GUEST_EDIT_ROUTES: &[&str] =
    &["/api/drive/delete", "/api/drive/rename", "/api/drive/move", "/api/drive/mkdir"];
/// What a guest may do in one folder, as its listing says (the guest page shows its buttons by it).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct GuestMay {
    pub upload: bool,
    pub delete: bool,
    pub rename: bool,
    #[serde(rename = "move")]
    pub moving: bool,
    pub mkdir: bool,
}
/// An email the share server wants sent (an invite link, a sign-in code). The mail setup (Gmail) delivers it; the
/// share server itself never sends anything.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ShareMail {
    pub to: String,
    pub subject: String,
    pub text: String,
}
/// The hook the mail piece wires in: delivers one email, or nothing (the invite/code is still issued).
pub type SendMail = Rc<dyn Fn(ShareMail) -> Soon<()>>;
