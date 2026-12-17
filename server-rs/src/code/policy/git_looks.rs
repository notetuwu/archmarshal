// Plan mode's reading of git (plan.rs): its looks (status, log, diff, show, blame, branch and tag lists…) run, what
// changes the repository or reaches a server is refused.
use super::args::{lower, positionals};
use super::types::{Verdict, Word, changes, unsure};
use super::words::{GIT_NET, GIT_READ, GIT_WRITE, one_of};
use regex::Regex;

fn has(rest: &[Word], re: &Regex) -> bool {
    rest.iter().any(|a| !a.quoted && re.is_match(&a.text))
}

/// Plan mode: git's looks (status, log, diff, show, blame, branch and tag lists…). None: it only reads.
pub(super) fn git_looks(args: &[Word]) -> Option<Verdict> {
    let mut i = 0;
    while i < args.len() {
        let t = args[i].text.as_str();
        if !t.starts_with('-') || args[i].quoted {
            break;
        }
        if one_of("-c -C --git-dir --work-tree --namespace", t) {
            i += 1;
        }
        i += 1;
    }
    let sub = lower(args.get(i));
    let rest = args.get(i + 1..).unwrap_or(&[]);
    let words = positionals(rest, "");
    let first = lower(words.first().copied());
    let has = |re: &Regex| has(rest, re);
    if sub.is_empty() {
        return None;
    }
    let sub = sub.as_str();
    let no = || Some(changes(&format!("git {sub} changes the repository or the work in it")));
    let lists = || has(crate::re!(r"^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)$"));
    if GIT_NET.contains(sub) {
        return Some(changes(&format!("git {sub} reaches a server")));
    }
    if sub == "reflog" {
        return if first.is_empty() || first == "show" || !one_of("expire delete", &first) { None } else { no() };
    }
    if sub == "help" {
        return has(crate::re!(r"^(-w|--web|-m|--man|-i|--info)$")).then(|| changes("git help opens a window"));
    }
    if GIT_READ.contains(sub) {
        return has(crate::re!(r"^--output(=|$)")).then(|| changes(&format!("git {sub} --output writes a file")));
    }
    if sub == "branch" {
        let bad = has(crate::re!(
            r"^(-[a-zA-Z]*[dDmMcCfu]|--delete|--move|--copy|--force|--set-upstream-to|--unset-upstream|--edit-description|--track|--no-track)"
        ));
        return if bad || (!words.is_empty() && !lists()) { no() } else { None };
    }
    if sub == "tag" {
        let bad = has(crate::re!(r"^(-[a-zA-Z]*[dfasmFu]|--delete|--force|--annotate|--sign|--message|--file)"));
        return if bad || (!words.is_empty() && !lists()) { no() } else { None };
    }
    if sub == "remote" {
        return if first.is_empty() || first == "-v" || first == "--verbose" || first == "get-url" {
            None
        } else {
            no()
        };
    }
    if sub == "stash" {
        return if first == "list" || first == "show" { None } else { no() };
    }
    if sub == "config" {
        let gets = has(crate::re!(r"^(--get|--get-all|--get-regexp|--list|-l|--show-origin|--show-scope)$"))
            || first == "get"
            || first == "list";
        let sets =
            has(crate::re!(r"^(--add|--unset|--unset-all|--replace-all|--edit|-e|--rename-section|--remove-section)$"));
        return if gets && !sets { None } else { no() };
    }
    if sub == "worktree" {
        return if first == "list" { None } else { no() };
    }
    if sub == "submodule" {
        return if first.is_empty() || first == "status" || first == "summary" { None } else { no() };
    }
    if sub == "notes" {
        return if first == "list" || first == "show" { None } else { no() };
    }
    if sub == "symbolic-ref" {
        return if words.len() <= 1 && !has(crate::re!(r"^(-d|--delete)$")) { None } else { no() };
    }
    if sub == "stripspace" || sub == "check-ref-format" || sub == "hash-object" {
        return if has(crate::re!(r"^-w$")) { no() } else { None };
    }
    if GIT_WRITE.contains(sub) { no() } else { Some(unsure(&format!("\"git {sub}\" isn't known to only read"))) }
}
