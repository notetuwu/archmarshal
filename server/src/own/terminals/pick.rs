// Which terminal, kept terminal, shell or folder a model means.
use super::helpers::text;
use crate::base::*;
use crate::own::paths::{is_absolute, resolve};
use crate::projects::read_project;
use crate::refuse;
use crate::shared::term::{SavedTerm, TermInfo, TermKind};
use crate::store::read_chat;
use crate::term::{TermShell, term_kept, term_sessions, term_shells};

/// What a session's shell reads commands as: PowerShell, cmd, or a POSIX shell (Git Bash, a shell off Windows, and the
/// other computer at the end of SSH).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shell {
    Ps,
    Cmd,
    Posix,
}
pub fn shell_of(s: &TermInfo) -> Shell {
    if s.kind == TermKind::Ssh {
        return Shell::Posix;
    }
    kind_of(s.shell.as_deref().unwrap_or(""))
}
/// What a shell of that id reads commands as.
pub fn kind_of(id: &str) -> Shell {
    match id {
        "powershell" | "pwsh" => Shell::Ps,
        "cmd" => Shell::Cmd,
        _ => Shell::Posix,
    }
}
pub fn kept_of(s: &TermInfo) -> Option<SavedTerm> {
    let id = s.saved_id.as_deref().filter(|i| !i.is_empty())?;
    term_kept().into_iter().find(|k| k.id == id)
}
/// Where a session runs, as the person reads it.
pub fn where_of(s: &TermInfo) -> String {
    if s.kind == TermKind::Ssh {
        return match kept_of(s) {
            Some(k) => {
                format!("on the computer {} (as {}, over SSH)", k.host.unwrap_or_default(), k.user.unwrap_or_default())
            }
            None => "on another computer, over SSH".into(),
        };
    }
    format!("in {}", s.folder)
}
pub fn shell_label(id: Option<&str>) -> Option<String> {
    term_shells().into_iter().find(|s| Some(s.id.as_str()) == id).map(|s| s.label)
}

/// An open terminal: its id, or its title when only one has it.
pub fn session(said: Option<&Value>) -> Res<TermInfo> {
    let q = text(said, 120);
    let all: Vec<TermInfo> = term_sessions().into_iter().filter(|s| s.alive).collect();
    if q.is_empty() {
        refuse!("Say which terminal: its id (terminals_list).");
    }
    let low = q.to_lowercase();
    let titled: Vec<&TermInfo> = all.iter().filter(|s| s.title.to_lowercase() == low).collect();
    match all.iter().find(|s| s.id == q).or(if titled.len() == 1 { Some(titled[0]) } else { None }) {
        Some(s) => Ok(s.clone()),
        None if !titled.is_empty() => {
            refuse!("More than one terminal is called \"{q}\": give its id (terminals_list).")
        }
        None => refuse!("No open terminal is \"{q}\". terminals_list shows the open ones."),
    }
}
/// A kept terminal: its id or its name.
pub fn kept(said: Option<&Value>) -> Res<SavedTerm> {
    let q = text(said, 120);
    let all = term_kept();
    if q.is_empty() {
        refuse!("Say which kept terminal: its name (terminals_list).");
    }
    let hit = all.iter().find(|k| k.id == q).or_else(|| all.iter().find(|k| k.name.to_lowercase() == q.to_lowercase()));
    match hit {
        Some(k) => Ok(k.clone()),
        None => refuse!("No terminal is kept as \"{q}\". terminals_list shows the kept ones."),
    }
}
/// A shell found here: its id or its name; none said, the first (PowerShell on Windows).
pub fn shell_pick(said: Option<&Value>) -> Res<TermShell> {
    let q = text(said, 60).to_lowercase();
    let all = term_shells();
    if all.is_empty() {
        refuse!("No shell was found on this computer.");
    }
    if q.is_empty() {
        return Ok(all[0].clone());
    }
    let hit = all
        .iter()
        .find(|s| s.id.to_lowercase() == q || s.label.to_lowercase() == q)
        .or_else(|| all.iter().find(|s| s.label.to_lowercase().contains(&q)));
    match hit {
        Some(s) => Ok(s.clone()),
        None => {
            let l: Vec<String> = all.iter().map(|s| format!("{} ({})", s.label, s.id)).collect();
            refuse!("There is no shell \"{q}\" here. The shells: {}.", l.join(", "))
        }
    }
}
/// A folder on this computer that's there: the full path, made plain.
pub fn folder_pick(said: Option<&Value>) -> Res<String> {
    let raw = said.and_then(Value::as_str).map(js::trim).unwrap_or("");
    if raw.is_empty() {
        refuse!("Say the folder, as a full path.");
    }
    if !is_absolute(raw) || raw.contains('\0') {
        refuse!("Give the folder as a full path (like C:\\Users\\you\\code\\invoices), not \"{}\".", js::cut(raw, 120));
    }
    if cfg!(windows) && re!(r"^[\\/]{2}").is_match(raw) {
        refuse!("A network or device path can't be a terminal's folder here.");
    }
    let mut folder = resolve(raw);
    if cfg!(windows) && re!(r"^[a-z]:").is_match(&folder) {
        folder = format!("{}{}", folder[..1].to_uppercase(), &folder[1..]);
    }
    if !std::fs::metadata(&folder).is_ok_and(|m| m.is_dir()) {
        refuse!("{folder} isn't a folder on this computer.");
    }
    Ok(folder)
}

/// The folder of a new shell: the one given, or with none given the chat's own folder (its project's), else the home
/// folder. (A model asked for a plain curl used to be refused, and then asked the user for a folder.)
pub fn folder_or(said: Option<&Value>, chat_id: &str) -> Res<String> {
    if said.and_then(Value::as_str).is_some_and(|s| !js::trim(s).is_empty()) {
        return folder_pick(said);
    }
    let own = own_folder(chat_id);
    if !own.is_empty() {
        return Ok(own);
    }
    folder_pick(Some(&Value::String(files::home().to_string_lossy().into_owned())))
}
/// The chat's own folder (its project's); "" when it has none, or it's gone.
pub fn own_folder(chat_id: &str) -> String {
    let Some(c) = read_chat(chat_id) else { return String::new() };
    let own = [
        c.place.as_ref().map(|p| p.path.clone()),
        c.code.as_ref().map(|x| x.folder.clone()),
        c.project.as_deref().and_then(read_project).map(|p| p.folder),
    ]
    .into_iter()
    .flatten()
    .find(|f| !f.is_empty())
    .unwrap_or_default();
    if own.is_empty() { String::new() } else { folder_pick(Some(&Value::String(own))).unwrap_or_default() }
}
