// Seeing the terminals (terminals_list): the kept ones, the open ones and the shells.
use super::helpers::ssh_of;
use super::open::or_home;
use super::pick::{shell_label, where_of};
use super::run::running;
use crate::base::*;
use crate::own::tools::*;
use crate::shared::term::TermKind;
use crate::term::{term_kept, term_sessions, term_shells};

pub fn list() -> OwnTool {
    OwnTool {
        name: "terminals_list",
        label: ["Look at the terminals", "Looking at the terminals", "Looked at the terminals"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "Archmarshal's terminals: the ones kept in the left bar (a shell in a folder, or SSH to another computer), the ones open in the terminal drawer at the bottom of the page (each with its id, its shell, where it started, and whether a command of a chat still runs in it), and the shells found on this computer.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_a, _ctx| async move { done(list_text()) }),
    }
}
fn list_text() -> String {
    let kept: Vec<String> = term_kept()
        .iter()
        .map(|k| {
            let what = if k.kind == TermKind::Ssh {
                format!("SSH to {}", ssh_of(k))
            } else {
                format!(
                    "{} in {}",
                    shell_label(k.shell.as_deref()).unwrap_or_else(|| "the first shell".into()),
                    or_home(k.folder.as_deref())
                )
            };
            format!("- \"{}\" (id {}): {what}", k.name, k.id)
        })
        .collect();
    let open: Vec<String> = term_sessions()
        .iter()
        .map(|s| {
            let what = if s.kind == TermKind::Ssh {
                format!("SSH {}", re!(r"^on ").replace(&where_of(s), "to "))
            } else {
                format!(
                    "{}, started in {}",
                    shell_label(s.shell.as_deref()).unwrap_or_else(|| "a shell".into()),
                    s.folder
                )
            };
            let state = if !s.alive {
                format!(", ended{}", s.exit_code.map_or(String::new(), |c| format!(" (exit code {c})")))
            } else if running(&s.id).is_some() {
                ", a command of a chat runs in it".into()
            } else {
                String::new()
            };
            format!("- \"{}\" (id {}): {what}{state}", s.title, s.id)
        })
        .collect();
    let shells: Vec<String> = term_shells().iter().map(|s| format!("{} ({})", s.label, s.id)).collect();
    let or = |l: Vec<String>| if l.is_empty() { "(none)".to_string() } else { l.join("\n") };
    format!(
        "Kept in the left bar:\n{}\n\nOpen in the terminal drawer:\n{}\n\nShells on this computer: {}.",
        or(kept),
        or(open),
        if shells.is_empty() { "none found".to_string() } else { shells.join(", ") }
    )
}
