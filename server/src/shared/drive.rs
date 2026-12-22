// Drive (server/drive/, src/drive/): what the server and the page agree on.
use serde::{Deserialize, Serialize};

/// One entry of a folder. `size` is -1 for a folder; `has_kids` says whether a folder holds anything.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveEntry {
    pub name: String,
    pub dir: bool,
    pub size: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub mtime: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub ctime: f64,
    pub kind: String,
    pub has_kids: bool,
}
/// A folder on this computer shown as a drive, with the colour its icon wears, picked freely (#rrggbb).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DriveInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub color: String,
    /// On somebody else's computer, shared with this person (`path`: that computer's name).
    #[serde(skip_serializing_if = "std::ops::Not::not", default)]
    pub shared: bool,
}
/// A folder kept in the left bar for quick reach: its drive and the path inside it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DrivePin {
    pub id: String,
    pub drive: String,
    pub rel: String,
    pub name: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DriveState {
    pub drives: Vec<DriveInfo>,
    pub pinned: Vec<DrivePin>,
}
str_enum! {
    pub enum SortBy { Name = "name", Date = "date", Size = "size", Type = "type" }
}
/// One column the list is sorted by, and which way (1 or -1). Several keys sort one after another.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DriveSortKey {
    pub by: SortBy,
    pub dir: i64,
}
str_enum! {
    /// What the list is grouped into.
    pub enum DriveGroupBy { None = "none", Type = "type", Date = "date" }
}
/// A folder the page is looking at: a drive and the path inside it ("" for the drive's top).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DrivePlace {
    pub drive: String,
    pub rel: String,
}
str_enum! {
    pub enum DriveWhat {
        Upload = "upload", Update = "update", Delete = "delete", Rename = "rename", Move = "move", Mkdir = "mkdir",
        Share = "share", Unshare = "unshare", Override = "override", Desc = "desc", Open = "open",
    }
}
/// One thing that happened to a file or folder (server/drive/activity, data/drive-activity.json): when, on which
/// drive and at which path (the path the thing had then — a rename or a move is kept at the new one), by whom ("me",
/// or "guest:<email>"), what, and a detail in a few words (an address, an old name, the folder something moved from).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DriveActivityEvent {
    pub at: i64,
    pub drive: String,
    pub rel: String,
    pub who: String,
    pub what: DriveWhat,
    pub detail: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DocBlock {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub head: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ArchiveEntry {
    pub name: String,
    pub dir: bool,
    pub size: i64,
}
/// What the sidebar's preview card shows of a file (GET /api/drive/preview, server/drive/preview/). Pictures,
/// videos, PDFs and fonts aren't asked for: the page shows those from the file itself.
/// text: the first lines of a text file; table: the first rows of a CSV/TSV or of a spreadsheet's first sheet; doc: a
/// document's first paragraphs, headings marked; slide: a presentation's first slide and how many there are;
/// archive: a zip's first entries and how many it holds; audio: a song's tags (a cover as a data: URL); none.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum DrivePreview {
    Text {
        text: String,
        more: bool,
    },
    Table {
        rows: Vec<Vec<String>>,
        more: bool,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        sheet: Option<String>,
    },
    Doc {
        blocks: Vec<DocBlock>,
        more: bool,
    },
    Slide {
        title: String,
        blocks: Vec<String>,
        slides: i64,
    },
    Archive {
        entries: Vec<ArchiveEntry>,
        total: i64,
    },
    Audio {
        #[serde(skip_serializing_if = "Option::is_none", default)]
        title: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        artist: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        album: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        cover: Option<String>,
    },
    None,
}
