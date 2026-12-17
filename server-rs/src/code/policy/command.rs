// The rest of a part of a command (part.rs): settings for what follows, values only known when it runs, a change
// of folder; then the program it runs (program.rs).
use super::args::{is_flag, program_of};
use super::judge_text::judge_text;
use super::part::{Cd, part, stray};
use super::paths::{Mode, check_path, to_path};
use super::program::program;
use super::types::{OK, Seg, Shell, St, Verdict, Word, ask, short70};
use super::words::{FILERS, NOOP, PASSES, READ, RUN, SEARCHES, TEXT, one_of};

const CDS: &str = "cd chdir pushd set-location sl push-location";

/// (Attended.) Whether a program may be given a value that's only known when it runs ($NAME, $(…)): what only reads,
/// writes text, or is the project's own tool. What passes its words on to another program is judged as that one.
fn takes_unknown(name: &str, args: &[Word]) -> bool {
    if READ.contains(name)
        || TEXT.contains(name)
        || NOOP.contains(name)
        || SEARCHES.contains(name)
        || PASSES.contains(name)
    {
        return !(name == "find"
            && args.iter().any(|a| crate::re!(r"^-(delete|exec|execdir|ok|okdir)$").is_match(&a.text)));
    }
    if name == "sed" {
        return !args.iter().any(|a| {
            !a.quoted
                && crate::re!(r"^(-[a-zA-Z]*i|--in-place)").is_match(&a.text)
                && !crate::re!(r"^-(e|n|E|r|s|z|u)+$").is_match(&a.text)
        });
    }
    if one_of("export set readonly git gh kill mkdir touch new-item ni md", name) {
        return true;
    }
    if one_of("curl wget invoke-webrequest iwr invoke-restmethod irm ping docker docker-compose", name) {
        return true;
    }
    RUN.contains(name) && !FILERS.contains(name)
}

/// A part's words once its redirects and the shell's own words are read (part.rs).
pub(super) fn command(seg: &Seg, mut words: Vec<Word>, st: &St) -> (Verdict, Cd) {
    let none = |v: Verdict| (v, Cd::Stay);
    let loose = st.ctx.loose();
    let text = |w: &[Word], n: usize| w.get(n).map_or(String::new(), |w| w.text.clone());
    // A setting for what follows (NAME=value command; $env:NAME = "value").
    if st.shell == Shell::Ps
        && crate::re!(r"(?i)^\$(env:\w+|ErrorActionPreference|ProgressPreference)(=.*)?$")
            .is_match(&crate::code::policy::ci(&words[0].text))
        && (words[0].text.contains('=') || words.get(1).is_some_and(|w| w.text.starts_with('=')))
    {
        if crate::re!(r"(?i)^\$env:(path|pathext|comspec)\b").is_match(&crate::code::policy::ci(&words[0].text)) {
            return none(ask("It changes where programs are looked for (PATH)."));
        }
        let value = if loose { None } else { words[1..].iter().find_map(|w| stray(w, st)) };
        return none(match value {
            Some(v) => ask(format!("It uses a variable (${v}) whose value can't be checked here.")),
            None => OK,
        });
    }
    while st.shell == Shell::Bash && words.first().is_some_and(|w| crate::re!(r"^[A-Za-z_]\w*=").is_match(&w.raw)) {
        let raw = &words[0].raw;
        if crate::re!(r"^(PATH|LD_PRELOAD|LD_LIBRARY_PATH|GIT_SSH|GIT_SSH_COMMAND|GIT_EXEC_PATH|BASH_ENV|ENV|PROMPT_COMMAND|NODE_OPTIONS|PYTHONSTARTUP)=").is_match(raw) {
            let name = raw.split('=').next().unwrap_or("");
            return none(ask(format!("It changes how programs are found or started ({name}).")));
        }
        if !loose && let Some(v) = stray(&words[0], st) {
            return none(ask(format!("It uses a variable (${v}) whose value can't be checked here.")));
        }
        words.remove(0);
    }
    if words.is_empty() {
        return none(OK);
    }
    let shown = |v: &str| {
        if v == "(…)" {
            "$(…)".to_string()
        } else if st.shell == Shell::Cmd {
            format!("%{v}%")
        } else {
            format!("${v}")
        }
    };
    if loose {
        // A value only known when it runs: fine for what reads or is the project's own tool; not for what changes
        // files, and never as the program itself.
        let head = &words[0];
        let named = if head.block { None } else { stray(head, st) };
        if named.is_some()
            && st.shell == Shell::Ps
            && !head.quoted
            && crate::re!(r"^\$[A-Za-z_][\w:]*$").is_match(&head.text)
        {
            // (PowerShell: $x = …; $x alone; $x -eq 1; $x.Count.)
            if crate::re!(r"^[+-]?=$").is_match(&text(&words, 1)) {
                return match words.get(2) {
                    Some(w) if !w.quoted && !crate::re!(r"^(\d+|\$[\w:?]+|@)$").is_match(&w.text) => {
                        part(&Seg { words: words[2..].to_vec(), redirects: Vec::new(), ..seg.clone() }, st)
                    }
                    _ => none(OK),
                };
            }
            if words.len() == 1
                || crate::re!(r"(?i)^-[a-z]+$").is_match(&crate::code::policy::ci(&words[1].text))
                || crate::re!(r"^\.\w+$").is_match(&words[1].text)
            {
                return none(OK);
            }
        }
        if let Some(named) = named {
            return none(ask(format!(
                "It runs a program named by a value that's only known when it runs ({}).",
                shown(&named)
            )));
        }
        let odd = words[1..].iter().filter(|w| !w.block).find_map(|w| stray(w, st));
        let (name, _) = program_of(head);
        if let Some(odd) = &odd
            && one_of(CDS, &name)
        {
            return none(ask(format!(
                "It goes to a folder that's only known when it runs ({}), so what follows can't be placed.",
                shown(odd)
            )));
        }
        if let Some(odd) = &odd
            && !takes_unknown(&name, &words[1..])
        {
            return none(ask(format!(
                "It changes files or programs by a value that's only known when it runs ({}), so where it lands can't be checked.",
                shown(odd)
            )));
        }
    } else {
        for w in &words {
            if let Some(v) = if w.block { None } else { stray(w, st) } {
                return none(ask(format!("It uses a variable ({}) whose value can't be checked here.", shown(&v))));
            }
        }
    }
    let first = &words[0];
    let args = &words[1..];
    if first.block {
        return none(judge_text(&first.text, &St { shell: Shell::Ps, ..st.deeper() }));
    }
    if st.shell == Shell::Ps && !first.quoted {
        // (What's left of an expression in brackets: (Get-Content x) -replace "a", "b"; (…).Count.)
        if crate::re!(r"(?i)^-(i|c)?(replace|join|split|match|notmatch|like|notlike|eq|ne|gt|lt|ge|le|f|and|or|not|contains|in|is|as)$").is_match(&crate::code::policy::ci(&first.text))
            || crate::re!(r"^\.\w+$").is_match(&first.text)
        {
            return none(OK);
        }
        if crate::re!(r"^\[.+").is_match(&first.text) || first.text == "@" || first.data {
            return none(ask("It calls into Windows directly ([…]::…), which can't be checked."));
        }
        // (A test of its own: $LASTEXITCODE -ne 0.)
        if crate::re!(r"^(\d+|\$[\w?]+)$").is_match(&first.text) {
            return none(OK);
        }
    }
    let (name, _) = program_of(first);
    if one_of(CDS, &name) {
        let to = args.iter().find(|a| !(is_flag(a) || (a.text.eq_ignore_ascii_case("/d") && !a.quoted)));
        let Some(to) = to.filter(|t| t.text != "-") else {
            return none(ask("It goes to a folder that isn't named, so what follows can't be placed."));
        };
        if let Some(bad) = check_path(&to.text, Mode::Read, st) {
            return none(if bad.why().contains("outside") {
                ask(format!(
                    "It goes to a folder outside this chat's folders: {}",
                    short70(&to_path(&to.text, st).unwrap_or_else(|| to.text.clone()))
                ))
            } else {
                bad
            });
        }
        return (OK, to_path(&to.text, st).map_or(Cd::Back, Cd::To));
    }
    if name == "popd" || name == "pop-location" {
        return (OK, Cd::Back);
    }
    none(program(first, args, st, Some(seg)))
}
