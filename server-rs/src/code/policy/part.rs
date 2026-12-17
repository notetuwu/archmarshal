// One part of a command (what stands between && ; |): commands inside it, variables, redirects, the shell's own
// words and loops. What it then runs is judged in command.rs.
use super::command::command;
use super::judge_text::judge_text;
use super::paths::{Mode, check_path, home_of, is_private, secret_name, temp_of, to_path};
use super::types::{OK, Seg, Shell, St, Verdict, Word, ask, changes, short, short70};
use super::words::{KEYWORDS, harmless};

/// Where a part leaves the folder it runs in.
pub(super) enum Cd {
    /// Where it was.
    Stay,
    /// Back where it was before (popd), or somewhere that can't be told: any folder it has been in.
    Back,
    To(String),
}

/// A variable of a word whose value isn't known here.
pub(super) fn stray(w: &Word, st: &St) -> Option<String> {
    w.vars.iter().find(|v| !harmless(st.shell, v) && !st.num(v)).cloned()
}

/// The folders a variable names for certain: where it is, the person's own folder, the one for temporary files.
fn known(v: &str, st: &St) -> Option<String> {
    if v.eq_ignore_ascii_case("pwd") {
        Some(st.cwd.clone())
    } else if crate::re!(r"(?i)^(env:)?(home|userprofile)$").is_match(&crate::code::policy::ci(v)) {
        Some(home_of(st.ctx))
    } else if crate::re!(r"(?i)^(env:)?(tmpdir|temp|tmp)$").is_match(&crate::code::policy::ci(v)) {
        Some(temp_of(st.ctx))
    } else {
        None
    }
}

/// text.replace(/\$NAME(?![\w:])/g, to)
fn put_for(text: &str, name: &str, to: &str) -> String {
    let pat = format!("${name}");
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(&pat) {
        let after = &rest[at + pat.len()..];
        let ends = !after.chars().next().is_some_and(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':');
        out.push_str(&rest[..at]);
        if ends {
            out.push_str(to);
        } else {
            out.push_str(&pat);
        }
        rest = after;
    }
    out.push_str(rest);
    out
}

fn fill(w: &Word, st: &St) -> Word {
    if !w.vars.iter().any(|v| known(v, st).is_some()) {
        return w.clone();
    }
    let mut text = w.text.clone();
    for v in &w.vars {
        if let Some(to) = known(v, st) {
            let mark = if st.shell == Shell::Cmd { format!("%{v}%") } else { format!("${{{v}}}") };
            text = text.split(mark.as_str()).collect::<Vec<_>>().join(&to);
            let name: String = v.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == ':').collect();
            text = put_for(&text, &name, &to);
        }
    }
    let vars = w.vars.iter().filter(|v| v.eq_ignore_ascii_case("pwd") || known(v, st).is_none()).cloned().collect();
    Word { text, vars, ..w.clone() }
}

fn ps_word(w: &Word, re: &regex::Regex) -> bool {
    !w.quoted && re.is_match(&crate::code::policy::ci(&w.text))
}

/// One part of a command (what stands between && ; |), and where it leaves the folder.
pub(super) fn part(seg: &Seg, st: &St) -> (Verdict, Cd) {
    let none = |v: Verdict| (v, Cd::Stay);
    // (Attended.) A command inside the command is judged as the command it is; and nothing may show a setting that by
    // its name holds a key, or name a place where keys are kept through a variable.
    if st.ctx.loose() {
        for w in seg.words.iter().chain(seg.redirects.iter().map(|r| &r.target)) {
            for sub in &w.subs {
                let v = judge_text(sub, &st.deeper());
                if v.asks() {
                    return none(v);
                }
            }
            if let Some(secret) = w.vars.iter().find(|v| secret_name(v) && !harmless(st.shell, v)) {
                return none(ask(format!(
                    "It uses a setting of this computer that by its name holds a key (${secret})."
                )));
            }
            if !w.vars.is_empty() && !w.block && is_private(&w.text) {
                return none(ask(format!("It names a place where keys and sign-ins are kept: {}", short70(&w.text))));
            }
        }
    }
    for r in &seg.redirects {
        if r.op == "<<<" {
            continue;
        }
        let target = fill(&r.target, st);
        let null = target.vars.iter().any(|x| x.eq_ignore_ascii_case("null"));
        // (Plan mode: output goes to the screen or nowhere, never into a file.)
        if st.ctx.read_only && r.op != "<" && !null && to_path(&target.text, st).is_some() {
            return none(changes(&format!("it writes its output into a file ({})", short(&target.text, 50))));
        }
        if let Some(v) = stray(&target, st)
            && !v.eq_ignore_ascii_case("null")
        {
            return none(ask(format!("It writes to a place named by a variable (${v}), which can't be checked.")));
        }
        if null {
            continue;
        }
        if let Some(bad) = check_path(&target.text, if r.op == "<" { Mode::Read } else { Mode::Write }, st) {
            return none(bad);
        }
    }
    let mut words: Vec<Word> = seg.words.iter().map(|w| fill(w, st)).collect();
    let mut skip = 0;
    while words.get(skip).is_some_and(|w| !w.quoted && !w.block && KEYWORDS.contains(w.text.as_str())) {
        skip += 1;
    }
    // (PowerShell's if (…) { … } else { … }: the blocks are commands.)
    if st.shell == Shell::Ps {
        let re = crate::re!(r"(?i)^(if|elseif|else|try|catch|finally|while|do)$");
        while words.get(skip).is_some_and(|w| ps_word(w, re)) {
            skip += 1;
        }
    }
    words.drain(..skip);
    if words.is_empty() {
        return none(OK);
    }
    let ps_else = crate::re!(r"(?i)^(else|elseif|catch|finally)$");
    if words.iter().all(|w| w.block || (st.shell == Shell::Ps && ps_else.is_match(&crate::code::policy::ci(&w.text)))) {
        for w in words.iter().filter(|w| w.block) {
            let v = judge_text(&w.text, &St { shell: Shell::Ps, ..st.deeper() });
            if v.asks() {
                return none(v);
            }
        }
        return none(OK);
    }
    let text = |n: usize| words.get(n).map_or("", |w| w.text.as_str());
    // A loop over numbers or plain words (for i in 1 2 3; do …; done): what it runs is judged as the parts that
    // follow. Its counter is harmless when it only ever holds a number.
    if st.shell == Shell::Bash
        && !words[0].quoted
        && text(0) == "for"
        && text(2) == "in"
        && crate::re!(r"^[A-Za-z_]\w*$").is_match(text(1))
        && (st.ctx.loose() || !words.iter().skip(3).any(|w| stray(w, st).is_some()))
    {
        if words.iter().skip(3).all(|w| crate::re!(r"^\d+$|^\{\d+\.\.\d+\}$").is_match(&w.text)) {
            st.add_num(text(1));
        }
        return none(OK);
    }
    if st.shell == Shell::Ps && !words[0].quoted {
        // (for ($i = 0; $i -lt 30; $i++) { … }: the pieces in the brackets come as parts of their own.)
        if crate::re!(r"(?i)^(for|while)$").is_match(&crate::code::policy::ci(text(0))) && words.len() == 1 {
            return none(OK);
        }
        if let Some(count) = crate::re!(r"^\$([A-Za-z_]\w*)(\+\+|--|=\d+)?$").captures(text(0)) {
            let name = &count[1];
            let digits = |n: usize| crate::re!(r"^\d+$").is_match(text(n));
            if !harmless(Shell::Ps, name)
                && !name.to_lowercase().starts_with("env:")
                && (if count.get(2).is_some() {
                    words.len() == 1
                } else {
                    (text(1) == "=" && digits(2) && words.len() == 3)
                        || ((text(1) == "+=" || text(1) == "-=") && digits(2))
                })
            {
                st.add_num(name);
                return none(OK);
            }
        }
        if crate::re!(r"^\d+\.\.\d+$").is_match(text(0)) && words.len() == 1 {
            return none(OK);
        }
    }
    let looped = if st.shell == Shell::Ps {
        crate::re!(r"(?i)^(for|foreach|switch|function|filter)$").is_match(&crate::code::policy::ci(text(0)))
            && !words.iter().skip(1).any(|w| w.block)
    } else {
        crate::re!(r"^(for|case|function|select)$").is_match(text(0))
    };
    if !words[0].quoted && looped {
        return none(ask("It has a loop or a function of its own, which can't be checked."));
    }
    command(seg, words, st)
}
