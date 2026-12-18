// Where go_to (go_to.rs) may take the person: Settings' pages, the places, and a file inside a project's folder.
use super::helpers::text;
use crate::base::*;
use crate::own::paths::{WIN, resolve};
use crate::own::tools::Args;

/// Settings' places (src/Settings/, SettingsAt), with what each holds, for the model.
pub const SETTINGS: &[(&str, &str)] = &[
    ("local", "local models (Ollama, Strata, other local servers)"),
    ("ollama", "Ollama"),
    ("strata", "Strata"),
    ("cloud", "online models (Claude Code, API keys, other servers)"),
    ("usage", "usage and limits"),
    ("chat", "chat (default model, context, instructions, notifications)"),
    ("voice", "voice input and reading aloud"),
    ("talk", "conversation mode"),
    ("search", "web search"),
    ("apps", "apps"),
    ("skills", "skills"),
    ("accounts", "Google accounts (Mail, Drive)"),
    ("editor", "the code editor"),
    ("keys", "keyboard shortcuts"),
    ("lsp", "language servers"),
    ("start", "what shows when Archmarshal opens"),
    ("language", "the language the page is shown in"),
    ("theme", "the theme"),
    ("updates", "updates"),
];
pub const PLACES: &[&str] = &["chat", "project", "app", "mail", "search", "settings", "terminal", "new_chat"];

pub fn pages() -> String {
    SETTINGS.iter().map(|s| s.0).collect::<Vec<_>>().join(", ")
}
pub fn where_of(a: &Args) -> String {
    re!(r"[\s-]+").replace_all(&text(a.get("place"), 200).to_lowercase(), "_").into_owned()
}

/// path.relative(folder, full), or None when `full` lies outside `folder`.
pub fn inside(folder: &str, full: &str) -> Option<String> {
    let fold = |s: &str| if WIN { s.to_lowercase() } else { s.to_string() };
    let (f, x) = (resolve(folder), resolve(full));
    let sep = if WIN { '\\' } else { '/' };
    let base = f.trim_end_matches(sep);
    if fold(&x) == fold(base) {
        return Some(String::new());
    }
    let lead = format!("{base}{sep}");
    fold(&x).starts_with(&fold(&lead)).then(|| x[lead.len()..].to_string())
}
