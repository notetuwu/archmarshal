// sed and awk: the files they read and change, and whether their script runs or writes something.
use super::args::{Opts, check_all, check_args};
use super::judge_text::judge_words;
use super::npath;
use super::paths::{Mode, check_path, to_path};
use super::types::{OK, Shell, St, Verdict, Word, ask};
use super::words::one_of;
use std::collections::HashSet;

fn in_place(a: &Word) -> bool {
    !a.quoted
        && crate::re!(r"^(-[a-zA-Z]*i|--in-place)").is_match(&a.text)
        && !crate::re!(r"^-(e|n|E|r|s|z|u)+$").is_match(&a.text)
}

pub(super) fn sed(name: &str, args: &[Word], st: &St) -> Verdict {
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
