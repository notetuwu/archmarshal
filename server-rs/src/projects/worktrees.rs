// A chat's own worktree (data/worktrees/<project>/<chat>): made, found, and what was changed in it.
use super::common::{MAX_PATCH, bad, is_dir, join, short, trees, within};
use super::git::{dirty, git, said};
use crate::base::{Res, Value, files, js, json};
use crate::runs::run_states;
use crate::shared::projects::{ChatPlace, ChatPlaceKind, PlaceEnded, Project, RunState};
use crate::shared::types::Chat;
use crate::store::read_chat;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

/// Where a chat's worktree is (its top), its branch, and the index its changes are looked at through.
pub struct TreeOf {
    pub top: String,
    pub branch: String,
    pub index: String,
}
/// Where a chat's worktree is (its top), and its branch. Always inside data/worktrees.
pub fn tree_of(p: &Project, chat_id: &str) -> Res<TreeOf> {
    let s = short(chat_id);
    let root = files::text(trees());
    let top = join(&join(&root, &p.id), &s);
    if s.len() < 6 || !within(&root, &top) {
        return Err(bad(400, "That chat has no worktree."));
    }
    Ok(TreeOf { top, branch: format!("archmarshal/{s}"), index: join(&join(&root, &p.id), &format!(".{s}.index")) })
}

/// A worktree for a chat: the project's repository as it was last committed, on a branch of the chat's own.
pub async fn add_tree(p: &Project, chat_id: &str) -> Res<(ChatPlace, Option<String>)> {
    if !is_dir(&p.folder) {
        return Err(bad(400, "The project's folder isn't there anymore."));
    }
    let prefix = git(&p.folder, &["rev-parse", "--show-prefix"], &[], None).await;
    if !prefix.ok {
        return Err(bad(
            400,
            if re!(r"(?i)not a git repository").is_match(&prefix.err) {
                "The project's folder isn't a git repository, so a chat can't get a copy of its own. Start it in the folder itself, or run “git init” there and commit first.".to_string()
            } else if prefix.err.is_empty() {
                "Git couldn't be asked about the project's folder.".to_string()
            } else {
                prefix.err.clone()
            },
        ));
    }
    let base = git(&p.folder, &["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], &[], None).await;
    let base = base.out.trim().to_string();
    if base.is_empty() {
        return Err(bad(
            400,
            "Nothing is committed in the project's folder yet, so there's nothing a copy could start from. Commit first.",
        ));
    }
    let t = tree_of(p, chat_id)?;
    if Path::new(&t.top).exists() {
        return Err(bad(409, "That chat already has a worktree."));
    }
    if let Some(up) = Path::new(&t.top).parent() {
        fs::create_dir_all(up)?;
    }
    let r = git(&p.folder, &["worktree", "add", "-b", &t.branch, &t.top, "HEAD"], &[], Some(180_000)).await;
    if !r.ok {
        return Err(bad(400, format!("The copy couldn't be made: {}", said(&r))));
    }
    let changed = dirty(&p.folder).await.len();
    let place = ChatPlace {
        kind: ChatPlaceKind::Worktree,
        path: join(&t.top, prefix.out.trim()),
        branch: Some(t.branch),
        base: Some(base),
        ended: None,
    };
    let note = (changed > 0).then(|| {
        let (n, is) =
            if changed == 1 { ("one change".to_string(), "isn't") } else { (format!("{changed} changes"), "aren't") };
        format!("The copy starts from the last commit: {n} in the project's folder that {is} committed {is} in it.")
    });
    Ok((place, note))
}

/// A chat of the project that works in a worktree which is still there.
pub struct TreeChat {
    pub chat: Chat,
    pub place: ChatPlace,
    pub branch: String,
    pub base: String,
    pub top: String,
    pub index: String,
}
pub fn tree_chat(p: &Project, chat_id: &str) -> Res<TreeChat> {
    let chat = if p.chats.iter().any(|c| c == chat_id) { read_chat(chat_id) } else { None };
    let Some(chat) = chat.filter(|c| c.project.as_deref() == Some(p.id.as_str())) else {
        return Err(bad(404, "That chat isn't in this project."));
    };
    let place = chat.place.clone().unwrap_or_default();
    let (branch, base) = (place.branch.clone().unwrap_or_default(), place.base.clone().unwrap_or_default());
    if chat.place.is_none() || place.kind != ChatPlaceKind::Worktree || branch.is_empty() || base.is_empty() {
        return Err(bad(400, "That chat works in the project's folder itself: there's nothing to compare or merge."));
    }
    if let Some(ended) = place.ended {
        return Err(bad(
            400,
            if ended == PlaceEnded::Merged {
                "That chat's work is already merged."
            } else {
                "That chat's work was thrown away."
            },
        ));
    }
    let t = tree_of(p, chat_id)?;
    if branch != t.branch || !within(&t.top, &join(&place.path, "x")) {
        return Err(bad(400, "That chat's worktree isn't one of Archmarshal's."));
    }
    Ok(TreeChat { chat, place, branch, base, top: t.top, index: t.index })
}
pub fn busy(chat_id: &str) -> Res {
    let run = run_states().into_iter().find(|r| r.chat_id == chat_id);
    if run.is_some_and(|r| matches!(r.state, RunState::Working | RunState::Waiting)) {
        return Err(bad(409, "That chat is still at work. Wait until it's done, or stop it."));
    }
    Ok(())
}

/// What a worktree chat changed against where it started, committed or not. Looked at through an index of its own,
/// so whatever the chat itself has staged stays as it is.
pub async fn diff(p: &Project, chat_id: &str) -> Res<Value> {
    let t = tree_chat(p, chat_id)?;
    if !is_dir(&t.top) {
        return Err(bad(400, "That chat's worktree isn't there anymore."));
    }
    let env: &[(&str, &str)] = &[("GIT_INDEX_FILE", &t.index)];
    if !Path::new(&t.index).exists() {
        git(&t.top, &["read-tree", "HEAD"], env, None).await;
    }
    let add = git(&t.top, &["add", "-A"], env, Some(180_000)).await;
    if !add.ok {
        return Err(bad(500, format!("The changes couldn't be read: {}", said(&add))));
    }
    let base = t.base.as_str();
    let a1 = ["diff", "--cached", "--no-renames", "--numstat", "-z", base];
    let a2 = ["diff", "--cached", "--no-renames", "--name-status", "-z", base];
    let a3 = ["diff", "--cached", "--no-renames", base];
    let (stat, names, patch) =
        futures_util::join!(git(&t.top, &a1, env, None), git(&t.top, &a2, env, None), git(&t.top, &a3, env, None));
    let mut marks: HashMap<&str, &str> = HashMap::new();
    let parts: Vec<&str> = names.out.split('\0').collect();
    let mut i = 0;
    while i + 1 < parts.len() {
        let m = match parts[i].chars().next() {
            Some('A') => "A",
            Some('D') => "D",
            _ => "M",
        };
        marks.insert(parts[i + 1], m);
        i += 2;
    }
    let count = |s: &str| {
        let n = js::number(&Value::from(s));
        if n.is_finite() && n != 0.0 { n as i64 } else { 0 }
    };
    let files: Vec<Value> = stat
        .out
        .split('\0')
        .filter(|l| !l.is_empty())
        .map(|line| {
            let mut cols = line.split('\t');
            let (added, removed) = (cols.next().unwrap_or(""), cols.next().unwrap_or(""));
            let file = cols.collect::<Vec<_>>().join("\t");
            let mark = marks.get(file.as_str()).copied().unwrap_or("M");
            json!({ "path": file, "git": mark, "added": count(added), "removed": count(removed) })
        })
        .collect();
    let more = js::len(&patch.out) > MAX_PATCH;
    let text = if more { cut_at_line(&patch.out) } else { &patch.out };
    let mut out = json!({ "files": files, "patch": text });
    if more {
        out["more"] = true.into();
    }
    Ok(out)
}
/// patch.slice(0, patch.lastIndexOf("\n", MAX_PATCH) + 1)
fn cut_at_line(s: &str) -> &str {
    let b = js::at(s, MAX_PATCH);
    let upto = if s.as_bytes().get(b) == Some(&b'\n') { Some(b) } else { s[..b].rfind('\n') };
    upto.map_or("", |n| &s[..n + 1])
}
