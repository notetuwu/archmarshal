// Typing a command into a terminal and waiting for it to end, at most a given time.
use super::helpers::{MOST_OUT, plain};
use super::pick::{Shell, shell_of};
use super::run::{RUNNING, Ran, Running};
use crate::base::*;
use crate::own::tools::refused;
use crate::shared::term::TermInfo;
use crate::store::chat_info;
use crate::term::{term_tap, term_type, term_use};
use std::cell::RefCell;
use tokio::sync::oneshot;

/// The command as typed, with a line after it that says it ended (and how): a mark the model never sees, written so
/// that its echo on the screen isn't the mark itself.
fn typed(command: &str, shell: Shell, tag: &str) -> String {
    match shell {
        Shell::Ps => format!("{command}; Write-Output ('__AM_END_' + '{tag}:' + $?)\r"),
        Shell::Cmd => format!("{command} & echo __AM_END_^{tag}:\r"),
        Shell::Posix => format!("{command}; echo \"__AM_END_\"\"{tag}:$?\"\n"),
    }
}

/// Types a command into a session and waits for it to end, at most `seconds`: what it printed (cut to the end), and
/// whether it ended. One that doesn't end within the time is left running; the mark is still looked for, so a next
/// command can go in once it's through.
pub async fn run_in(
    s: &TermInfo,
    command: &str,
    seconds: i64,
    signal: Option<&Signal>,
    chat_id: Option<&str>,
) -> Res<Ran> {
    let tag = hex::encode(js::random(4));
    let shell = shell_of(s);
    let mark = Rc::new(re::try_build(&format!("__AM_END_{tag}:(\\w*)")).map_err(|e| fail!("{e}"))?);
    let raw = Rc::new(RefCell::new(String::new()));
    let (tx, rx) = oneshot::channel::<Option<bool>>();
    let tx = Rc::new(RefCell::new(Some(tx)));
    // (The tab wears the chat's mark while its command runs, and after it: who typed in it last.)
    let who = chat_id.map(|id| {
        let title = chat_info(id).map(|c| c.title.clone()).filter(|t| !t.is_empty()).unwrap_or_else(|| "A chat".into());
        (id.to_string(), title)
    });
    let id = s.id.clone();
    let through: Rc<dyn Fn()> = {
        let (id, who) = (id.clone(), who.clone());
        Rc::new(move || {
            RUNNING.with_borrow_mut(|r| r.remove(&id));
            if let Some((c, t)) = &who {
                term_use(&id, c, t, false);
            }
        })
    };
    RUNNING.with_borrow_mut(|r| r.insert(id.clone(), Running { command: command.into(), since: js::now() }));
    if let Some((c, t)) = &who {
        term_use(&id, c, t, true);
    }
    let untap: Rc<RefCell<Option<Box<dyn FnOnce()>>>> = Rc::default();
    let stop = {
        let (untap, through) = (untap.clone(), through.clone());
        move || {
            through();
            if let Some(u) = untap.borrow_mut().take() {
                u();
            }
        }
    };
    let tap: Rc<dyn Fn(Option<&str>)> = {
        let (raw, mark, tx, stop) = (raw.clone(), mark.clone(), tx.clone(), stop.clone());
        Rc::new(move |chunk: Option<&str>| {
            let Some(chunk) = chunk else {
                stop();
                if let Some(t) = tx.borrow_mut().take() {
                    let _ = t.send(Some(false));
                }
                return;
            };
            let look = {
                let mut r = raw.borrow_mut();
                r.push_str(chunk);
                *r = js::from(&r, -400_000).to_string();
                // (The mark comes last: only the end is looked through, so a command that prints a lot isn't read
                // over and over.)
                plain(js::from(&r, -((js::len(chunk) + 4000) as isize)))
            };
            if let Some(m) = mark.captures(&look) {
                let said = m[1].to_string();
                stop();
                if let Some(t) = tx.borrow_mut().take() {
                    let ok = (!said.is_empty()).then(|| re!(r"(?i)^(true|0)$").is_match(&said));
                    let _ = t.send(ok);
                }
            }
        })
    };
    *untap.borrow_mut() = Some(term_tap(&id, tap));
    if let Err(e) = term_type(&id, &typed(command, shell, &tag)) {
        stop();
        return Err(refused(e.message));
    }
    let (ended, ok) = tokio::select! {
        r = rx => match r { Ok(ok) => (true, ok), Err(_) => (false, None) },
        _ = sleep(seconds.max(0) as u64 * 1000) => (false, None),
        _ = async { match signal { Some(s) => s.wait().await, None => std::future::pending().await } } => (false, None),
    };
    // What it printed: after the echo of the line typed (which ends where the mark's tag stands, written apart), up to
    // the mark.
    let mut out = plain(&raw.borrow());
    let at = mark.find(&out).map(|m| m.start());
    if let Some(at) = at {
        out.truncate(at);
    }
    let echo = re::try_build(&format!("[^_]{tag}")).ok().and_then(|r| r.find_iter(&out).last().map(|m| m.start()));
    if let Some(e) = echo {
        out = match out[e..].find('\n') {
            Some(nl) => out[e + nl + 1..].to_string(),
            None => String::new(),
        };
    }
    let mut out = re!(r"^\s*\n").replace(&out, "").trim_end().to_string();
    // (What the shell shows before the mark's line: its prompt again, in cmd and PowerShell.)
    if at.is_some() {
        out = re!(r"\n?(PS [^\n]*>|[A-Z]:\\[^\n]*>)\s*$").replace(&out, "").trim_end().to_string();
    }
    let n = js::len(&out);
    if n > MOST_OUT {
        out = format!("(…the first {} characters are cut)\n{}", n - MOST_OUT, js::from(&out, -(MOST_OUT as isize)));
    }
    Ok(Ran { ended, ok: if ended { ok } else { None }, out })
}
