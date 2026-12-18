// Programs that read files given by name, and whose other words are patterns or scripts rather than paths: find,
// grep and its like, sed and awk, sort and uniq, tee.
use super::args::{Opts, check_all, check_args};
use super::judge_text::judge_words;
use super::npath;
use super::paths::{Mode, check_path, to_path};
use super::sed::sed;
use super::types::{OK, Shell, St, Verdict, Word, ask};
use super::words::one_of;
use std::collections::HashSet;

/// One of those programs, judged by what it reads and writes. None: not one of them (or one to be judged further).
pub(super) fn reader(name: &str, args: &[Word], st: &St, deeper: &St) -> Option<Verdict> {
    if name == "find"
        && st.shell != Shell::Cmd
        && !args.iter().any(|a| crate::re!(r"^/[a-zA-Z]$").is_match(&a.text) && !a.quoted)
    {
        return Some(find(args, st, deeper));
    }
    if one_of("grep egrep fgrep rg ag ack findstr select-string sls", name) {
        return Some(grep(name, args, st));
    }
    if name == "sed" || name == "awk" || name == "gawk" {
        return Some(sed(name, args, st));
    }
    if name == "sort" || name == "uniq" {
        if let Some(out) = args.iter().position(|a| a.text == "-o" || a.text == "--output")
            && let Some(w) = args.get(out + 1)
            && let Some(v) = check_path(&w.text, Mode::Write, st)
        {
            return Some(v);
        }
    }
    if name == "tee" || name == "tee-object" {
        return Some(check_all(args, Mode::Write, st).unwrap_or(OK));
    }
    None
}

fn find(args: &[Word], st: &St, deeper: &St) -> Verdict {
    let at = args.iter().position(|a| {
        if !a.quoted { crate::re!(r"^(-|\(|!)").is_match(&a.text) } else { a.text == "(" || a.text == "!" }
    });
    let (paths, tests) = match at {
        Some(at) => (&args[..at], &args[at..]),
        None => (args, &args[..0]),
    };
    let changes =
        tests.iter().any(|a| crate::re!(r"^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$").is_match(&a.text));
    if let Some(bad) = check_all(paths, if changes { Mode::Write } else { Mode::Read }, st) {
        return bad;
    }
    let top = npath::resolve(&[&st.ctx.cwd]);
    if tests.iter().any(|a| a.text == "-delete")
        && !tests
            .iter()
            .any(|a| crate::re!(r"^-(i?name|i?path|i?regex|type|newer|mtime|size|empty)$").is_match(&a.text))
        && (paths.is_empty()
            || paths.iter().any(|p| npath::relative(&top, &to_path(&p.text, st).unwrap_or_default()).is_empty()))
    {
        return ask("It would delete everything in its copy of the project.");
    }
    let mut i = 0;
    while i < tests.len() {
        if crate::re!(r"^-(fprint0?|fprintf|fls)$").is_match(&tests[i].text)
            && let Some(w) = tests.get(i + 1)
            && let Some(v) = check_path(&w.text, Mode::Write, st)
        {
            return v;
        }
        if crate::re!(r"^-(exec|execdir|ok|okdir)$").is_match(&tests[i].text) {
            let end = tests.iter().enumerate().position(|(n, a)| n > i && (a.text == ";" || a.text == "+"));
            let v = judge_words(&tests[i + 1..end.unwrap_or(tests.len())], deeper);
            if v.asks() {
                return v;
            }
            let Some(end) = end else { break };
            i = end;
        }
        i += 1;
    }
    OK
}

fn grep(name: &str, args: &[Word], st: &St) -> Verdict {
    let valued = "-e -f -A -B -C -m --regexp --file --include --exclude --exclude-dir -g --glob -t -T --type --type-not -r --replace --max-count --context --after-context --before-context -d --max-depth -j --threads --color --colors --sort --sortr -pattern -context -include -exclude -encoding -M --max-columns";
    let mut skip = HashSet::new();
    let mut pattern = args.iter().any(|a| {
        crate::re!(r"(?i)^(-e|-f|--regexp|--file|-pattern)$").is_match(&crate::code::policy::ci(&a.text))
            || crate::re!(r"^--(regexp|file)=").is_match(&a.text)
    }) || (name == "findstr"
        && args.iter().any(|a| crate::re!(r"(?i)^//?c:").is_match(&crate::code::policy::ci(&a.text))));
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if !a.quoted && a.text.starts_with('-') {
            if (one_of(valued, &a.text) || one_of(valued, &a.text.to_lowercase())) && !(a.text == "-r" && name != "rg")
            {
                if !crate::re!(r"(?i)^(-f|--file|-path|-literalpath)$").is_match(&crate::code::policy::ci(&a.text)) {
                    skip.insert(i + 1);
                }
                i += 1;
            }
            i += 1;
            continue;
        }
        if name == "findstr" && !a.quoted && crate::re!(r"^//?[a-zA-Z]").is_match(&a.text) {
            i += 1;
            continue;
        }
        if !pattern {
            pattern = true;
            skip.insert(i);
        }
        i += 1;
    }
    check_args(args, Mode::Read, st, &Opts { skip, slash: name == "findstr", ..Default::default() }).unwrap_or(OK)
}
