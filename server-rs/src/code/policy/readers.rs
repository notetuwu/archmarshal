// Programs that read files given by name, and whose other words are patterns or scripts rather than paths: find,
// grep and its like, sed and awk, sort and uniq, tee.
use super::args::{Opts, check_all, check_args};
use super::judge_text::judge_words;
use super::npath;
use super::paths::{Mode, check_path, to_path};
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

fn in_place(a: &Word) -> bool {
    !a.quoted
        && crate::re!(r"^(-[a-zA-Z]*i|--in-place)").is_match(&a.text)
        && !crate::re!(r"^-(e|n|E|r|s|z|u)+$").is_match(&a.text)
}

fn sed(name: &str, args: &[Word], st: &St) -> Verdict {
    let is_sed = name == "sed";
    let mut skip = HashSet::new();
    let (mut script, mut has) = (String::new(), false);
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if !a.quoted && a.text.starts_with('-') {
            let valued = if is_sed {
                a.text == "-e" || a.text == "--expression"
            } else {
                one_of("-v -F --assign --field-separator", &a.text)
            };
            if valued {
                if is_sed {
                    script.push('\n');
                    script.push_str(args.get(i + 1).map_or("", |w| w.text.as_str()));
                    has = true;
                }
                i += 1;
                skip.insert(i);
            } else if a.text == "-f" || a.text == "--file" {
                has = true;
                i += 1;
            }
            i += 1;
            continue;
        }
        if !has {
            has = true;
            script.push('\n');
            script.push_str(&a.text);
            skip.insert(i);
        }
        i += 1;
    }
    if is_sed
        && (crate::re!(concat!(
            r"(^|[\n;{}])[",
            sp!(),
            r"]*(\d+|\$|/[^/\n]*/)?(,(\d+|\$|/[^/\n]*/))?[",
            sp!(),
            r"]*[ewWrR][",
            sp!(),
            r"]"
        ))
        .is_match(&script)
            || sed_runs(&script))
    {
        return ask("Its sed script runs a command or writes a file by itself, which can't be checked.");
    }
    if !is_sed
        && crate::re!(concat!(
            r#"system["#,
            sp!(),
            r#"]*\(|\|&?["#,
            sp!(),
            r#"]*getline|\|["#,
            sp!(),
            r#"]*"|"["#,
            sp!(),
            r#"]*\||print[^;}\n]*>>?["#,
            sp!(),
            r#"]*["/\w]|\bENVIRON\b"#
        ))
        .is_match(&script)
    {
        return ask("Its awk program runs a command or writes a file by itself, which can't be checked.");
    }
    let mode = if is_sed && args.iter().any(in_place) { Mode::Write } else { Mode::Read };
    check_args(args, mode, st, &Opts { skip, ..Default::default() }).unwrap_or(OK)
}

/// /s([^\w\s]).*\1.*\1[gpiImM\d]*[ew]/.test(script): a substitution with the e or w flag. Worked out in one pass
/// over each line, as the pattern's own backtracking could take hours on a long script.
fn sed_runs(script: &str) -> bool {
    let space = |c: char| (c as u32) < 0x10000 && super::parse::space(c as u16);
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    for line in script.split(['\n', '\r', '\u{2028}', '\u{2029}']) {
        let c: Vec<char> = line.chars().collect();
        let mut at: std::collections::HashMap<char, Vec<usize>> = Default::default();
        for (n, &x) in c.iter().enumerate() {
            // (JavaScript reads a character beyond the first 65536 as two halves: such a delimiter never closes.)
            if !word(x) && !space(x) && (x as u32) < 0x10000 {
                at.entry(x).or_default().push(n);
            }
        }
        // (A closing delimiter followed by flags, then e or w.)
        let good = |r: usize| {
            let mut k = r + 1;
            while c.get(k).is_some_and(|&f| "gpiImM".contains(f) || f.is_ascii_digit()) {
                k += 1;
            }
            matches!(c.get(k), Some('e' | 'w'))
        };
        for d in at.values() {
            let mut later = vec![false; d.len() + 1];
            for j in (0..d.len()).rev() {
                later[j] = later[j + 1] || good(d[j]);
            }
            if (0..d.len()).any(|j| d[j] > 0 && c[d[j] - 1] == 's' && j + 2 < d.len() && later[j + 2]) {
                return true;
            }
        }
    }
    false
}
