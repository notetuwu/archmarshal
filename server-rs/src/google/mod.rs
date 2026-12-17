// Stub: the functions of server/google other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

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
pub async fn contacts(email: &str) -> Res<Vec<Contact>> {
    todo!()
}
/// `init`: the method and the JSON to send. A signed-out account fails with the kind "SignedOut".
pub async fn gmail_api(email: &str, path_and_query: &str, init: Option<(&str, Option<Value>)>) -> Res<Value> {
    todo!()
}
pub async fn mail_attachment(email: &str, id: &str, n: usize) -> Res<MailFile> {
    todo!()
}
pub async fn mail_inline(email: &str, id: &str, cid: &str) -> Res<MailFile> {
    todo!()
}
/// Answers { id, threadId }.
pub async fn send_mail(email: &str, o: &Outgoing) -> Res<Value> {
    todo!()
}
/// Answers { draftId, messageId, files }.
pub async fn save_draft(email: &str, o: &Outgoing) -> Res<Value> {
    todo!()
}
pub async fn delete_draft(email: &str, id: &str) -> Res {
    todo!()
}
pub async fn read_draft(email: &str, message_id: &str) -> Res<Value> {
    todo!()
}
/// GoogleStatus, as the page gets it.
pub fn google_status() -> Value {
    todo!()
}
/// The address to sign in at.
pub async fn start_gmail_sign_in(with_drive: bool, with_cloud: bool) -> Res<String> {
    todo!()
}
pub fn client_for_copy() -> Option<Client> {
    todo!()
}
pub fn gmail_accounts() -> Vec<MailAccount> {
    todo!()
}
pub fn drive_account() -> String {
    todo!()
}
pub fn cloud_account() -> String {
    todo!()
}
pub fn set_drive_account(email: &str) -> Res {
    todo!()
}
pub fn parse_client(id_text: &Value, secret_text: &Value) -> Res<Client> {
    todo!()
}
pub async fn list_threads(email: &str, o: ThreadsAsked) -> Res<Threads> {
    todo!()
}
pub async fn unread_count(email: &str) -> Res<i64> {
    todo!()
}
pub async fn list_labels(email: &str) -> Res<Vec<Label>> {
    todo!()
}
/// A conversation with its messages, as the page gets it.
pub async fn read_thread(email: &str, id: &str, by_message: bool) -> Res<Value> {
    todo!()
}
pub async fn move_thread(email: &str, id: &str, action: &str) -> Res {
    todo!()
}
pub async fn set_client(next: Option<Client>) -> Res {
    todo!()
}
pub async fn gmail_sign_out(email: &str) -> Res {
    todo!()
}
pub async fn gmail_token(email: &str, only: TokenFor) -> Res<Token> {
    todo!()
}
