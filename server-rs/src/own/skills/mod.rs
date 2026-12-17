// Archmarshal's own tools: its skills (crate::skills; Settings → Skills). Seeing the ones here, reading one,
// switching one on or off, browsing the public directory and adding a skill from it, as Settings → Skills does by hand.
//
// A skill is text the model will follow. So one is only added after the person has seen that very text: the question
// shows its SKILL.md, and what is got from GitHub is checked against what was shown (a skill changed meanwhile isn't
// kept). A chat may draft one with skill_write, the only tool that takes a skill's text: the question shows all of it
// (for one here, what changes), it's checked against the skill-creator format, and kept, marked as written by a chat,
// only on the person's yes. Adding and writing aren't offered to the conversation mode's conductor, where the question
// is heard, not seen.
mod directory;
mod draft;
mod helpers;
mod here;
mod write;

use super::Kind;
pub use draft::line_diff;
#[cfg(test)]
pub use helpers::set_shelf;
pub use helpers::{Looked, Shelf, shelf};

pub fn tools() -> Vec<super::tools::OwnTool> {
    vec![here::list(), here::show(), here::switch_one(), directory::browse(), directory::add(), write::write()]
}

pub fn skills_guide(kind: Kind) -> String {
    format!(
        "Its skills: see them (skills_list), read one (skill_show), switch one on or off (skill_switch), browse the public directory (skills_browse){}. Never write a skill's text into a message to be copied, nor change one from the directory.",
        if kind == Kind::Talk {
            "; adding or writing one is done in a chat or Settings → Skills, where its text can be read first"
        } else {
            " and add one from it (skill_add: the user reads its text in the question), or draft one (skill_write: the user reads all of it, or what changes, in the question, and it's kept only on their yes). Write or change a skill only through skill_write, never by writing its files, and tell the user what it's for"
        }
    )
}
