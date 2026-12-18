// What only passes its words on to another program (nohup, env, timeout, xargs, start, Start-Process): judged as
// the program it starts (program.rs), and asked when that would open a window or can't be told.
use super::args::{is_flag, positionals, program_of};
use super::judge_text::judge_words;
use super::paths::{Mode, check_path};
use super::program::program;
use super::types::{OK, Shell, St, Verdict, Word, ask};
use super::urls::is_url;
use super::words::{ADMIN, READ, TEXT, WINDOW, one_of};

fn env_like(t: &str) -> bool {
    crate::re!(r"^[A-Za-z_]\w*=").is_match(t)
}

/// A program that starts another, judged as that one. None: `name` isn't such a program.
pub(super) fn wrapper(name: &str, args: &[Word], st: &St, deeper: &St) -> Option<Verdict> {
    // What only passes its words on to another program.
    if one_of("nohup command exec winpty nice stdbuf call builtin setsid", name) {
        if name == "command" && args.first().is_some_and(|a| a.text == "-v") {
            return Some(OK);
        }
        let at = args.iter().position(|a| !is_flag(a) && !crate::re!(r"^\d+$").is_match(&a.text));
        return Some(at.map_or(OK, |at| judge_words(&args[at..], deeper)));
    }
    if one_of("env cross-env cross-env-shell dotenv", name) {
        let mut i = 0;
        while i < args.len() && (is_flag(&args[i]) || env_like(&args[i].text)) {
            if one_of("-u --unset -C --chdir -e -f", &args[i].text) {
                i += 1;
            }
            i += 1;
        }
        if i >= args.len() {
            return Some(if name == "env" && args.is_empty() {
                ask("It would show every setting of this computer's environment, which can hold keys.")
            } else {
                OK
            });
        }
        return Some(judge_words(&args[i..], deeper));
    }
    if name == "timeout" {
        // (Windows: a pause. Elsewhere: a program with a limit on its time.)
        if args.is_empty()
            || crate::re!(r"(?i)^//?(t|nobreak)$").is_match(&crate::code::policy::ci(&args[0].text))
            || (args.len() == 1 && crate::re!(r"^\d+$").is_match(&args[0].text))
        {
            return Some(OK);
        }
        let mut i = 0;
        while i < args.len() && is_flag(&args[i]) {
            if one_of("-s -k --signal --kill-after", &args[i].text) {
                i += 1;
            }
            i += 1;
        }
        return Some(if i + 1 < args.len() { judge_words(&args[i + 1..], deeper) } else { OK });
    }
    if name == "xargs" {
        let mut i = 0;
        while i < args.len() && is_flag(&args[i]) {
            if crate::re!(r"^-[IiEnPLsd]$").is_match(&args[i].text) {
                i += 1;
            }
            i += 1;
        }
        let inner = args.get(i).map_or_else(|| "echo".to_string(), |a| program_of(a).0);
        return Some(
            if READ.contains(inner.as_str()) || TEXT.contains(inner.as_str()) || inner == "grep" || inner == "rg" {
                judge_words(args.get(i..).unwrap_or(&[]), deeper)
            } else {
                ask(format!(
                    "It runs \"{inner}\" on names that aren't written in the command, so they can't be checked."
                ))
            },
        );
    }
    if one_of("start start-process saps", name) {
        return Some(start(name, args, st, deeper));
    }
    None
}

/// cmd's start, and PowerShell's Start-Process.
fn start(name: &str, args: &[Word], st: &St, deeper: &St) -> Verdict {
    if name == "start" && st.shell != Shell::Ps {
        // (cmd's start: a title in quotes first, then its switches.)
        let (mut i, mut hidden_window) = (0, false);
        if args.first().is_some_and(|a| a.quoted && a.raw.starts_with('"')) {
            i += 1;
        }
        while i < args.len() && crate::re!(r"^//?[a-zA-Z]+$").is_match(&args[i].text) && !args[i].quoted {
            let lowered = args[i].text.to_lowercase();
            let f = lowered.strip_prefix('/').filter(|f| f.starts_with('/')).unwrap_or(&lowered);
            if f == "/b" {
                hidden_window = true;
            }
            if f == "/d" {
                i += 1;
            }
            i += 1;
        }
        if !hidden_window || i >= args.len() || is_url(&args[i].text) {
            return ask(format!(
                "{WINDOW} (start). To start something in the background, run it as a background command instead."
            ));
        }
        return judge_words(&args[i..], deeper);
    }
    let lowered: Vec<String> = args.iter().map(|a| a.text.to_lowercase()).collect();
    if lowered.iter().any(|t| t == "-verb") {
        return ask(format!("{ADMIN} (Start-Process -Verb)."));
    }
    let quiet = lowered.iter().enumerate().any(|(n, t)| {
        t == "-nonewwindow"
            || (crate::re!(r"^-w(indowstyle)?$").is_match(t) && lowered.get(n + 1).is_some_and(|x| x == "hidden"))
    });
    if !quiet {
        return ask(format!("{WINDOW} (Start-Process without -WindowStyle Hidden or -NoNewWindow)."));
    }
    let valued = "-windowstyle -w -workingdirectory -redirectstandardoutput -redirectstandarderror -redirectstandardinput -argumentlist -args -filepath -credential";
    let file = match lowered.iter().position(|t| t == "-filepath") {
        Some(at) => args.get(at + 1),
        None => positionals(args, valued).first().copied(),
    };
    let Some(file) = file else { return ask("It isn't clear which program it would start.") };
    let mut given: Vec<Word> = Vec::new();
    if let Some(at) = lowered.iter().position(|t| t == "-argumentlist" || t == "-args") {
        let stop = crate::re!(r"(?i)^-(windowstyle|w|nonewwindow|workingdirectory|redirect.*|passthru|wait|filepath)$");
        for a in &args[at + 1..] {
            if is_flag(a) && stop.is_match(&crate::code::policy::ci(&a.text)) {
                break;
            }
            if a.quoted && a.text.chars().any(|c| (c as u32) < 0x10000 && super::parse::space(c as u16)) {
                given.extend(js_split_spaces(&a.text).into_iter().map(|t| a.with_text(t)));
            } else {
                given.push(a.clone());
            }
        }
    }
    for flag in ["-workingdirectory", "-redirectstandardoutput", "-redirectstandarderror"] {
        if let Some(at) = lowered.iter().position(|t| t == flag)
            && let Some(w) = args.get(at + 1)
            && let Some(bad) = check_path(&w.text, Mode::Write, st)
        {
            return bad;
        }
    }
    program(file, &given, deeper, None)
}

/// text.split(/\s+/).filter(Boolean)
fn js_split_spaces(t: &str) -> Vec<String> {
    t.split(|c: char| (c as u32) < 0x10000 && super::parse::space(c as u16))
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}
