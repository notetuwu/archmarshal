// Code mode's reading of a command: whether Auto runs it unasked (in a new shell, or an open terminal), and the
// command a model sent, checked.
use super::helpers::tmpdir;
use super::pick::{Shell, own_folder};
use crate::base::*;
use crate::code::policy::{self, PolicyCtx, Verdict, ends_others, judge_command};
use crate::code::scope::{hidden, scope_of};
use crate::refuse;
use crate::store::read_chat;

fn policy_shell(s: Shell) -> policy::Shell {
    if s == Shell::Ps { policy::Shell::Ps } else { policy::Shell::Bash }
}

/// Whether Auto runs the command in a new shell unasked. The folder is the model's choice (or the home folder), so it
/// gives no leave to change anything there: only the chat's own folder does, and the one for temporary files. cmd's
/// own way of writing commands isn't read with certainty, so those are asked.
pub fn auto_runs(command: &str, shell: Shell, folder: &str, chat_id: &str) -> bool {
    if shell == Shell::Cmd {
        return false;
    }
    // (A web page in the person's own browser: the one window that may open by itself. Nothing but a plain address.)
    if shell == Shell::Ps
        && (rx!(r#"^(start-process|start|saps)\s+(-filepath\s+)?("|'|)https?:\/\/[\w.~:/?=%+-]+\3$"#, "i")
            .find(command)
            .is_some()
            || re!(r"(?i)^(start-process|start|saps)\s+(-filepath\s+)?'https?://[\w.~:/?#@!*+,=%&-]+'$")
                .is_match(command))
    {
        return true;
    }
    let own = own_folder(chat_id);
    let chat = if own.is_empty() { None } else { read_chat(chat_id) };
    let scope = chat.map(|c| scope_of(&c, &own));
    let temp = tmpdir();
    let ctx = PolicyCtx {
        cwd: if own.is_empty() { temp.clone() } else { own.clone() },
        roots: if own.is_empty() { vec![] } else { vec![own.clone()] },
        writable: if own.is_empty() { vec![] } else { vec![own.clone()] },
        attended: Some(true),
        temp: Some(temp),
        hidden: scope.map(|s| Rc::new(move |f: &str| hidden(&s, f)) as Rc<dyn Fn(&str) -> bool>),
        ..PolicyCtx::default()
    };
    judge_command(command, policy_shell(shell), &ctx, Some(folder)) == Verdict::Allow
}

/// Whether code mode's reading finds that a command in an open terminal only reads (Auto runs it unasked there).
/// `folder`: where the terminal started ("" for SSH: nothing on the other computer counts as this one's to read). cmd's
/// own way of writing commands isn't read with certainty, so those are asked.
pub fn reads_only(command: &str, shell: Shell, folder: &str) -> bool {
    if shell == Shell::Cmd {
        return false;
    }
    let temp = tmpdir();
    let ctx = PolicyCtx {
        cwd: if folder.is_empty() { temp.clone() } else { folder.into() },
        roots: if folder.is_empty() { vec![] } else { vec![folder.into()] },
        writable: vec![],
        attended: Some(true),
        read_only: true,
        trusted: vec![],
        temp: Some(temp.clone()),
        ..PolicyCtx::default()
    };
    let start = if folder.is_empty() { temp } else { folder.into() };
    judge_command(command, policy_shell(shell), &ctx, Some(&start)) == Verdict::Allow
}

/// The command a model sent, checked: one line, no control characters, not too long; and code mode's reading of it.
/// Refused for what is never run; answers why code mode's Auto would ask about it ("" when it wouldn't).
pub fn judged(raw: Option<&Value>, shell: Shell, folder: &str) -> Res<(String, String)> {
    let command = raw.and_then(Value::as_str).map(|c| js::trim(c).to_string()).unwrap_or_default();
    if command.is_empty() {
        refuse!("Say the command to run (command).");
    }
    if command.contains(['\r', '\n']) {
        refuse!(
            "One line at a time: send each command as a call of its own (or join them with ; in PowerShell and bash, & in cmd)."
        );
    }
    if re!(r"[\x00-\x08\x0b-\x1f\x7f]").is_match(&command) {
        refuse!("The command has control characters in it (keys like Ctrl+C aren't sent this way).");
    }
    if js::len(&command) > 2000 {
        refuse!("That command is too long (2000 characters at most).");
    }
    // (Never another program's end, by its name: refused here as in every mode of code mode, Bypass too.)
    let as_shell = match shell {
        Shell::Ps => policy::Shell::Ps,
        Shell::Cmd => policy::Shell::Cmd,
        Shell::Posix => policy::Shell::Bash,
    };
    if let Some(ends) = ends_others(&command, as_shell) {
        refuse!(
            "Not run, and not asked: {}, which also ends programs that aren't yours (the user's own browser or editor, this app). End only what you started, by its process id (taskkill /PID <id> /T /F, kill <id>, Stop-Process -Id <id>). If you don't know the id, leave it running and say so.",
            ends.strip_suffix('.').unwrap_or(&ends)
        );
    }
    let ctx = PolicyCtx {
        cwd: folder.into(),
        roots: vec![folder.into()],
        writable: vec![folder.into()],
        attended: Some(true),
        temp: Some(tmpdir()),
        ..PolicyCtx::default()
    };
    let why = match judge_command(&command, policy_shell(shell), &ctx, None) {
        Verdict::Ask { why, .. } => why,
        Verdict::Allow => String::new(),
    };
    Ok((command, why))
}
