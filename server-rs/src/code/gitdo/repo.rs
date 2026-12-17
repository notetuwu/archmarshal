// Where a folder lies in its repository, and what the repository is in the middle of (a merge, a rebase, …).
use super::run::{G, bad, git, is_bad};
use super::said::why;
use crate::base::*;
use std::path::Path;

pub struct Repo {
    pub prefix: String,
    pub git_dir: String,
}
/// Where the folder lies in its repository ("" at its top, "sub/dir/" below) and its git folder. Not one: refused.
pub async fn repo_of(root: &str) -> Res<Repo> {
    let r = git(
        root,
        &["rev-parse", "--show-prefix", "--absolute-git-dir"],
        G { timeout: 5000, read: true, ..G::default() },
    )
    .await;
    if r.missing {
        return Err(why(&r, "That"));
    }
    if !r.ok {
        return Err(bad(400, "This folder isn't a git repository."));
    }
    let mut l = r.out.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l));
    let (prefix, git_dir) = (l.next().unwrap_or("").to_string(), l.next().unwrap_or("").to_string());
    Ok(Repo { prefix, git_dir })
}
pub async fn try_repo(root: &str) -> Res<Option<Repo>> {
    match repo_of(root).await {
        Ok(r) => Ok(Some(r)),
        Err(e) if is_bad(&e) && e.message.contains("isn't a git repository") => Ok(None),
        Err(e) => Err(e),
    }
}

pub fn doing_of(git_dir: &str) -> &'static str {
    let has = |n: &str| Path::new(git_dir).join(n).exists();
    if has("rebase-merge") || has("rebase-apply") {
        "rebase"
    } else if has("MERGE_HEAD") {
        "merge"
    } else if has("CHERRY_PICK_HEAD") {
        "cherry-pick"
    } else if has("REVERT_HEAD") {
        "revert"
    } else {
        ""
    }
}

pub fn letter(c: char) -> Option<&'static str> {
    Some(match c {
        'M' | 'T' => "M",
        'A' | 'C' => "A",
        'D' => "D",
        'R' => "R",
        _ => return None,
    })
}
