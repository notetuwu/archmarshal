// Google's side kept here: the scopes asked for, the sign-in ID and the connected accounts in data/google.json, and
// the made-up mailbox tests use instead of Gmail.
use super::{Client, MailAccount};
use crate::base::*;
use std::cell::{Cell, RefCell};

pub const READ_SCOPE: &str = "https://www.googleapis.com/auth/gmail.readonly";
pub const GMAIL_SCOPE: &str = "https://www.googleapis.com/auth/gmail.modify";
/// Every file in Drive: what the trip planner's own sign-in asks for too (it syncs trips into folders other people
/// share). Asked for only when ticked at connecting; here it's only ever handed on to the apps granted Drive.
pub const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive";
/// Reading (not changing) the account's Google Cloud projects and their billing: what the trip planner's own sign-in
/// asks for to show a Gemini key's exact limits. Asked for only when ticked; only ever handed on to the apps granted it.
pub const CLOUD_SCOPES: [&str; 2] = [
    "https://www.googleapis.com/auth/cloud-platform.read-only",
    "https://www.googleapis.com/auth/cloud-billing.readonly",
];
pub const UA: &str = "portal (local)";

/// A connected account as kept (with its refresh token, which never leaves the server).
#[derive(Clone, Debug, Default)]
pub struct Account {
    pub email: String,
    pub refresh: String,
    pub expired: bool,
    /// Connected with the permission to organise and send.
    pub write: bool,
    /// Connected with Google Drive too.
    pub drive: bool,
    /// And with read-only Google Cloud access.
    pub cloud: bool,
}

thread_local! {
    /// For tests: the made-up mailbox without the environment variable.
    pub static FAKE_HERE: Cell<bool> = const { Cell::new(false) };
    /// The file as last read or written (only Archmarshal writes it): read once, not on every question.
    static KEPT: RefCell<Option<Map<String, Value>>> = const { RefCell::new(None) };
}
/// For tests only (MAIL_FAKE=1): a made-up mailbox in memory stands in for Gmail (fake/), with one account
/// connected; no sign-in is read, and nothing reaches Google.
pub fn fake() -> bool {
    static ON: std::sync::LazyLock<bool> =
        std::sync::LazyLock::new(|| std::env::var("MAIL_FAKE").as_deref() == Ok("1"));
    *ON || FAKE_HERE.get()
}
fn file() -> std::path::PathBuf {
    crate::store::data().join("google.json")
}
/// What data/google.json holds: { client?, gmail?, driveEmail? }, each caller a copy of its own.
pub fn read() -> Map<String, Value> {
    if fake() {
        let mut m = Map::new();
        m.insert("client".into(), json!({ "id": "fake", "secret": "fake" }));
        m.insert("gmail".into(), json!([{ "email": super::fake::FAKE_ACCOUNT, "refresh": "-", "write": true }]));
        return m;
    }
    KEPT.with_borrow_mut(|k| {
        k.get_or_insert_with(|| {
            std::fs::read_to_string(file())
                .ok()
                .and_then(|t| serde_json::from_str::<Value>(&t).ok())
                .and_then(|v| match v {
                    Value::Object(m) => Some(m),
                    _ => None,
                })
                .unwrap_or_default()
        })
        .clone()
    })
}
pub fn write(s: Map<String, Value>) -> Res {
    if fake() {
        return Ok(());
    }
    KEPT.set(None);
    files::write_private(&file(), &js::json2(&s))?;
    KEPT.set(Some(s));
    Ok(())
}
pub fn client() -> Option<Client> {
    let s = read();
    let c = s.get("client")?;
    let (id, secret) = (js::text(c.get("id")?), js::text(c.get("secret")?));
    (!id.is_empty() && !secret.is_empty()).then_some(Client { id, secret })
}
/// The sign-in ID with its secret, for the person to copy (Settings → Accounts): only ever sent when they press Copy.
pub fn client_for_copy() -> Option<Client> {
    client()
}
/// The accounts as kept, those that can be read: the raw entries, for writing back.
pub fn accounts_raw() -> Vec<Value> {
    let s = read();
    let list = s.get("gmail").and_then(Value::as_array).cloned().unwrap_or_default();
    list.into_iter()
        .filter(|a| {
            js::truthy(a.get("email").unwrap_or(&Value::Null)) && a.get("refresh").is_some_and(Value::is_string)
        })
        .collect()
}
pub fn account_of(a: &Value) -> Account {
    let flag = |k: &str| a.get(k).is_some_and(js::truthy);
    Account {
        email: js::text(a.get("email").unwrap_or(&Value::Null)),
        refresh: js::text(a.get("refresh").unwrap_or(&Value::Null)),
        expired: flag("expired"),
        write: flag("write"),
        drive: flag("drive"),
        cloud: flag("cloud"),
    }
}
pub fn accounts_full() -> Vec<Account> {
    accounts_raw().iter().map(account_of).collect()
}
/// The connected Gmail accounts (never their tokens).
pub fn gmail_accounts() -> Vec<MailAccount> {
    accounts_full()
        .into_iter()
        .map(|a| MailAccount {
            email: a.email,
            expired: a.expired.then_some(true),
            read_only: (!a.write).then_some(true),
            drive: a.drive.then_some(true),
            cloud: a.cloud.then_some(true),
        })
        .collect()
}
/// The account whose Google Drive is lent to the apps granted Drive: the one picked, else the first connected with it.
pub fn drive_account() -> String {
    let with: Vec<String> = accounts_full().into_iter().filter(|a| a.drive && !a.expired).map(|a| a.email).collect();
    let picked = read().get("driveEmail").map(js::text).unwrap_or_default();
    if !picked.is_empty() && with.contains(&picked) { picked } else { with.into_iter().next().unwrap_or_default() }
}
/// The account whose Google Cloud projects are read for the apps granted that: the first connected with it.
pub fn cloud_account() -> String {
    accounts_full().into_iter().find(|a| a.cloud && !a.expired).map(|a| a.email).unwrap_or_default()
}
pub fn set_drive_account(email: &str) -> Res {
    if accounts_full().iter().any(|a| a.email == email && a.drive) {
        let mut s = read();
        s.insert("driveEmail".into(), json!(email));
        write(s)?;
    }
    Ok(())
}

/// What was pasted: the ID and the secret, or the whole JSON file Google offers to download (in the first field).
pub fn parse_client(id_text: &Value, secret_text: &Value) -> Res<Client> {
    let or_empty = |v: &Value| if js::truthy(v) { js::trim(&js::text(v)).to_string() } else { String::new() };
    let (mut id, mut secret) = (or_empty(id_text), or_empty(secret_text));
    if id.starts_with('{') {
        let Ok(json) = serde_json::from_str::<Value>(&id) else {
            bail!("That file's text is incomplete. Paste all of it, or the client ID and secret on their own.")
        };
        if json.get("web").is_some_and(js::truthy) {
            bail!("That's a \"Web application\" client. Create one of the type \"Desktop app\".");
        }
        let field = |k: &str| or_empty(json.get("installed").and_then(|i| i.get(k)).unwrap_or(&Value::Null));
        (id, secret) = (field("client_id"), field("client_secret"));
    }
    if id.starts_with("AIza") || secret.starts_with("AIza") {
        bail!("That's an API key. Sign-in needs an OAuth client ID and secret (step 4 of the guide).");
    }
    if !re!(r"^[\w.-]{10,200}\.apps\.googleusercontent\.com$").is_match(&id) {
        bail!("The client ID ends in \".apps.googleusercontent.com\". Check what you pasted.");
    }
    if !re!(r"^[\w-]{10,200}$").is_match(&secret) {
        bail!("Paste the client secret too (it usually starts with GOCSPX-).");
    }
    Ok(Client { id, secret })
}
