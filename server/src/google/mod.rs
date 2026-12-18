// Google, for Gmail: the person's own sign-in ID (a free OAuth client from the Google Cloud Console, as in the trip
// planner, whose way of doing this it follows) and the Gmail accounts connected with it: for the portal's own Mail
// (reading, organising, sending what the person writes), and read-only for the apps opened inside, which use these
// accounts instead of connecting their own (app_share).
//
// Sign-in is Google's flow for desktop apps: the browser opens Google's page, and Google sends it back to a one-off
// server on this computer (127.0.0.1, a free port) with a code, which is swapped for a token. PKCE and a random
// `state` make sure only the sign-in started here is accepted.
//
// Safety: the tokens are kept in data/google.json and never go to the page. An embedded app's server gets a
// short-lived access token for one account when it asks (never the stored sign-in), and that token can only read.
// The permission asked for is Gmail's "modify": read, label, move to the bin, send. Nothing can be deleted for good.
// An email is only ever sent by send_mail, which only the Mail page's Send button reaches (and its Unsubscribe button,
// for a sender that asks to be written to for that: subscriptions). The chat's mail_send has the page press Send
// for the email its window shows, and only after the person said yes to it (apps/mail).
// (An account connected before Mail could send has the read-only permission, until it's connected again.)
//
// A failure for want of a sign-in has the kind "SignedOut". With MAIL_FAKE=1 a made-up mailbox stands in for Gmail
// (fake/), for tests.
//
// The parts: store.rs (the sign-in ID and accounts), signin.rs with connect.rs, token.rs, gmail.rs (the API), parse.rs,
// messages.rs, full.rs, threads.rs, organise.rs, contacts.rs, and for writing mime.rs, compose.rs and send.rs.
use serde::{Deserialize, Serialize};

mod compose;
mod connect;
mod contacts;
pub mod fake;
mod full;
pub(crate) mod gmail;
mod messages;
mod mime;
mod organise;
pub(crate) mod parse;
mod send;
mod signin;
mod store;
#[cfg(test)]
mod tests;
mod threads;
mod token;

pub use contacts::contacts;
pub use full::{Full, full_mail};
pub use gmail::gmail_api;
pub use messages::{Mail, list_mail, mail_attachment, mail_inline, read_mail, search_mail};
pub use organise::move_thread;
pub use send::{delete_draft, read_draft, save_draft, send_mail};
pub use signin::{google_status, start_gmail_sign_in};
#[cfg(test)]
pub use store::FAKE_HERE;
pub use store::{client_for_copy, cloud_account, drive_account, gmail_accounts, parse_client, set_drive_account};
pub use threads::{BOXES, ThreadFull, list_labels, list_threads, read_thread, thread_of, unread_count};
pub use token::{gmail_sign_out, gmail_token, set_client};

#[derive(Clone, Debug, Default)]
pub struct Client {
    pub id: String,
    pub secret: String,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailAccount {
    pub email: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expired: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_only: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drive: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cloud: Option<bool>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Contact {
    pub name: String,
    pub address: String,
}
pub struct MailFile {
    pub name: String,
    pub kind: String,
    pub data: Vec<u8>,
}
#[derive(Clone, Debug, Default, Deserialize)]
pub struct OutFile {
    pub name: String,
    #[serde(rename = "type", default)]
    pub kind: Option<String>,
    /// In base64.
    pub data: String,
}
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Carry {
    pub id: String,
    pub files: Vec<usize>,
}
/// An email to send or keep as a draft.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Outgoing {
    pub to: String,
    pub cc: Option<String>,
    pub bcc: Option<String>,
    pub subject: String,
    pub text: String,
    pub html: Option<String>,
    pub files: Option<Vec<OutFile>>,
    pub carry: Option<Carry>,
    pub reply: Option<String>,
    pub forward: Option<String>,
    pub quote: Option<bool>,
    pub thread: Option<String>,
    pub in_reply_to: Option<String>,
    pub references: Option<String>,
    pub draft_id: Option<String>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Thread {
    pub id: String,
    pub account: String,
    pub subject: String,
    pub from: String,
    pub date: String,
    pub snippet: String,
    pub count: i64,
    pub unread: bool,
    pub starred: bool,
    pub attachment: bool,
    pub draft: bool,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Threads {
    pub threads: Vec<Thread>,
    pub next: String,
}
#[derive(Clone, Debug, Default)]
pub struct ThreadsAsked {
    pub query: Option<String>,
    pub box_: Option<String>,
    pub max: Option<i64>,
    pub page: Option<String>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Label {
    pub id: String,
    pub name: String,
}
#[derive(Clone, Debug)]
pub struct Token {
    pub token: String,
    pub until: i64,
}
/// What an account's token is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenFor {
    Any,
    Read,
    Drive,
    Cloud,
}
