// What a program is given: its switches, its other words, and every path among them (checked in paths.rs);
// what deleting may reach; a program's name as it's looked up.
use super::judge_text::judge_text;
use super::npath;
use super::paths::{Mode, check_path, inside, to_path};
use super::types::{Shell, St, Verdict, Word, ask, short70};
use super::words::one_of;
use std::collections::HashSet;

pub(super) fn lower(w: Option<&Word>) -> String {
    w.map_or(String::new(), |w| w.text.to_lowercase())
}
pub(super) fn is_flag(w: &Word) -> bool {
    !w.quoted && w.text.starts_with('-')
}
/// The words that aren't switches; after `valued` switches the next word is left out too.
pub(super) fn positionals<'w>(args: &'w [Word], valued: &str) -> Vec<&'w Word> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if is_flag(&args[i]) {
            if one_of(valued, &args[i].text.to_lowercase()) && !args[i].text.contains('=') {
                i += 1;
            }
            i += 1;
            continue;
        }
        out.push(&args[i]);
        i += 1;
    }
    out
}

#[derive(Default)]
pub(super) struct Opts {
    pub slash: bool,
    pub skip: HashSet<usize>,
    /// The last word that isn't a switch is written to.
    pub last_writes: bool,
}

/// Every path among a program's words. `skip`: words that are text (their places in `args`).
pub(super) fn check_args(args: &[Word], mode: Mode, st: &St, o: &Opts) -> Option<Verdict> {
    let last_at = if o.last_writes { args.iter().rposition(|a| !is_flag(a) && !a.block && !a.data) } else { None };
    for (i, a) in args.iter().enumerate() {
        if o.skip.contains(&i) || a.data {
            continue;
        }
        if a.block {
            if let Some(v) = block(a, st) {
                return Some(v);
            }
            continue;
        }
        let mut t = a.text.as_str();
        if t.is_empty() {
            continue;
        }
        // (Git Bash turns "/x" into a path, so there such a switch is written "//x".)
        if o.slash && !a.quoted && crate::re!(r"^//?[A-Za-z?]{1,14}(:.*)?$").is_match(t) {
            continue;
        }
        if crate::re!(r"(?i)^env:").is_match(&crate::code::policy::ci(t)) {
            return Some(ask("It would show this computer's environment, which can hold keys."));
        }
        if !a.quoted && t.starts_with('-') {
            if let Some(eq) = crate::re!(r"^--?[\w-]+[=:](.+)$").captures(t) {
                t = eq.get(1).map_or("", |m| m.as_str());
            } else if let Some(glued) = crate::re!(r"^-[A-Za-z]((?:[.~\\/]|[A-Za-z]:[\\/]).*)$").captures(t) {
                t = glued.get(1).map_or("", |m| m.as_str());
            } else {
                continue;
            }
        }
        let m = if Some(i) == last_at { Mode::Write } else { mode };
        if let Some(v) = check_path(t, m, st) {
            return Some(v);
        }
    }
    None
}
pub(super) fn check_all(args: &[Word], mode: Mode, st: &St) -> Option<Verdict> {
    check_args(args, mode, st, &Opts::default())
}

/// A PowerShell block given to a program ({ $_.Length -gt 100 }): a plain test or pick of what's piped through is
/// fine; anything more is read as the commands it is.
pub(super) fn block(w: &Word, st: &St) -> Option<Verdict> {
    let t = &w.text;
    let plain = crate::re!(concat!(r#"'[^']*'|"[^"$`]*"|[^"#, sp!(), r#"]+"#)).find_iter(t).all(|p| {
        let p = p.as_str();
        crate::re!(r"^\$_(\.\w+)*$").is_match(p)
            || crate::re!(r"(?i)^-(i|c)?(eq|ne|gt|lt|ge|le|like|notlike|match|notmatch|and|or|not|contains|notcontains|in|notin|is|isnot)$").is_match(&crate::code::policy::ci(p))
            || crate::re!(r"^'[^']*'$").is_match(p)
            || crate::re!(r#"^"[^"$`]*"$"#).is_match(p)
            || crate::re!(r"(?i)^\d+(\.\d+)?(kb|mb|gb)?$").is_match(&crate::code::policy::ci(p))
            || crate::re!(r"(?i)^\$(true|false|null)$").is_match(&crate::code::policy::ci(p))
    });
    if plain {
        return None;
    }
    let v = judge_text(t, &St { shell: Shell::Ps, ..st.deeper() });
    v.asks().then_some(v)
}

/// Deleting: not the copy as a whole, nor everything at its top.
pub(super) fn check_deletes<'w>(args: impl IntoIterator<Item = &'w Word>, st: &St) -> Option<Verdict> {
    let loose = st.ctx.loose();
    for a in args {
        if is_flag(a) || a.block {
            continue;
        }
        let Some(full) = to_path(&a.text, st) else { continue };
        let top = npath::resolve(&[&st.ctx.cwd]);
        let where_ = if loose { "the project's folder" } else { "its copy of the project" };
        if npath::relative(&top, &full).is_empty() {
            return Some(ask(if loose {
                "It would delete the whole folder of the project."
            } else {
                "It would delete its whole copy of the project."
            }));
        }
        if npath::relative(&top, &npath::dirname(&full)).is_empty()
            && crate::re!(r"^[.*?]*[*?][.*?]*$").is_match(&npath::basename(&full))
        {
            return Some(ask(format!("It would delete everything at the top of {where_}.")));
        }
        if npath::relative(&top, &full).to_lowercase() == ".git" {
            return Some(ask(if loose {
                "It would delete the project's history (.git)."
            } else {
                "It would delete the copy's own history (.git)."
            }));
        }
        // (Attended: the folder is the person's own, and a folder above one of the chat's folders takes that one with
        // it.)
        if loose
            && st.ctx.roots.iter().any(|r| {
                let r = npath::resolve(&[r]);
                !npath::relative(&full, &r).is_empty() && inside(&full, &r)
            })
        {
            return Some(ask(format!("It would delete a folder that holds the project: {}", short70(&full))));
        }
    }
    None
}

/// A program's name as it's looked up: without its folder and .exe, in small letters. `dir`: it was named with a path.
pub(super) fn program_of(w: &Word) -> (String, bool) {
    let t = w.text.as_str();
    let t = t.strip_prefix(['"', '\'']).unwrap_or(t);
    let t = t.strip_suffix(['"', '\'']).unwrap_or(t);
    let dir = t.contains(['\\', '/']);
    let base = if dir { t.rsplit(['\\', '/']).next().unwrap_or("") } else { t };
    let name = base.to_lowercase();
    let name = crate::re!(r"\.(exe|cmd|bat|com)$").replace(&name, "").into_owned();
    (name, dir)
}
/// The places in `args` right after one of these switches (their values are text, not paths).
pub(super) fn skip_values(args: &[Word], flags: &str) -> HashSet<usize> {
    let mut skip = HashSet::new();
    for (n, a) in args.iter().enumerate() {
        if !a.quoted && one_of(flags, &a.text.to_lowercase()) {
            skip.insert(n + 1);
        }
    }
    skip
}
