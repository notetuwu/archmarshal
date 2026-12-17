// Stub: the functions of server/skills other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub id: String,
    pub name: String,
    pub description: String,
    pub license: String,
    pub enabled: bool,
    pub source: String,
    pub files: usize,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by_chat: Option<bool>,
    pub scripts: bool,
}
#[derive(Clone, Debug, Default)]
pub struct SkillText {
    pub text: String,
    pub files: Vec<String>,
}
#[derive(Clone, Debug, Default)]
pub struct SkillFile {
    pub name: String,
    pub description: String,
    pub license: String,
    pub body: String,
}
pub async fn install(source: &str, dir: &str) -> Res<Skill> {
    todo!()
}
pub fn write_chat_skill(id: &str, skill_md: &str, files: &[(String, String)], chat_id: &str) -> Res<Skill> {
    todo!()
}
pub fn installed_skills() -> Vec<Skill> {
    todo!()
}
pub fn skill_text(id: &str) -> Option<SkillText> {
    todo!()
}
pub fn skill_file(id: &str, file: &str) -> Option<String> {
    todo!()
}
pub fn skill_files(id: &str) -> Option<indexmap::IndexMap<String, String>> {
    todo!()
}
pub fn switch_skill(id: &str, on: bool) -> Res {
    todo!()
}
pub async fn handle_skills(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn read_skill_file(text: &str) -> Res<SkillFile> {
    todo!()
}
/// What's wrong with a SKILL.md (nothing: it's fine).
pub fn check_skill_file(text: &str) -> Vec<String> {
    todo!()
}
pub fn skill_folder(id: &str) -> Option<String> {
    todo!()
}
/// The public directory (directory.ts's browse), as the route answers it.
pub async fn browse_skills(words: &str) -> Res<Value> {
    todo!()
}
/// directory.ts's lookup.
pub async fn lookup_skill(source: &str, id: &str) -> Res<Value> {
    todo!()
}
/// `seen`: the text the person read; another one by now isn't kept.
pub async fn install_listed_skill(source: &str, id: &str, seen: Option<&str>) -> Res<Skill> {
    todo!()
}
