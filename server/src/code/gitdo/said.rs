// What git said, in plain words: why a doing failed (a known reason, or git's own words shortened).
use super::run::{Ran, bad};
use crate::base::*;

/// Files named in what git said (a list indented under "would be overwritten"), for saying which.
fn named_in(said: &str, after: &regex::Regex) -> Vec<String> {
    let Some(m) = after.find(said) else { return vec![] };
    let mut list = vec![];
    for line in said[m.end()..].split('\n').skip(1) {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if !re!(r"^\s+\S").is_match(line) {
            break;
        }
        list.push(js::trim(line).to_string());
    }
    list
}
pub fn some(list: &[String]) -> String {
    if list.len() > 4 { format!("{} and {} more", list[..4].join(", "), list.len() - 4) } else { list.join(", ") }
}

/// Why git didn't do it, in plain words where the reason is a known one; else what git (or a hook) said itself.
pub fn why(r: &Ran, doing: &str) -> Fail {
    let said = format!("{}\n{}", r.err, r.out);
    let said = said.as_str();
    if r.missing {
        return bad(400, "Git isn't installed on this computer (or isn't on the PATH).");
    }
    if r.late {
        return bad(
            400,
            format!(
                "{doing} took too long and was stopped. If it was waiting to be signed in, sign in to the remote once in a terminal (for example with git fetch), then try again."
            ),
        );
    }
    if re!(r"(?i)terminal prompts disabled|could not read (Username|Password)|Authentication failed|cannot prompt|GCM_INTERACTIVE|Permission denied \(publickey|Host key verification failed|passphrase|denied to |returned error: 40[13]").is_match(said) {
        return bad(
            400,
            format!(
                "{doing} needs you to be signed in to the remote, and git can't ask for that here. Sign in once outside the app (in a terminal: git fetch, or with your Git Credential Manager), then try again. Git says: {}",
                tail(said)
            ),
        );
    }
    if re!(r"(?i)Could not resolve host|unable to access|Could not read from remote repository|Connection (timed out|refused)|does not appear to be a git repository|repository .* not found").is_match(said) {
        return bad(400, format!("{doing} couldn't reach the remote. Git says: {}", tail(said)));
    }
    if re!(r"(?i)tell me who you are|empty ident|unable to auto-detect email").is_match(said) {
        return bad(
            400,
            "Git doesn't know who you are yet. In a terminal: git config --global user.name \"Your name\", then git config --global user.email you@example.com. Then try again.",
        );
    }
    if re!(r"index\.lock").is_match(said) {
        return bad(
            400,
            "Git is busy in this repository (another git is at work, or one was cut off and left .git/index.lock). Try again in a moment.",
        );
    }
    if re!(r"(?i)\[rejected\].*\((fetch first|non-fast-forward)\)|Updates were rejected").is_match(said) {
        return bad(
            409,
            "The remote has commits this branch doesn't have yet, so pushing was refused (nothing is ever forced from here). Pull or Sync first, then push.",
        );
    }
    let over = named_in(said, re!(r"(?i)Your local changes to the following files would be overwritten by \w+:"));
    if !over.is_empty() {
        return bad(
            409,
            format!(
                "{doing} would overwrite changes you haven't committed, in {}. Commit them or stash them first (the ⋯ menu has Stash), then try again.",
                some(&over)
            ),
        );
    }
    let lost =
        named_in(said, re!(r"(?i)The following untracked working tree files would be (overwritten|removed) by \w+:"));
    if !lost.is_empty() {
        return bad(
            409,
            format!(
                "{doing} would overwrite files git doesn't track yet: {}. Move them away, or commit them, then try again.",
                some(&lost)
            ),
        );
    }
    let conflicts: Vec<String> = re!(
        r"(?mR)CONFLICT \([^)]*\): .*?(?:Merge conflict in |deleted in \S+ and modified in \S+\. Version \S+ of )(.+?)(?: left in tree\.)?$"
    )
    .captures_iter(said)
    .map(|m| js::trim(&m[1]).to_string())
    .collect();
    if !conflicts.is_empty() || re!(r"(?i)Automatic merge failed|fix conflicts").is_match(said) {
        let r#in = if conflicts.is_empty() { String::new() } else { format!(" in {}", some(&conflicts)) };
        return bad(
            409,
            format!(
                "{doing} stopped at conflicts{in}. Settle each file (they're under Merge changes), stage it, then commit. Or abort it from the ⋯ menu.",
                in = r#in
            ),
        );
    }
    if re!(r"(?i)not a git repository").is_match(said) {
        return bad(400, "This folder isn't a git repository.");
    }
    let text = tail(said);
    bad(
        400,
        if text.is_empty() {
            format!("{doing} didn't work, and git didn't say why.")
        } else {
            format!("{doing} didn't work. Git says: {text}")
        },
    )
}
/// What git said, without its notes about line endings and its hints, shortened from the front when long.
fn tail(said: &str) -> String {
    let kept: Vec<&str> = said
        .split('\n')
        .filter(|l| !re!(r"^warning: .*\b(LF|CRLF) will be replaced\b").is_match(l) && !l.starts_with("hint:"))
        .collect();
    let text = js::trim(&kept.join("\n")).to_string();
    if js::len(&text) > 700 { format!("…{}", js::from(&text, -700)) } else { text }
}
