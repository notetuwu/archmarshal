// Running a command in a terminal (terminal_run) and reading what one printed (terminal_read).
use super::deletes::deletes;
use super::helpers::{MOST_OUT, MOST_WAIT, plain, str, text, tmpdir};
use super::judge::{auto_runs, judged, reads_only};
use super::pick::{Shell, folder_or, folder_pick, kept_of, kind_of, session, shell_of, shell_pick, where_of};
use super::run::{answer, busy, free_own, in_folder, note_own, question, running};
use super::run_in::run_in;
use crate::base::*;
use crate::own::tools::*;
use crate::own::{ChatAllow, Kind, OwnContext};
use crate::refuse;
use crate::shared::term::TermKind;
use crate::term::{apart, term_open, term_output, term_sessions};

pub fn run_tool() -> OwnTool {
    OwnTool {
        name: "terminal_run",
        label: ["Run a command in a terminal", "Running a command in a terminal", "Ran a command in a terminal"],
        about: Some(|a| text(a.get("command"), 120)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Runs one command in a terminal of the drawer and answers what it printed: in an open one (terminal: its id or its name, from terminals_list; an SSH one runs it on that computer), or, with none named, in a folder (folder, and shell): in this chat's own terminal, the one its earlier commands ran in, when it's free (a new one opens only while that one is busy). Use an open terminal of the user's (an SSH one above all) only when the user told you to work in it; then keep working in that one. Archmarshal asks the user itself when it must, following the chat's mode, with the exact command and where it runs: just call it, don't ask first. It waits up to `wait` seconds; a command that hasn't ended by then is left running in the terminal, and the answer says so (terminal_read shows more later). Commands that end programs by their name are never run. One line per call. Keys like Ctrl+C and passwords are the user's to type.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "command": str("The command, one line, as it would be typed (PowerShell, cmd or bash, as the terminal's shell is)."),
                "terminal": str("An open terminal's id or name (terminals_list), only one the user told you to work in. Left out: this chat's own terminal, or a new shell (not in code mode, which has its own shell)."),
                "folder": str("For a new shell: the folder it runs in, as a full path. Left out: this chat's folder, or the home folder; don't ask the user for one."),
                "shell": str("For a new shell: which one (powershell, pwsh, gitbash, cmd). Left out: the first found, PowerShell on Windows."),
                "wait": { "type": "number", "description": format!("How many seconds to wait for it to end (1 to {MOST_WAIT}; left out: 30).") },
            },
            "required": ["command"],
        }),
        run: run(run_run),
    }
}
/// `Math.round(Number(v) || d)` within `lo` and `hi`.
fn within(v: Option<&Value>, d: f64, lo: f64, hi: f64) -> i64 {
    let n = v.map_or(f64::NAN, js::number);
    let n = if n.is_nan() || n == 0.0 { d } else { n };
    // (Math.round: halves go up.)
    (n + 0.5).floor().clamp(lo, hi) as i64
}

async fn run_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let seconds = within(a.get("wait"), 30.0, 1.0, MOST_WAIT as f64);
    if !text(a.get("terminal"), 200).is_empty() {
        let s = session(a.get("terminal"))?;
        let k = kept_of(&s);
        let ssh = s.kind == TermKind::Ssh;
        let at = if ssh { tmpdir() } else { s.folder.clone() };
        let (command, why) = judged(a.get("command"), shell_of(&s), &at)?;
        let not = busy(&s);
        if !not.is_empty() {
            refuse!("Not now: {not}");
        }
        let head = match (&k, ssh) {
            (Some(k), true) => format!(
                "Run this command on the computer {} (as {}, over SSH), in the terminal \"{}\"?",
                k.host.as_deref().unwrap_or(""),
                k.user.as_deref().unwrap_or(""),
                s.title
            ),
            (None, true) => format!("Run this command on another computer, over SSH, in the terminal \"{}\"?", s.title),
            _ => format!("Run this command in the terminal \"{}\" (it started in {})?", s.title, s.folder),
        };
        // The chat's mode, SSH too: Bypass runs it unasked; Auto only what code mode's reading finds only reads (where
        // an open terminal is by now isn't known, and paths on another computer can't be judged here, so nothing that
        // changes anything passes); Ask first asks.
        // One that deletes something is always asked.
        let free = if deletes(&command) {
            None
        } else if !apart(s.shell.as_deref().unwrap_or(""))
            && reads_only(&command, shell_of(&s), if ssh { "" } else { &s.folder })
        {
            Some(ChatAllow::Edits)
        } else {
            Some(ChatAllow::All)
        };
        // (An SSH session's own judging of paths means nothing on the other computer: only what's refused counts there.)
        let ask = question(&head, &command, if ssh { "" } else { &why });
        let mut p = Proposal::new(ask, async move {
            let Some(now) = term_sessions().into_iter().find(|x| x.id == s.id).filter(|x| x.alive) else {
                refuse!("That terminal ended since the user was asked: nothing was run.");
            };
            let still = busy(&now);
            if !still.is_empty() {
                refuse!("Nothing was run: {still}");
            }
            let r = run_in(&now, &command, seconds, ctx.signal.as_ref(), Some(&ctx.chat_id)).await?;
            Ok(answer(&now, &command, &r, seconds))
        });
        p.free = free;
        return Ok(p.into());
    }
    // (A code chat has its own shell: here only a terminal the user named.)
    if ctx.kind == Kind::Code {
        refuse!(
            "Say which terminal (terminal: its id or name, from terminals_list), one the user told you to work in. For anything else use your own shell tool."
        );
    }
    let folder = folder_or(a.get("folder"), &ctx.chat_id)?;
    let sh = shell_pick(a.get("shell"))?;
    if apart(&sh.id) {
        refuse!(
            "Commands of your own don't run in {}. Leave shell out, or ask the user to open a terminal of it and say to work in that one (terminal).",
            sh.label
        );
    }
    let kind: Shell = kind_of(&sh.id);
    let (command, why) = judged(a.get("command"), kind, &folder)?;
    // (One that deletes something is always asked, in Bypass too.)
    let free = if deletes(&command) {
        None
    } else {
        Some(if auto_runs(&command, kind, &folder, &ctx.chat_id) { ChatAllow::Edits } else { ChatAllow::All })
    };
    let head = if free_own(&ctx.chat_id, &sh.id).is_some() {
        format!("Run this command in {folder}, in the {} terminal this chat uses?", sh.label)
    } else {
        format!("Open a new {} terminal in {folder} and run this command in it?", sh.label)
    };
    let mut p = Proposal::new(question(&head, &command, &why), async move {
        // (This chat's own terminal when one is free, moved to the folder first; else a new one, which becomes its own.)
        if let Some(mine) = free_own(&ctx.chat_id, &sh.id) {
            let line = in_folder(&command, kind, &folder);
            let r = run_in(&mine, &line, seconds, ctx.signal.as_ref(), Some(&ctx.chat_id)).await?;
            return Ok(answer(&mine, &command, &r, seconds));
        }
        let f = folder_pick(Some(&Value::String(folder)))?;
        let s = term_open(None, Some(&sh.id), Some(&f))?;
        note_own(&ctx.chat_id, &s);
        let r = run_in(&s, &command, seconds, ctx.signal.as_ref(), Some(&ctx.chat_id)).await?;
        Ok(answer(&s, &command, &r, seconds))
    });
    p.free = free;
    Ok(p.into())
}

pub fn read() -> OwnTool {
    OwnTool {
        name: "terminal_read",
        label: ["Read a terminal", "Reading a terminal", "Read a terminal"],
        about: Some(|a| text(a.get("terminal"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "What an open terminal shows lately, as plain text (the end of it): to see how a command that was left running is getting on.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "terminal": str("The terminal's id (terminals_list)."),
                "chars": { "type": "number", "description": "How much of its end to read, in characters (200 to 12000; left out: 3000)." },
            },
            "required": ["terminal"],
        }),
        run: run(|a, _ctx| async move {
            let q = text(a.get("terminal"), 120);
            let s = match term_sessions().into_iter().find(|x| x.id == q) {
                Some(s) => s,
                None => session(Some(&Value::String(q)))?,
            };
            let n = within(a.get("chars"), 3000.0, 200.0, MOST_OUT as f64) as usize;
            let all = plain(&term_output(&s.id).unwrap_or_default()).trim_end().to_string();
            let end = js::from(&all, -(n as isize)).to_string();
            let state = if !s.alive {
                ": it ended".to_string()
            } else if let Some(r) = running(&s.id) {
                format!(": a command of a chat still runs in it ({})", js::cut(&r.command, 80))
            } else {
                String::new()
            };
            let (el, al) = (js::len(&end), js::len(&all));
            let shown = if end.is_empty() {
                "It shows nothing yet.".to_string()
            } else {
                format!(
                    "Its last {}:\n{end}",
                    if el < al { format!("{el} of {al} characters") } else { "lines".into() }
                )
            };
            done(format!("The terminal \"{}\" (id {}, {}){state}. {shown}", s.title, s.id, where_of(&s)))
        }),
    }
}
