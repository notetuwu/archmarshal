// Reading a repository's history: the commits for the graph, and the files one commit changed.
use super::branches::rev_of;
use super::repo::repo_of;
use super::run::{bad, git, lines, rd};
use super::said::why;
use super::types::*;
use crate::base::*;

/// "HEAD -> main, tag: v1, origin/main" as %D says it: the refs on a commit, sorted as they're shown.
fn refs_of(d: &str, remotes: &[String]) -> (Vec<GitRef>, bool) {
    let mut refs = vec![];
    let mut head = false;
    for raw in d.split(", ").map(js::trim).filter(|x| !x.is_empty()) {
        let r = |name: &str, kind| GitRef { name: name.into(), kind };
        if raw == "HEAD" {
            head = true;
            refs.push(r("HEAD", "head"));
        } else if let Some(n) = raw.strip_prefix("HEAD -> ") {
            head = true;
            refs.push(r(n, "head"));
        } else if let Some(n) = raw.strip_prefix("tag: ") {
            refs.push(r(n, "tag"));
        } else if raw.ends_with("/HEAD") && remotes.iter().any(|x| raw == format!("{x}/HEAD")) {
            continue;
        } else {
            let remote = remotes.iter().any(|x| raw.starts_with(&format!("{x}/")));
            refs.push(r(raw, if remote { "remote" } else { "branch" }));
        }
    }
    let order = |k: &str| ["head", "branch", "remote", "tag"].iter().position(|o| *o == k).unwrap_or(0);
    refs.sort_by_key(|r| order(r.kind));
    (refs, head)
}
/// Math.floor(Number(v)) || or
fn whole(v: &Value, or: f64) -> f64 {
    let n = js::number(v).floor();
    if n.is_nan() || n == 0.0 { or } else { n }
}

/// `all`: every branch's commits, not only HEAD's and its upstream's. `skip` and `limit` as the page sent them.
pub async fn graph(root: &str, all: bool, skip: &Value, limit: &Value) -> Res<GitGraph> {
    repo_of(root).await?;
    let skip = whole(skip, 0.0).max(0.0) as i64;
    let limit = whole(limit, 120.0).clamp(1.0, 400.0) as usize;
    let (has_head, up, remotes) = tokio::join!(
        git(root, &["rev-parse", "--verify", "--quiet", "HEAD"], rd(5000)),
        git(root, &["rev-parse", "--symbolic-full-name", "@{u}"], rd(5000)),
        git(root, &["remote"], rd(5000)),
    );
    let upstream = if up.ok { js::trim(&up.out).to_string() } else { String::new() };
    let mut from: Vec<&str> = vec![];
    if all {
        from.extend(["--branches", "--remotes", "--tags"]);
        if has_head.ok {
            from.push("HEAD");
        }
    } else if has_head.ok {
        from.push("HEAD");
        if !upstream.is_empty() {
            from.push(&upstream);
        }
    }
    if from.is_empty() {
        return Ok(GitGraph::default());
    }
    let (skip_arg, count) = (format!("--skip={skip}"), format!("--max-count={}", limit + 1));
    let mut args = vec![
        "log",
        "--topo-order",
        "--decorate=short",
        "--format=%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b",
        &skip_arg,
        &count,
    ];
    args.extend(&from);
    args.push("--");
    let r = git(root, &args, rd(30_000)).await;
    if !r.ok && !re!(r"does not have any commits|unknown revision").is_match(&r.err) {
        return Err(why(&r, "Reading the history"));
    }
    let names = lines(&remotes.out);
    let mut commits: Vec<GraphCommit> = r
        .out
        .split('\x1e')
        .skip(1)
        .map(|block| {
            let f: Vec<&str> = block.split('\x1f').collect();
            let get = |i: usize, or: &'static str| f.get(i).copied().unwrap_or(or);
            let (refs, head) = refs_of(get(5, ""), &names);
            let b = f.get(7..).map(|b| b.join("\x1f")).unwrap_or_default();
            let b = js::trim(&b);
            GraphCommit {
                id: get(0, "").into(),
                parents: get(1, "").split(' ').filter(|p| !p.is_empty()).map(String::from).collect(),
                author: get(2, "").into(),
                email: get(3, "").into(),
                at: ms_of(get(4, "0")),
                subject: get(6, "").into(),
                body: if js::len(b) > 3000 { format!("{}…", js::cut(b, 3000)) } else { b.into() },
                refs,
                head: head.then_some(true),
            }
        })
        .filter(|c| !c.id.is_empty())
        .collect();
    let more = commits.len() > limit;
    commits.truncate(limit);
    let mut out = GitGraph { commits, more, ..GitGraph::default() };
    if skip == 0 && !upstream.is_empty() && has_head.ok {
        let range = format!("HEAD...{upstream}");
        let lr = git(root, &["rev-list", "--left-right", "--max-count=2000", &range], rd(10_000)).await;
        let ids = lines(&lr.out);
        out.outgoing = Some(ids.iter().filter_map(|x| x.strip_prefix('<')).map(String::from).collect());
        out.incoming = Some(ids.iter().filter_map(|x| x.strip_prefix('>')).map(String::from).collect());
    }
    Ok(out)
}

/// The files a commit changed (those in the folder), against its first parent: for a merge, what it brought in
/// (workspace's own answer lists none for a merge).
pub async fn files(root: &str, rev: &Value) -> Res<GitCommitFiles> {
    let prefix = repo_of(root).await?.prefix;
    let id = rev_of(rev)?;
    let list = git(root, &["rev-list", "--parents", "-n", "1", &id], rd(5000)).await;
    let parents: Vec<String> = js::trim(&list.out).split(' ').skip(1).map(String::from).collect();
    let mut args = vec!["diff-tree", "--no-commit-id", "--name-status", "-r", "-M", "-z"];
    match parents.first() {
        Some(p) => args.extend([p.as_str(), &id]),
        None => args.extend(["--root", &id]),
    }
    let r = git(root, &args, rd(15_000)).await;
    if !r.ok {
        return Err(bad(404, "That commit isn't in this repository."));
    }
    let parts: Vec<&str> = r.out.split('\0').collect();
    let mut changes = vec![];
    let mut i = 0;
    let at = |i: usize| parts.get(i).copied().unwrap_or("").to_string();
    while i + 1 < parts.len() {
        let s = js::trim(parts[i]).chars().next();
        match s {
            None => {}
            Some(s @ ('R' | 'C')) => {
                let (from, to) = (at(i + 1), at(i + 2));
                i += 2;
                if s == 'R' {
                    changes.push(Changed { path: from, git: "D" });
                }
                changes.push(Changed { path: to, git: "A" });
            }
            Some(s) => {
                i += 1;
                changes.push(Changed {
                    path: at(i),
                    git: if s == 'A' {
                        "A"
                    } else if s == 'D' {
                        "D"
                    } else {
                        "M"
                    },
                });
            }
        }
        i += 1;
    }
    let changes = changes
        .into_iter()
        .filter_map(|c| Some(Changed { path: c.path.strip_prefix(prefix.as_str())?.to_string(), git: c.git }))
        .collect();
    Ok(GitCommitFiles { id, merge: parents.len() > 1, changes })
}
