// Shells inside the command (bash -c, cmd /c, powershell -Command), read as the commands they're given; the
// project's own scripts; and ending programs, by number (fine) or by name (asked).
use super::args::{block, check_all};
use super::judge_text::judge_text;
use super::paths::{Mode, check_path};
use super::types::{OK, Seg, Shell, St, Verdict, Word, ask, short, short70, unsure};
use super::words::BYNAME;

/// The words given, as one command: the one word itself, or the words as they were written.
fn joined(rest: &[Word]) -> String {
    if rest.len() == 1 {
        rest[0].text.clone()
    } else {
        rest.iter().map(|r| r.raw.as_str()).collect::<Vec<_>>().join(" ")
    }
}

/// bash, sh, cmd, powershell: what they're given to run is read as the command it is.
pub(super) fn shell(name: &str, args: &[Word], seg: Option<&Seg>, st: &St) -> Verdict {
    let deeper = st.deeper();
    if name == "cmd" {
        let Some(at) =
            args.iter().position(|a| crate::re!(r"(?i)^//?[ck]$").is_match(&crate::code::policy::ci(&a.text)))
        else {
            return if args.is_empty() {
                ask("It starts a shell that waits for typing.")
            } else {
                ask("It starts another shell in a way that can't be checked.")
            };
        };
        let rest = &args[at + 1..];
        return if rest.is_empty() { OK } else { judge_text(&joined(rest), &deeper.in_shell(Shell::Cmd)) };
    }
    if name == "powershell" || name == "pwsh" {
        let mut i = 0;
        while i < args.len() {
            let t = args[i].text.to_lowercase();
            if args[i].block {
                return block(&args[i], &deeper).unwrap_or(OK);
            }
            if !t.starts_with('-') || args[i].quoted {
                return judge_text(&joined(&args[i..]), &deeper.in_shell(Shell::Ps));
            }
            if crate::re!(r"^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc.*)$").is_match(&t) {
                return ask("It runs a command that's written in code (-EncodedCommand), which can't be read.");
            }
            if crate::re!(r"^-(c|co|com|comm|comma|comman|command)$").is_match(&t) {
                let rest = &args[i + 1..];
                return match rest.first() {
                    None => OK,
                    Some(r) if r.block => block(r, &deeper).unwrap_or(OK),
                    Some(_) => judge_text(&joined(rest), &deeper.in_shell(Shell::Ps)),
                };
            }
            if crate::re!(r"^-(f|fi|fil|file)$").is_match(&t) {
                return own(args.get(i + 1), args.get(i + 2..).unwrap_or(&[]), st);
            }
            if crate::re!(r"^-(ex|exe|exec|execu.*|ep|w|wi|win.*|windowstyle|inputformat|outputformat|configurationname|version|psconsolefile|workingdirectory|wd)$").is_match(&t) {
                i += 1;
            }
            i += 1;
        }
        return ask("It starts a shell that waits for typing.");
    }
    // bash, sh, zsh, dash
    let mut i = 0;
    while i < args.len() {
        let t = args[i].text.as_str();
        if !args[i].quoted && crate::re!(r"^-[a-zA-Z]*c[a-zA-Z]*$").is_match(t) {
            return args.get(i + 1).map_or(OK, |w| judge_text(&w.text, &deeper.in_shell(Shell::Bash)));
        }
        if !args[i].quoted && t.starts_with('-') {
            if t == "-o" || t == "-O" || t == "--rcfile" || t == "--init-file" {
                i += 1;
            }
            i += 1;
            continue;
        }
        return own(Some(&args[i]), &args[i + 1..], st);
    }
    if let Some(h) = seg.and_then(|s| s.heredoc.as_ref()) {
        return judge_text(&h.body, &deeper.in_shell(Shell::Bash));
    }
    ask(if seg.is_some_and(|s| s.before == "|") {
        "It runs whatever is piped into a shell, which can't be checked."
    } else {
        "It starts a shell that waits for typing."
    })
}

/// A script or program of the project itself, named by its path: its own tool, as npm test is.
pub(super) fn own(file: Option<&Word>, args: &[Word], st: &St) -> Verdict {
    if st.ctx.read_only {
        let what = short(file.map_or("?", |f| if f.text.is_empty() { "?" } else { f.text.as_str() }), 50);
        return unsure(&format!("it runs a script or program ({what}), which can do anything"));
    }
    let Some(file) = file else { return OK };
    if let Some(bad) = check_path(&file.text, Mode::Write, st) {
        return if bad.why().contains("outside") {
            ask(format!("It runs a program from outside its own copy: {}", short70(&file.text)))
        } else {
            bad
        };
    }
    check_all(args, Mode::Write, st).unwrap_or(OK)
}

/// Ending programs: by their number is fine (it knows the numbers of what it started); by name asks.
pub(super) fn killer(name: &str, args: &[Word], st: &St) -> Verdict {
    // (Attended: "kill $(lsof -t -i:3000)", "kill $PID": the number is only known when it runs.)
    let loose = st.ctx.loose();
    let texts: Vec<String> = args
        .iter()
        .map(|a| {
            let t = if loose && !a.vars.is_empty() { "99999".to_string() } else { a.text.to_lowercase() };
            match t.strip_prefix("//") {
                Some(r) => format!("/{r}"),
                None => t,
            }
        })
        .collect();
    if name == "taskkill" {
        if texts.iter().any(|t| t == "/im" || t == "/fi" || t == "/s") {
            return ask(format!("{BYNAME} (this app is one of them, if it's node)."));
        }
        return OK;
    }
    if texts.iter().any(|t| crate::re!(r"^-(na|nam|name|processname|inputobject)$").is_match(t)) {
        return ask(format!("{BYNAME}."));
    }
    // ("kill -9 123": the first word may name the signal; "-s KILL" too.)
    let mut i = 0;
    let t0 = texts.first().map_or("", |t| t.as_str());
    if name == "kill"
        && crate::re!(r"^-(\d+|[a-z]+)$").is_match(t0)
        && !crate::re!(r"^-(id|force|confirm|whatif|passthru)$").is_match(t0)
    {
        i = if t0 == "-s" || t0 == "-n" { 2 } else { 1 };
    }
    while i < texts.len() {
        let t = texts[i].as_str();
        i += 1;
        if crate::re!(r"^-(id|force|passthru|whatif|erroraction|ea)$").is_match(t)
            || t.starts_with("-confirm")
            || t == "--"
            || crate::re!(r"^(silentlycontinue|stop|continue|ignore)$").is_match(t)
        {
            continue;
        }
        if crate::re!(r"^%\d+$").is_match(t) || t == "$!" {
            continue;
        }
        if crate::re!(r"^\d+$").is_match(t) {
            if t == "0" || t == "1" {
                return ask("It would end programs it didn't start (the system's own).");
            }
            continue;
        }
        if crate::re!(r"^-\d+$").is_match(t) {
            return ask("It would end a whole group of programs, or every one.");
        }
        return ask(format!("{BYNAME}."));
    }
    // (Given nothing by number, it ends whatever is piped into it: Get-Process node | Stop-Process.)
    if (name == "stop-process" || name == "spps") && !texts.iter().any(|t| crate::re!(r"^\d+$").is_match(t)) {
        return ask(format!("{BYNAME}."));
    }
    OK
}
