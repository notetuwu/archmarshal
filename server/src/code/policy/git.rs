// Git: what stays on this computer and in this copy goes; what reaches a server, throws away work or rewrites
// history is asked. Plan mode's reading of git is in git_looks.rs.
use super::args::{Opts, check_all, check_args, lower, positionals};
use super::judge_text::judge_words;
use super::paths::Mode;
use super::types::{OK, St, Verdict, Word, ask, short};
use super::words::{GIT_NET, GIT_READ, GIT_TEXT, GIT_WRITE, git_keys, one_of};
use regex::Regex;
use std::collections::HashSet;

fn has(rest: &[Word], re: &Regex) -> bool {
    rest.iter().any(|a| !a.quoted && re.is_match(&a.text))
}

pub(super) fn git(args: &[Word], st: &St) -> Verdict {
    let mut i = 0;
    let mut pre: Vec<Word> = Vec::new();
    while i < args.len() {
        let t = args[i].text.as_str();
        if !t.starts_with('-') || args[i].quoted {
            break;
        }
        if t == "-c" {
            i += 1;
            let kv = args.get(i).map_or("", |a| a.text.as_str());
            if git_keys(kv) {
                return ask(format!(
                    "It sets a git option that can run a program or reach a server ({}).",
                    short(kv, 40)
                ));
            }
        } else if one_of("-C --git-dir --work-tree --namespace", t) {
            if let Some(w) = args.get(i + 1) {
                pre.push(w.clone());
                i += 1;
            }
        } else if crate::re!(r"^--(git-dir|work-tree)=").is_match(t) {
            pre.push(args[i].with_text(t.split_once('=').map_or("", |(_, v)| v)));
        } else if t.starts_with("--exec-path") && t.contains('=') {
            return ask("It points git at other programs.");
        }
        i += 1;
    }
    let sub = lower(args.get(i));
    let rest = args.get(i + 1..).unwrap_or(&[]);
    let words = positionals(rest, "");
    let first = lower(words.first().copied());
    if sub.is_empty() {
        return OK;
    }
    let sub = sub.as_str();
    let loose = st.ctx.loose();
    let has = |re: &Regex| has(rest, re);
    // (Attended: fetching is reading; sending is asked.)
    let fetches = loose && one_of("fetch pull clone ls-remote", sub);
    if GIT_NET.contains(sub) && !fetches {
        return ask(if sub == "push" {
            let force = has(crate::re!(r"^(-f|--force|--force-with-lease|--mirror|--delete|-d)"));
            format!(
                "It sends the work to a server (git push{}).",
                if force { ", and overwrites or deletes what's there" } else { "" }
            )
        } else {
            format!("It reaches a server (git {sub}): nothing leaves this computer without your OK.")
        });
    }
    if loose {
        // What throws away work that isn't committed, in a folder the person works in too.
        let all = words.iter().any(|w| crate::re!(r"^(\.|\*|:/|\./)$").is_match(&w.text));
        if sub == "reset" && has(crate::re!(r"^--(hard|merge|keep)$")) {
            return ask("It throws away the changes that aren't committed (git reset --hard).");
        }
        if sub == "clean" && !has(crate::re!(r"^(-n|--dry-run)$")) && !has(crate::re!(r"^-[a-zA-Z]*n")) {
            return ask("It deletes the files git doesn't know yet (git clean).");
        }
        if (sub == "checkout" || sub == "restore")
            && (all || has(crate::re!(r"^(-f|--force)$")))
            && !(sub == "restore" && has(crate::re!(r"^(--staged|-S)$")) && !has(crate::re!(r"^(--worktree|-W)$")))
        {
            return ask(format!(
                "It throws away the changes that aren't committed (git {sub} {}).",
                if all { "." } else { "--force" }
            ));
        }
        if sub == "switch" && has(crate::re!(r"^(-f|--force|--discard-changes)$")) {
            return ask("It throws away the changes that aren't committed (git switch --force).");
        }
        if sub == "stash" && first == "clear" {
            return ask("It throws away all stashed work.");
        }
        if sub == "branch" && has(crate::re!(r"^(-D|-[a-zA-Z]*f|--force)$")) {
            return ask("It deletes or moves a branch by force, with what's only on it.");
        }
        if sub == "worktree" && one_of("remove prune move", &first) {
            return ask("It removes or moves a copy of the project (git worktree).");
        }
        if sub == "filter-branch"
            || sub == "gc"
            || sub == "prune"
            || (sub == "reflog" && (first == "expire" || first == "delete"))
            || (sub == "update-ref" && has(crate::re!(r"^-d$")))
        {
            return ask("It rewrites or throws away history.");
        }
    }
    let read = GIT_READ.contains(sub) || (fetches && sub == "ls-remote");
    if fetches {
        return check_all(&pre, Mode::Read, st).or_else(|| check_all(rest, Mode::Write, st)).unwrap_or(OK);
    }
    if !read && !GIT_WRITE.contains(sub) {
        return ask(format!("\"git {sub}\" isn't a git command this mode knows, so it asks first."));
    }
    if sub == "remote" && !words.is_empty() && first != "get-url" && !(loose && (first == "show" || first == "-v")) {
        return ask("It changes or asks the servers this project is tied to (git remote).");
    }
    if sub == "submodule"
        && first != "status"
        && !first.is_empty()
        && !(loose && one_of("update init sync summary", &first))
    {
        return ask("It fetches or changes other repositories (git submodule).");
    }
    if sub == "config" {
        if has(crate::re!(r"^--(global|system|file|edit)$|^-e$|^-f$")) {
            return ask("It changes git's settings for the whole computer.");
        }
        if let Some(w) = words.iter().find(|w| git_keys(&w.text)) {
            return ask(format!(
                "It sets a git option that can run a program or reach a server ({}).",
                short(&w.text, 40)
            ));
        }
        return OK;
    }
    // (The copy shares its history with the project itself: what's there besides its own work is the person's.)
    if !loose && sub == "branch" && has(crate::re!(r"^(-[dDmMfc]+|--delete|--move|--force|--copy)$")) {
        return ask("It deletes, moves or renames a branch, and the project's own branches are shared with this copy.");
    }
    if sub == "tag" && has(crate::re!(r"^(-d|--delete|-f|--force)$")) {
        return ask("It deletes or moves a tag of the project.");
    }
    if !loose && sub == "stash" && (first == "clear" || first == "drop") {
        return ask("It throws away stashed work, and the stash is shared with the project itself.");
    }
    if !loose && sub == "worktree" && first != "list" {
        return ask("It adds or removes copies of the project (git worktree).");
    }
    if sub == "reflog" && (first == "expire" || first == "delete") {
        return ask("It throws away history the project shares with this copy.");
    }
    if sub == "symbolic-ref" && words.len() > 1 {
        return ask("It moves what a branch name points at.");
    }
    if sub == "bisect" && first == "run" {
        let after: Vec<Word> = words[1..].iter().map(|w| (*w).clone()).collect();
        return judge_words(&after, st);
    }
    if (sub == "rebase" || sub == "am") && has(crate::re!(r"^(-x|--exec)")) {
        return ask("It runs a command at every step of a rebase, which can't be checked.");
    }
    let mut skip = HashSet::new();
    for (n, a) in rest.iter().enumerate() {
        if !a.quoted && GIT_TEXT.contains(a.text.as_str()) {
            skip.insert(n + 1);
        }
    }
    if one_of("grep log commit tag stash", sub) {
        for (n, a) in rest.iter().enumerate() {
            if a.quoted && a.text.chars().any(|c| (c as u32) < 0x10000 && super::parse::space(c as u16)) {
                skip.insert(n);
            }
        }
    }
    let mode = if read { Mode::Read } else { Mode::Write };
    check_all(&pre, mode, st).or_else(|| check_args(rest, mode, st, &Opts { skip, ..Default::default() })).unwrap_or(OK)
}
