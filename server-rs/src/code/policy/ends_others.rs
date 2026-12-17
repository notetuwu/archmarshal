// Whether a command ends programs it can't know it started (by their name, every one of a group, the system's own):
// refused for a model on this computer in every mode (code/circles).
use super::args::program_of;
use super::npath;
use super::parse::parse;
use super::shells::killer;
use super::types::{PolicyCtx, Shell, St, Word};
use super::words::{BYNAME, KEYWORDS, one_of};
use crate::base::js;

fn env_like(raw: &str) -> bool {
    crate::re!(r"^[A-Za-z_]\w*=").is_match(raw)
}

/// Not readable as a whole: its plain words are enough to tell.
/// /\b(pkill|killall)\b|\btaskkill\b[^\n|&;]*[\s/-](im|fi)\b|\bstop-process\b(?![^\n|;]*-id\b)/i
fn by_words(command: &str) -> bool {
    if crate::re!(concat!(r"(?i)\b(pkill|killall)\b|\btaskkill\b[^\n|&;]*[", sp!(), r"/-](im|fi)\b"))
        .is_match(&crate::code::policy::ci(command))
    {
        return true;
    }
    let lc = crate::code::policy::ci(command);
    crate::re!(r"(?i)\bstop-process\b").find_iter(&lc).any(|m| {
        let rest = &lc[m.end()..];
        let rest = &rest[..rest.find(['\n', '|', ';']).unwrap_or(rest.len())];
        !crate::re!(r"(?i)-id\b").is_match(&crate::code::policy::ci(rest))
    })
}

/// Whether a command ends programs it can't know it started: by their name (taskkill /IM, pkill, killall,
/// Stop-Process -Name, wmic process … delete), every one of a group, or the system's own. Why, in plain words, or
/// None. Only that is looked at, through wrappers and shells inside the command (cmd /c, powershell -Command,
/// bash -c); a process id, given as a number or worked out when it runs (kill $!, Stop-Process -Id (…)), is fine.
/// For a model on this computer it's refused in every mode, Bypass too (code/circles): one such command once closed
/// every window of the person's browser.
pub fn ends_others(command: &str, shell: Shell) -> Option<String> {
    ends(command, shell, 0)
}

fn ends(command: &str, shell: Shell, depth: u32) -> Option<String> {
    if super::types::trim(command).is_empty() || depth > 6 {
        return None;
    }
    let segs = match parse(command, shell, true) {
        Ok(s) => s,
        Err(_) => return by_words(command).then(|| format!("{BYNAME}.")),
    };
    let cwd = npath::resolve(&[]);
    let ctx = PolicyCtx { cwd: cwd.clone(), attended: Some(true), ..Default::default() };
    let st = St { ctx: &ctx, cwd, shell, depth, loose: false, nums: None };
    let wrappers =
        "sudo doas gsudo runas nohup exec command nice setsid env cross-env timeout winpty call start-process saps";
    for seg in &segs {
        let mut words: &[Word] = &seg.words;
        while let Some(w) = words.first()
            && !w.quoted
            && (KEYWORDS.contains(w.text.as_str()) || env_like(&w.raw))
        {
            words = &words[1..];
        }
        // (What only passes its words on to the program after it: sudo, env, nohup, timeout 5 …)
        while let Some(w) = words.first()
            && one_of(wrappers, &program_of(w).0)
        {
            words = &words[1..];
            while let Some(w) = words.first()
                && !w.quoted
                && (w.text.starts_with('-')
                    || crate::re!(r"(?i)^//?[a-z]+$").is_match(&crate::code::policy::ci(&w.text))
                    || crate::re!(r"^\d+$").is_match(&w.text)
                    || env_like(&w.raw))
            {
                words = &words[1..];
            }
        }
        if words.is_empty() {
            continue;
        }
        let (name, _) = program_of(&words[0]);
        let args = &words[1..];
        let lowered: Vec<String> = args
            .iter()
            .map(|a| {
                let t = a.text.to_lowercase();
                t.strip_prefix("//").map_or(t.clone(), |r| format!("/{r}"))
            })
            .collect();
        // What's run inside it ($(…), a PowerShell block, a shell's command): looked at as the command it is.
        for w in words {
            for sub in &w.subs {
                if let Some(v) = ends(sub, if shell == Shell::Cmd { Shell::Bash } else { shell }, depth + 1) {
                    return Some(v);
                }
            }
            if w.block
                && let Some(v) = ends(&w.text, Shell::Ps, depth + 1)
            {
                return Some(v);
            }
        }
        if one_of("bash sh zsh dash cmd powershell pwsh", &name) {
            let ps = name == "powershell" || name == "pwsh";
            let at = if name == "cmd" {
                lowered.iter().position(|t| t == "/c" || t == "/k")
            } else {
                lowered.iter().position(|t| {
                    crate::re!(r"^-(c|co|com|comm|comma|comman|command)$").is_match(t)
                        || (!ps && crate::re!(r"^-[a-z]*c[a-z]*$").is_match(t))
                })
            };
            let rest: Vec<&Word> = match at {
                Some(at) => args[at + 1..].iter().collect(),
                None if ps => {
                    // (n >= the first that isn't a switch: findIndex's -1 lets every word through.)
                    let from = lowered.iter().position(|t| !t.starts_with('-'));
                    args.iter().enumerate().filter(|(n, _)| from.is_none_or(|f| *n >= f)).map(|(_, a)| a).collect()
                }
                None => Vec::new(),
            };
            let text = if rest.len() == 1 {
                rest[0].text.clone()
            } else {
                rest.iter().map(|r| r.raw.as_str()).collect::<Vec<_>>().join(" ")
            };
            let inner = if name == "cmd" {
                Shell::Cmd
            } else if ps {
                Shell::Ps
            } else {
                Shell::Bash
            };
            if !text.is_empty()
                && let Some(v) = ends(&text, inner, depth + 1)
            {
                return Some(v);
            }
            continue;
        }
        if name == "pkill" || name == "killall" {
            return Some(format!("{BYNAME} ({name})."));
        }
        if name == "wmic"
            && lowered.iter().any(|t| t == "process")
            && lowered.iter().any(|t| t == "delete" || t == "terminate")
            && !args.iter().any(|a| {
                crate::re!(concat!(r"(?i)processid[", sp!(), r"]*=[", sp!(), r"]*\d+"))
                    .is_match(&crate::code::policy::ci(&a.text))
            })
        {
            return Some(format!("{BYNAME} (wmic)."));
        }
        if one_of("kill taskkill stop-process spps", &name) {
            // (A number worked out from a program's name is the name all the same: kill $(pgrep node).)
            if args.iter().any(|a| {
                a.subs.iter().any(|s| {
                    crate::re!(r"(?i)\b(pgrep|pidof|get-process|gps|tasklist|ps)\b")
                        .is_match(&crate::code::policy::ci(s))
                })
            }) {
                return Some(format!("{BYNAME}."));
            }
            // (Stop-Process -Id (…): the id worked out when it runs, by port say.)
            if (name == "stop-process" || name == "spps") && lowered.iter().any(|t| t == "-id") {
                continue;
            }
            let v = killer(&name, args, &st);
            if v.asks() {
                let why = v.why();
                return Some(if why.ends_with('.') { why.to_string() } else { format!("{why}.") });
            }
        }
        // (Ending through a program's own handle: Get-Process msedge | ForEach-Object { $_.Kill() }.)
        if shell == Shell::Ps
            && args.iter().any(|a| {
                a.block
                    && crate::re!(concat!(r"(?i)\.kill[", sp!(), r"]*\(")).is_match(&crate::code::policy::ci(&a.text))
            })
        {
            return Some(format!("{BYNAME}."));
        }
    }
    None
}
