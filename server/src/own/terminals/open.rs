// Opening a terminal (terminal_open) and keeping a shell in the left bar
// (terminal_keep).
use super::helpers::{ssh_of, str, text};
use super::pick::{folder_or, folder_pick, kept, session, shell_label, shell_pick, where_of};
use super::run::running;
use crate::base::*;
use crate::own::tools::*;
use crate::own::{ChatAllow, OwnContext};
use crate::refuse;
use crate::shared::term::TermKind;
use crate::term::{term_keep, term_kept, term_open, term_sessions, term_shells};

pub fn open() -> OwnTool {
    OwnTool {
        name: "terminal_open",
        label: ["Open a terminal", "Opening a terminal", "Opened a terminal"],
        about: Some(|a| {
            let k = text(a.get("kept"), 200);
            if k.is_empty() { text(a.get("folder"), 300) } else { k }
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Opens a terminal in the drawer at the bottom of the page: a kept one (by its name; an SSH one connects to its computer, and the user types its password there themselves), or a new shell in a folder. The user is asked first. It doesn't open the drawer for them: say it's there (Ctrl+` opens it).".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "kept": str("The name of a terminal kept in the left bar (terminals_list). Left out: a new shell."),
                "folder": str("For a new shell: the folder it starts in, as a full path. Left out: this chat's folder, or the home folder; don't ask the user for one."),
                "shell": str("For a new shell: which one (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found, PowerShell on Windows."),
            },
        }),
        run: run(open_run),
    }
}

pub fn or_home(f: Option<&str>) -> String {
    f.filter(|f| !f.is_empty()).unwrap_or("the home folder").to_string()
}

async fn open_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    if !text(a.get("kept"), 200).is_empty() {
        let k = kept(a.get("kept"))?;
        let ssh = k.kind == TermKind::Ssh;
        let ask = if ssh {
            format!(
                "Open the kept terminal \"{}\": SSH to the computer {} as {}{}?",
                k.name,
                k.host.as_deref().unwrap_or(""),
                k.user.as_deref().unwrap_or(""),
                k.port.filter(|p| *p != 0).map_or(String::new(), |p| format!(" on port {p}"))
            )
        } else {
            format!(
                "Open the kept terminal \"{}\" ({} in {})?",
                k.name,
                shell_label(k.shell.as_deref()).unwrap_or_else(|| "the first shell".into()),
                or_home(k.folder.as_deref())
            )
        };
        let mut p = Proposal::new(ask, async move {
            if term_kept().into_iter().find(|x| x.id == k.id).is_none_or(|now| now != k) {
                refuse!(
                    "That kept terminal changed or is gone since the user was asked: nothing was opened. Ask again."
                );
            }
            let s = term_open(Some(&k.id), None, None)?;
            let host = k.host.clone().unwrap_or_default();
            Ok(OwnResult::text(format!(
                "Opened \"{}\" (id {}) in the terminal drawer at the bottom of the page{}. Tell the user it's there (Ctrl+` opens the drawer); don't open it for them.",
                s.title,
                s.id,
                if ssh {
                    format!(
                        ", connecting to {host}: if it asks for a password, the user types it there (or presses Enter if one is kept), never you"
                    )
                } else {
                    String::new()
                }
            )))
        });
        if !ssh {
            p.free = Some(ChatAllow::Edits);
        }
        return Ok(p.into());
    }
    let folder = folder_or(a.get("folder"), &ctx.chat_id)?;
    let sh = shell_pick(a.get("shell"))?;
    let ask = format!("Open a new {} terminal in {folder}?", sh.label);
    let mut p = Proposal::new(ask, async move {
        let f = folder_pick(Some(&Value::String(folder)))?;
        let s = term_open(None, Some(&sh.id), Some(&f))?;
        Ok(OwnResult::text(format!(
            "Opened a {} terminal (id {}) in {}, in the terminal drawer at the bottom of the page. Tell the user it's there (Ctrl+` opens the drawer); don't open it for them.",
            sh.label, s.id, s.folder
        )))
    });
    p.free = Some(ChatAllow::Edits);
    Ok(p.into())
}

pub fn keep() -> OwnTool {
    OwnTool {
        name: "terminal_keep",
        label: ["Keep a terminal in the left bar", "Keeping a terminal in the left bar", "Kept a terminal in the left bar"],
        about: Some(|a| {
            let n = text(a.get("name"), 200);
            if n.is_empty() { text(a.get("folder"), 300) } else { n }
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Keeps a shell in a folder in the left bar under Terminals, to open with a click from any page: a new entry (folder, shell, name), or an open terminal of this computer as it is (terminal). The user is asked first. SSH terminals aren't kept this way: the user adds those themselves (the + of Terminals in the left bar).".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "name": str("Its name in the left bar. Left out: the shell's name."),
                "folder": str("The folder it starts in, as a full path."),
                "shell": str("Which shell (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found."),
                "terminal": str("Or: an open terminal's id (terminals_list), kept with its shell and folder."),
            },
        }),
        run: run(keep_run),
    }
}

async fn keep_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let (shell, folder) = if !text(a.get("terminal"), 200).is_empty() {
        let s = session(a.get("terminal"))?;
        if s.kind == TermKind::Ssh {
            refuse!(
                "An SSH terminal isn't kept by a chat: the user adds one themselves (the + of Terminals in the left bar)."
            );
        }
        let sh = shell_pick(s.shell.as_ref().map(|x| Value::String(x.clone())).as_ref())?;
        (sh, folder_pick(Some(&Value::String(s.folder.clone())))?)
    } else {
        let f = folder_pick(a.get("folder"))?;
        (shell_pick(a.get("shell"))?, f)
    };
    let name = text(a.get("name"), 60);
    let name = if name.is_empty() { shell.label.clone() } else { name };
    if let Some(same) = term_kept().into_iter().find(|k| k.name == name) {
        let same_place = same.kind == TermKind::Local
            && same.shell.as_deref() == Some(shell.id.as_str())
            && same.folder.as_deref().is_some_and(|f| {
                !f.is_empty() && crate::own::paths::resolve(f).to_lowercase() == folder.to_lowercase()
            });
        if same_place {
            return done(format!("It's kept already, as \"{name}\" in the left bar."));
        }
        refuse!("A terminal is already kept as \"{name}\": give it another name.");
    }
    let ask = format!("Keep \"{name}\" in the left bar under Terminals: {} in {folder}?", shell.label);
    Ok(Proposal::new(ask, async move {
        let k = match term_keep(Some(&name), Some(&shell.id), Some(&folder)) {
            Ok(k) => k,
            Err(e) => refuse!("{} Nothing was kept.", e.message),
        };
        Ok(OwnResult::text(format!(
            "\"{}\" is kept in the left bar under Terminals ({} in {folder}); a click opens it from any page. Tell the user in a sentence.",
            k.name, shell.label
        )))
    })
    .into())
}
