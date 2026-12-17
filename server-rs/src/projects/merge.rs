// A worktree chat's work merged into the project's folder or thrown away, and a chat deleted with all it left.
use super::common::{bad, bad_with, fold, is_dir, trees, within};
use super::git::{clashing, dirty, git, said, who};
use super::store::{read_project, write_project};
use super::worktrees::{TreeChat, busy, tree_chat};
use crate::base::{Res, Value, files, js, json};
use crate::shared::code::{CodeAllow, CodeState};
use crate::shared::projects::{ChatPlace, PlaceEnded, Project};
use crate::store::{data, delete_chat, read_chat, write_chat};
use std::collections::HashSet;
use std::fs;
use std::path::Path;

/// Takes a chat's worktree and branch away, and lets the chat go on in the project's folder.
pub async fn end_tree(p: &Project, t: &TreeChat, how: PlaceEnded) -> Res {
    // The chat is told first, and at once: when the project is this very app, the merge has just changed the server's
    // own files, and the server is about to be started again under this call (while developing). What's left after
    // that is tidying, which a later start can't get wrong.
    let mut chat = read_chat(&t.chat.id).unwrap_or_else(|| t.chat.clone());
    chat.place = Some(ChatPlace { ended: Some(how), ..t.place.clone() });
    // (The harness's session belongs to the folder that's gone: the chat starts a new one in the project's folder. A
    // loop's own way of working ends with its copy.)
    if let Some(c) = &chat.code {
        let allow = if c.allow == CodeAllow::Loop { CodeAllow::Edits } else { c.allow };
        chat.code = Some(CodeState { folder: p.folder.clone(), allow, ..CodeState::default() });
    }
    write_chat(&chat)?;
    let gone = git(&p.folder, &["worktree", "remove", "--force", &t.top], &[], None).await;
    if !gone.ok && Path::new(&t.top).exists() && within(&files::text(trees()), &t.top) {
        // (A file in it is held by another program, or git has lost track of it: the folder goes, then git is told.
        // What's held stays; git forgets it all the same.)
        remove_all(Path::new(&t.top)).await;
    }
    git(&p.folder, &["worktree", "prune"], &[], None).await;
    git(&p.folder, &["branch", "-D", &t.branch], &[], None).await;
    let _ = fs::remove_file(&t.index);
    // (Other chats' worktrees may be in it.)
    if let Some(up) = Path::new(&t.top).parent() {
        let _ = fs::remove_dir(up);
    }
    Ok(())
}
/// fs.rmSync(dir, { recursive, force, maxRetries: 3, retryDelay: 100 }), errors left unsaid.
pub async fn remove_all(dir: &Path) {
    for i in 0..4 {
        match fs::remove_dir_all(dir) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound && i < 3 => crate::base::sleep(100).await,
            _ => return,
        }
    }
}
fn z_list(s: &str) -> Vec<String> {
    s.split('\0').filter(|x| !x.is_empty()).map(String::from).collect()
}
fn files_word(n: usize) -> String {
    if n == 1 { "one file".into() } else { format!("{n} files") }
}

/// A chat's work goes into the project's folder: committed on its branch, then merged into the folder's branch.
pub async fn merge(p: &Project, chat_id: &str) -> Res<Value> {
    let t = tree_chat(p, chat_id)?;
    busy(chat_id)?;
    merge_work(p, t).await
}
/// The same, once it's known the chat has a worktree and isn't at work.
pub async fn merge_work(p: &Project, t: TreeChat) -> Res<Value> {
    if !is_dir(&t.top) {
        return Err(bad(400, "That chat's worktree isn't there anymore. Discard it."));
    }
    if !is_dir(&p.folder) {
        return Err(bad(400, "The project's folder isn't there anymore."));
    }
    let git_dir = git(&p.folder, &["rev-parse", "--absolute-git-dir"], &[], None).await.out.trim().to_string();
    let in_git = |n: &str| Path::new(&git_dir).join(n).exists();
    if !git_dir.is_empty()
        && ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"].iter().any(|n| in_git(n))
    {
        return Err(bad_with(
            409,
            "The project's folder is in the middle of a merge or rebase of its own. Finish that first.",
            json!({ "conflicts": [] }),
        ));
    }

    // What the chat left uncommitted is committed on its branch (signing is left out: nobody is there to unlock a key).
    let id = who(&p.folder).await;
    let title = js::cut(&js::one_line(&t.chat.title), 80).to_string();
    let title = if title.is_empty() { "New chat".to_string() } else { title };
    let staged = git(&t.top, &["add", "-A"], &[], Some(180_000)).await;
    if !staged.ok {
        return Err(bad(500, format!("The chat's changes couldn't be committed: {}", said(&staged))));
    }
    if !git(&t.top, &["diff", "--cached", "--quiet"], &[], None).await.ok {
        let msg = format!("Work of chat “{title}”");
        let mut args: Vec<&str> = id.iter().map(String::as_str).collect();
        args.extend(["-c", "commit.gpgsign=false", "commit", "-q", "-m", &msg]);
        let c = git(&t.top, &args, &[], Some(180_000)).await;
        if !c.ok {
            return Err(bad(500, format!("The chat's changes couldn't be committed: {}", said(&c))));
        }
    }
    let range = format!("HEAD...{}", t.branch);
    let listed = git(&p.folder, &["diff", "--name-only", "-z", &range], &[], None).await;
    // (Its branch gone: the copy isn't ended as merged, or what was committed in it would be lost unmerged.)
    if !listed.ok {
        return Err(bad_with(409, format!("It couldn't be merged: {}", said(&listed)), json!({ "conflicts": [] })));
    }
    let merged = z_list(&listed.out);
    if !merged.is_empty() {
        // Files the chat changed that also have edits in the folder that aren't committed (another chat's work, say):
        // merged all the same when the two touch different lines, the folder's edits put back on top of the merge
        // (--autostash). Only lines changed on both sides stop it, before anything is touched.
        let mine: HashSet<String> = dirty(&p.folder).await.iter().map(|f| fold(f)).collect();
        let both: Vec<String> = merged.iter().filter(|f| mine.contains(&fold(f))).cloned().collect();
        if !both.is_empty() {
            let clash = clashing(&p.folder, &t.branch, &both).await;
            if !clash.is_empty() {
                return Err(bad_with(
                    409,
                    format!(
                        "The chat changed the same lines as edits in the project's folder that aren't committed ({}). Commit or undo those edits first, or ask the chat to make its changes again on top of them. Nothing was merged.",
                        files_word(clash.len())
                    ),
                    json!({ "conflicts": clash }),
                ));
            }
        }
        let msg = format!("Merge work of chat “{title}”");
        let mut args: Vec<&str> = id.iter().map(String::as_str).collect();
        args.extend(["-c", "commit.gpgsign=false", "merge", "--no-ff", "--no-edit"]);
        if !both.is_empty() {
            args.push("--autostash");
        }
        args.extend(["-m", &msg, &t.branch]);
        let m = git(&p.folder, &args, &[], Some(180_000)).await;
        if !m.ok {
            let conflicts =
                z_list(&git(&p.folder, &["diff", "--name-only", "--diff-filter=U", "-z"], &[], None).await.out);
            // (An aborted merge puts the folder's own edits back too, when they were set aside for it.)
            if !git_dir.is_empty() && in_git("MERGE_HEAD") {
                git(&p.folder, &["merge", "--abort"], &[], None).await;
            }
            let message = if conflicts.is_empty() {
                format!("It couldn't be merged: {}", said(&m))
            } else {
                format!(
                    "The chat's work and the project's folder changed the same lines ({}). Nothing was merged.",
                    files_word(conflicts.len())
                )
            };
            return Err(bad_with(409, message, json!({ "conflicts": conflicts })));
        }
        // (Checked above, so it shouldn't: the folder's edits not going back cleanly leaves them safe in git's stash.)
        if re!(r"(?i)autostash resulted in conflicts").is_match(&format!("{}\n{}", m.out, m.err)) {
            return Err(bad_with(
                409,
                "The chat's work was merged, but the edits that weren't committed in the project's folder didn't go back on top cleanly: they're kept in git's stash (git stash list), and the files show where they clash.",
                json!({ "conflicts": both }),
            ));
        }
    }
    end_tree(p, &t, PlaceEnded::Merged).await?;
    Ok(json!({ "ok": true, "merged": merged }))
}

/// A chat's work is thrown away: its worktree and branch go.
pub async fn discard(p: &Project, chat_id: &str) -> Res<Value> {
    let t = tree_chat(p, chat_id)?;
    busy(chat_id)?;
    end_tree(p, &t, PlaceEnded::Discarded).await?;
    Ok(json!({ "ok": true }))
}
