// Reading a repository: its status (the branch, staged / changed / conflicted files) and its branches and tags.
use super::order::locale_compare;
use super::repo::{doing_of, letter, repo_of, try_repo};
use super::run::{git, lines, rd};
use super::said::why;
use super::types::*;
use crate::base::*;
use sha1::{Digest, Sha1};
use std::path::Path;

pub async fn status(root: &str) -> Res<GitStatus> {
    let Some(repo) = try_repo(root).await? else { return Ok(GitStatus::default()) };
    let (st, remotes, stash, refs) = tokio::join!(
        git(root, &["status", "--porcelain=v2", "-z", "--branch", "-uall", "--", "."], rd(30_000)),
        git(root, &["remote"], rd(5000)),
        git(root, &["stash", "list", "--format=%gd"], rd(5000)),
        git(
            root,
            &["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes", "refs/tags"],
            rd(8000)
        ),
    );
    if !st.ok {
        return Err(why(&st, "Reading the repository's state"));
    }
    let mut s = GitStatus {
        repo: true,
        remotes: lines(&remotes.out),
        stashes: lines(&stash.out).len() as i64,
        ..GitStatus::default()
    };
    let rel = |p: &str| -> String {
        match p.strip_prefix(repo.prefix.as_str()) {
            Some(r) if !repo.prefix.is_empty() => r.to_string(),
            _ => p.to_string(),
        }
    };
    let parts: Vec<&str> = st.out.split('\0').collect();
    let mut i = 0;
    while i < parts.len() {
        let e = parts[i];
        i += 1;
        if e.is_empty() {
            continue;
        }
        if let Some(h) = e.strip_prefix("# ") {
            let mut kv = h.split(' ');
            let key = kv.next().unwrap_or("");
            let v = kv.collect::<Vec<_>>().join(" ");
            match key {
                "branch.oid" => {
                    s.unborn = v == "(initial)";
                    s.head = if s.unborn { String::new() } else { js::cut(&v, 7).to_string() };
                }
                "branch.head" => {
                    s.detached = v == "(detached)";
                    s.branch = if s.detached { String::new() } else { v };
                }
                "branch.upstream" => s.upstream = v,
                "branch.ab" => {
                    if let Some(m) = re!(r"\+(\d+) -(\d+)").captures(&v) {
                        s.ahead = m[1].parse().unwrap_or(0);
                        s.behind = m[2].parse().unwrap_or(0);
                    }
                }
                _ => {}
            }
            continue;
        }
        let f: Vec<&str> = e.split(' ').collect();
        match e.as_bytes()[0] {
            b'?' => {
                s.changes.push(GitFile { path: rel(js::from(e, 2)), x: "U", from: None });
                continue;
            }
            b'u' => {
                s.conflicts.push(GitFile { path: rel(&f.get(10..).unwrap_or(&[]).join(" ")), x: "!", from: None });
                continue;
            }
            b'1' | b'2' => {}
            _ => continue,
        }
        let two = e.starts_with('2');
        let xy: Vec<char> = f.get(1).unwrap_or(&"").chars().collect();
        let p = rel(&f.get(if two { 9 } else { 8 }..).unwrap_or(&[]).join(" "));
        let from = if two {
            let r = rel(parts.get(i).copied().unwrap_or(""));
            i += 1;
            Some(r)
        } else {
            None
        };
        let (x, y) = (xy.first().copied().unwrap_or('.'), xy.get(1).copied().unwrap_or('.'));
        if x != '.' {
            let from = from.filter(|f| !f.is_empty() && x == 'R');
            s.staged.push(GitFile { path: p.clone(), x: letter(x).unwrap_or("M"), from });
        }
        if y != '.' {
            let l = match letter(y) {
                Some("A") | None => "M",
                Some(l) => l,
            };
            s.changes.push(GitFile { path: p, x: l, from: None });
        }
    }
    if !s.upstream.is_empty() {
        let at = format!("{}^{{commit}}", s.upstream);
        if !git(root, &["rev-parse", "--verify", "--quiet", &at], rd(5000)).await.ok {
            s.gone = Some(true);
        }
    }
    s.doing = doing_of(&repo.git_dir);
    if s.doing == "merge"
        && let Ok(t) = std::fs::read(Path::new(&repo.git_dir).join("MERGE_MSG"))
    {
        let t = String::from_utf8_lossy(&t);
        let kept: Vec<&str> = t.split('\n').filter(|l| !l.starts_with('#')).collect();
        s.merge_msg = Some(js::trim(&kept.join("\n")).to_string());
    }
    for list in [&mut s.staged, &mut s.changes, &mut s.conflicts] {
        list.sort_by(|a, b| locale_compare(&a.path, &b.path));
    }
    let sum = Sha1::digest(format!("{}\n{}\n{}", s.head, s.branch, refs.out).as_bytes());
    s.sig = hex::encode(sum)[..16].to_string();
    Ok(s)
}

pub async fn branches(root: &str) -> Res<GitBranches> {
    repo_of(root).await?;
    let format = "--format=%(refname)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track)%1f%(committerdate:unix)%1f%(objectname:short)%1f%(subject)";
    let refs = ["for-each-ref", "--sort=-committerdate", format, "refs/heads", "refs/remotes"];
    let tags = ["tag", "--list", "--sort=-creatordate"];
    let (r, t) = tokio::join!(git(root, &refs, rd(10_000)), git(root, &tags, rd(10_000)));
    if !r.ok {
        return Err(why(&r, "Reading the branches"));
    }
    let mut list = vec![];
    for line in lines(&r.out) {
        let f: Vec<&str> = line.split('\x1f').collect();
        let get = |i: usize| f.get(i).copied().unwrap_or("");
        let r#ref = get(0);
        if r#ref.ends_with("/HEAD") && r#ref.starts_with("refs/remotes/") {
            continue;
        }
        let name = r#ref.strip_prefix("refs/heads/").or_else(|| r#ref.strip_prefix("refs/remotes/")).unwrap_or(r#ref);
        let mut b = GitBranch {
            name: name.into(),
            remote: r#ref.starts_with("refs/remotes/"),
            current: get(1) == "*",
            at: ms_of(get(4)),
            short: get(5).into(),
            subject: get(6).into(),
            ..GitBranch::default()
        };
        let (up, tr) = (get(2), get(3));
        if !up.is_empty() {
            b.upstream = Some(up.into());
            // "[ahead 1, behind 2]" as for-each-ref says it.
            if tr.contains("gone") {
                b.gone = Some(true);
            } else {
                let n = |r: &regex::Regex| r.captures(tr).and_then(|m| m[1].parse().ok()).unwrap_or(0);
                b.ahead = Some(n(re!(r"ahead (\d+)")));
                b.behind = Some(n(re!(r"behind (\d+)")));
            }
        }
        list.push(b);
    }
    let tags = lines(&t.out).into_iter().take(500).collect();
    Ok(GitBranches { branches: list, tags })
}
