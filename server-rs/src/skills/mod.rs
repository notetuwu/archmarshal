// Skills: folders of instructions for one kind of task (a SKILL.md with a name and a description on top, and
// whatever files it refers to), in the open "Agent Skills" form. They are got from GitHub repositories that hold them
// (github.com/anthropics/skills to begin with; the person can add others), kept in data/skills, and switched on or off
// in Settings → Skills. The chat is told the names and descriptions of the ones that are on, and reads a skill's text
// when a request matches it (apps/skills).
//
// What a skill is NOT here: a program. Many skills come with scripts for a model that can run code; the chat can't
// run anything, so those are instructions only, and the list says so.
//
//   GET  /api/skills                       the ones here, and the places to get more from
//   GET  /api/skills/catalog?source=…      what one place offers (?fresh=1 asks GitHub again)
//   GET  /api/skills/browse?q=…            the public directory (skills.sh): skills for some words, or the most installed
//   GET  /api/skills/describe?source=&id=  what one of those says it is for
//   POST /api/skills/install {source, path} | {source, skillId}
//   POST /api/skills/remove {id}           POST /api/skills/enable {id, on}
//   POST /api/skills/sources {add} | {remove}
//
// The parts: state.rs, skill_file.rs, installed.rs (the ones here), github.rs, find.rs, directory.rs and install.rs
// (getting more), and routes.rs.
use crate::base::*;
use serde::Serialize;

mod directory;
mod find;
mod github;
mod install;
mod installed;
mod routes;
mod skill_file;
mod state;
#[cfg(test)]
mod tests;

pub use find::{Found, find_skills};
pub use github::Listed;
pub use installed::{installed_skills, skill_file, skill_files, skill_folder, skill_text, switch_skill};
pub use routes::handle_skills;
pub use skill_file::{check_skill_file, read_skill_file};

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    /// Its folder in data/skills, and the name the model calls it by.
    pub id: String,
    pub name: String,
    pub description: String,
    pub license: String,
    pub enabled: bool,
    /// Where it was got from ("anthropics/skills"), "" for a folder put there by hand or written by a chat.
    pub source: String,
    pub files: usize,
    pub bytes: u64,
    /// Written (or last changed) by a chat with skill_write, after the person read it: not from a directory.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by_chat: Option<bool>,
    /// It comes with scripts: the chat can read them but can't run them.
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
/// Downloads one skill's folder (`dir` in the repository) into data/skills.
pub async fn install(source: &str, dir: &str) -> Res<Skill> {
    install::install(source, dir).await
}
/// Keeps a skill a chat wrote, once the person said yes to this very text.
pub fn write_chat_skill(id: &str, skill_md: &str, files: &[(String, String)], chat_id: &str) -> Res<Skill> {
    install::write_chat_skill(id, skill_md, files, chat_id)
}
/// The public directory (directory.ts's browse), as the route answers it: the list of skills.
pub async fn browse_skills(words: &str) -> Res<Value> {
    directory::browse(words).await
}
/// directory.ts's lookup: {description, text, dir}.
pub async fn lookup_skill(source: &str, id: &str) -> Res<Value> {
    Ok(serde_json::to_value(directory::lookup(source, id).await)?)
}
/// `seen`: the text the person read; another one by now isn't kept.
pub async fn install_listed_skill(source: &str, id: &str, seen: Option<&str>) -> Res<Skill> {
    install::install_listed(source, id, seen).await
}
