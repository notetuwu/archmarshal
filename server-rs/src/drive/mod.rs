// Stub: the functions of server/drive other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub const TRASH: &str = ".trash";
#[derive(Clone, Debug, Default)]
pub struct NewEvent {
    pub drive: String,
    pub rel: String,
    pub who: Option<String>,
    pub what: String,
    pub detail: Option<String>,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    pub size: u64,
    pub mtime: f64,
    pub ctime: f64,
    pub kind: String,
    pub has_kids: bool,
}
#[derive(Clone, Debug, Default)]
pub struct ListOpts {
    pub q: String,
    /// "name", "date" or "size" ("": name)
    pub sort: String,
    pub desc: Option<bool>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Whose {
    Owner,
    Guests,
}
/// A small picture to make of a big one.
#[derive(Clone, Debug, Default)]
pub struct Wish {
    pub bytes: Vec<u8>,
    pub heic: bool,
    pub side: u32,
    pub square: bool,
    pub webp: bool,
}
#[derive(Clone, Debug, Default)]
pub struct Note {
    pub text: String,
    pub updated: i64,
}
pub fn record_activity(ev: NewEvent) {
    todo!()
}
pub fn record_all(evs: Vec<NewEvent>) {
    todo!()
}
pub async fn entry_of(dir: &str, name: &str) -> Option<Entry> {
    todo!()
}
pub async fn list(root: &str, rel: &str, o: ListOpts) -> Res<Vec<Entry>> {
    todo!()
}
pub async fn trash(root: &str, items: &[String]) -> Res<Vec<String>> {
    todo!()
}
pub async fn trash_one(root: &str, name: &str) -> Res<String> {
    todo!()
}
pub fn folder_colours(drive: &str) -> indexmap::IndexMap<String, String> {
    todo!()
}
pub fn get_note(drive: &str, rel: &str) -> Note {
    todo!()
}
/// Draws a small picture (a JPEG, or WebP when wished) in the locked pictures program.
pub async fn draw(whose: Whose, wish: Wish) -> Res<Vec<u8>> {
    todo!()
}
pub async fn preview(file: &str) -> Res<DrivePreview> {
    todo!()
}
pub fn is_system_disk(p: &str) -> bool {
    todo!()
}
pub fn is_private(name: &str, full: &str) -> bool {
    todo!()
}
pub fn is_private_root(root: &str) -> bool {
    todo!()
}
pub async fn handle_drive(req: &Rc<Req>, local: bool) -> Handled {
    todo!()
}
/// safe.ts: their refusals have the kind "PathError".
pub fn segments(rel: &Value) -> Res<Vec<String>> {
    todo!()
}
pub fn resolve(root: &str, rel: &str) -> Res<String> {
    todo!()
}
pub fn canonical_rel(root: &str, rel: &str) -> Res<String> {
    todo!()
}
pub fn resolve_dir(root: &str, rel: &str) -> Res<String> {
    todo!()
}
pub fn unique_name(dir: &str, name: &str) -> String {
    todo!()
}
/// A file as the answer, with its ranges when `ranges`.
pub async fn send_file(req: &Rc<Req>, file: &str, headers: &[(&str, &str)], ranges: bool) -> Reply {
    todo!()
}
/// The drives, pins and colours (drive/store.ts's settings()).
pub fn settings() -> Rc<DriveState> {
    todo!()
}
/// The small picture's file in the cache; None when there can't be one.
pub async fn thumbnail(root: &str, cache: &str, rel: &str, full: bool, whose: Whose) -> Res<Option<String>> {
    todo!()
}
/// The pictures program itself (`archmarshal --locked pictures`): started locked, speaks over its pipes.
pub fn pictures_main() {
    todo!()
}
