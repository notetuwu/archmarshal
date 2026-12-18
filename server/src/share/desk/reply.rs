// What the front asks the desk (Ask), what the desk's routes answer (Reply), and the replies and refusals every part
// builds. (open.rs turns a Reply into what the front is handed: a file it may read is opened here, on Archmarshal's
// side, and only read through the desk.)
use crate::base::*;
use crate::shared::drive_share::GuestMay;
use serde::{Deserialize, Serialize};

/// A visitor's request, as the front hands it over. `address`: path and query. `code`: what they typed (asked for).
/// `body`: the JSON they sent, for the changes (GUEST_EDIT_ROUTES) and a guest's new link for apps.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub method: String,
    pub address: String,
    pub cookie: String,
    pub client: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub body: Option<Value>,
    /// A link for apps' token (applinks.rs), from `Authorization: Bearer`; "" for a header that isn't one. When it's
    /// there, the cookies are never looked at: the two are never mixed.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub bearer: Option<String>,
    /// PUT /api/drive/file's If-Match: the version a program changed (etag.rs).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub if_match: Option<String>,
}

/// What a route of the desk answers with: this JSON; a file the guest may have; its preview; these bytes; a folder's
/// list (what kept() leaves of it); or nothing yet: the code they typed is wanted, or (`Body`) what a change they may ask
/// for is about.
#[derive(Clone, Debug)]
pub enum Reply {
    Json {
        status: u16,
        body: Value,
        cookies: Option<Vec<String>>,
        who: Option<String>,
    },
    File {
        full: String,
        download: bool,
        who: String,
    },
    Preview {
        full: String,
        who: String,
    },
    Bytes {
        bytes: Vec<u8>,
        kind: String,
        keep: u64,
        who: String,
    },
    List {
        folder: String,
        rel: String,
        q: String,
        folders: bool,
        upload: bool,
        may: GuestMay,
        who: String,
        etags: bool,
    },
    Code,
    /// A file opened on Archmarshal's side for the front to read (desk/sent.rs): its number, size and headers.
    Opened {
        id: u64,
        size: u64,
        headers: Vec<(String, String)>,
        ranges: bool,
        who: Option<String>,
    },
    Body {
        who: String,
    },
}

/// An error written for a guest to read, with its status.
pub fn no(status: u16, message: &str) -> Fail {
    Fail::new(message).status(status)
}
pub fn json(status: u16, body: Value, who: Option<&str>) -> Reply {
    Reply::Json { status, body, cookies: None, who: who.map(str::to_string) }
}
pub fn json_with(status: u16, body: Value, who: Option<&str>, cookies: Vec<String>) -> Reply {
    Reply::Json { status, body, cookies: Some(cookies), who: who.map(str::to_string) }
}
/// (Only what was written for a guest to read is said: anything else could name this computer's folders.) An error of
/// the kind "Damaged" is the list of shares that can't be read.
pub fn refusal(e: &Fail, who: Option<&str>) -> Reply {
    if e.is("Damaged") {
        return json(503, json!({ "error": "Nothing can be opened right now. Try again later." }), who);
    }
    let status = if e.is("PathError") { 400 } else { e.status.unwrap_or(500) };
    if status == 500 {
        eprintln!("[share] {}", e.message);
    }
    let message = if status == 500 { "Something went wrong." } else { e.message.as_str() };
    json(status, json!({ "error": message }), who)
}
