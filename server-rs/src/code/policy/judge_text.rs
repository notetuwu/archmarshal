// A whole command line, read part by part (part.rs) with the folder it is in kept track of, and words that came
// out of a wrapper judged as the program they are.
use super::parse::parse;
use super::part::{Cd, part};
use super::types::{OK, Seg, Shell, St, Verdict, Word, ask};
use std::cell::RefCell;
use std::rc::Rc;

/// Words that came out of a wrapper (env X=1 npm test; find -exec …): the program they are.
pub(super) fn judge_words(words: &[Word], st: &St) -> Verdict {
    if words.is_empty() {
        return OK;
    }
    if st.depth > 6 {
        return ask("It wraps commands in commands too deeply to check.");
    }
    part(&Seg { words: words.to_vec(), ..Default::default() }, st).0
}

/// A whole command line, in one shell's way of writing. Keeps track of the folder it is in (cd), so what comes after
/// a change of folder is placed where it would really run; where that isn't certain (cd x; … runs on even when the
/// cd failed), every folder it could be in has to pass.
pub(super) fn judge_text(src: &str, st: &St) -> Verdict {
    if st.depth > 6 {
        return ask("It wraps commands in commands too deeply to check.");
    }
    if crate::base::js::len(src) > 30_000 {
        return ask("It is too long to check.");
    }
    let owned;
    let src = if st.shell == Shell::Bash {
        // (How the harness itself has a model write a commit's message: "$(cat <<'EOF' … EOF)". The text is taken as
        // it is, nothing in it is run.)
        let text = cat_heredocs(src);
        // (Counting: "for i in $(seq 1 30)". Only numbers come out of it.)
        owned = crate::re!(concat!(r"\$\([", sp!(), r"]*seq([", sp!(), r"]+\d+){1,3}[", sp!(), r"]*\)"))
            .replace_all(&text, "1")
            .into_owned();
        owned.as_str()
    } else {
        src
    };
    let segs = match parse(src, st.shell, st.ctx.loose()) {
        Ok(s) => s,
        Err(why) => return ask(why),
    };
    let st =
        St { nums: Some(st.nums.clone().unwrap_or_else(|| Rc::new(RefCell::new(Default::default())))), ..st.clone() };
    let mut cwds = vec![st.cwd.clone()];
    let mut seen = cwds.clone();
    let add = |all: &mut Vec<String>, c: &String| {
        if !all.contains(c) {
            all.push(c.clone());
        }
    };
    for (n, seg) in segs.iter().enumerate() {
        if let Some(h) = &seg.heredoc
            && !h.quoted
            && (h.body.contains("$(") || h.body.contains('`'))
        {
            return ask("It runs a command inside a text block ($(…) or backticks), which can't be checked.");
        }
        if matches!(seg.before, "(" | ")" | "||" | "&") {
            cwds = seen.clone();
        }
        let mut to: Vec<String> = Vec::new();
        let (mut moved, mut back) = (false, false);
        for cwd in &cwds {
            let (v, cd) = part(seg, &St { cwd: cwd.clone(), ..st.clone() });
            if v.asks() {
                return v;
            }
            match cd {
                Cd::Back => back = true,
                Cd::To(c) => {
                    moved = true;
                    to.push(c);
                }
                Cd::Stay => {}
            }
        }
        if back {
            cwds = seen.clone();
        } else if moved {
            let sure = segs.get(n + 1).is_some_and(|s| s.before == "&&");
            let mut next = Vec::new();
            for c in if sure { to.iter().collect::<Vec<_>>() } else { cwds.iter().chain(&to).collect() } {
                add(&mut next, c);
            }
            cwds = next;
            for c in &to {
                add(&mut seen, c);
            }
        }
        if cwds.len() > 12 {
            return ask("It changes folder too often to follow.");
        }
    }
    OK
}

/// /\$\(\s*cat\s*<<-?\s*(['"])([A-Za-z_]\w*)\1[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*\2[ \t]*\r?\n?[ \t]*\)/g → "TEXT".
fn cat_heredocs(src: &str) -> String {
    if !src.contains("$(") {
        return src.to_string();
    }
    let c: Vec<char> = src.chars().collect();
    let mut out = String::with_capacity(src.len());
    let mut p = 0;
    while p < c.len() {
        match cat_at(&c, p) {
            Some(end) => {
                out.push_str("TEXT");
                p = end;
            }
            None => {
                out.push(c[p]);
                p += 1;
            }
        }
    }
    out
}

fn js_space(c: char) -> bool {
    (c as u32) < 0x10000 && super::parse::space(c as u16)
}

/// Where a "$(cat <<'EOF' … EOF)" that starts at `p` ends.
fn cat_at(c: &[char], p: usize) -> Option<usize> {
    let at = |i: usize| c.get(i).copied();
    let word = |i: usize, w: &str| w.chars().enumerate().all(|(n, x)| at(i + n) == Some(x));
    let spaces = |mut i: usize| {
        while at(i).is_some_and(js_space) {
            i += 1;
        }
        i
    };
    let blanks = |mut i: usize| {
        while matches!(at(i), Some(' ' | '\t')) {
            i += 1;
        }
        i
    };
    let newline = |i: usize| match (at(i), at(i + 1)) {
        (Some('\r'), Some('\n')) => Some(i + 2),
        (Some('\n'), _) => Some(i + 1),
        _ => None,
    };
    if !word(p, "$(") {
        return None;
    }
    let mut i = spaces(p + 2);
    if !word(i, "cat") {
        return None;
    }
    i = spaces(i + 3);
    if !word(i, "<<") {
        return None;
    }
    i += 2;
    if at(i) == Some('-') {
        i += 1;
    }
    i = spaces(i);
    let q = at(i).filter(|q| *q == '\'' || *q == '"')?;
    i += 1;
    let s = i;
    if !at(i).is_some_and(|x| x.is_ascii_alphabetic() || x == '_') {
        return None;
    }
    while at(i).is_some_and(|x| x.is_ascii_alphanumeric() || x == '_') {
        i += 1;
    }
    let id: Vec<char> = c[s..i].to_vec();
    if at(i) != Some(q) {
        return None;
    }
    let body = newline(blanks(i + 1))?;
    // (The shortest text after which the closing line comes.)
    for k in body..c.len() {
        let Some(mut j) = newline(k) else { continue };
        j = blanks(j);
        if !id.iter().enumerate().all(|(n, x)| at(j + n) == Some(*x)) {
            continue;
        }
        j = blanks(j + id.len());
        if at(j) == Some('\r') {
            j += 1;
        }
        if at(j) == Some('\n') {
            j += 1;
        }
        j = blanks(j);
        if at(j) == Some(')') {
            return Some(j + 1);
        }
    }
    None
}
