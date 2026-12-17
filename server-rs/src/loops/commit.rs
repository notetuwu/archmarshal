// Commits what a round left in the loop's copy, with its summary, and counts what changed.
use super::base::{E, cut_to, sentences};
use super::state::note_on;
use crate::projects::{git, who};
use crate::shared::loops::Changed;
use crate::shared::types::{Part, Role};
use crate::store::read_chat;

/// The last thing a chat's answers since `since` wrote, as text.
pub fn last_text(chat_id: &str, since: i64) -> String {
    let Some(chat) = read_chat(chat_id) else { return String::new() };
    let answer = chat.messages.iter().rev().find(|x| x.role == Role::Assistant && x.at >= since - 1000);
    let parts = answer.and_then(|a| a.parts.as_ref());
    let texts = parts.into_iter().flatten().filter_map(|p| match p {
        Part::Text { text } if !crate::base::js::trim(text).is_empty() => Some(crate::base::js::trim(text)),
        _ => None,
    });
    texts.last().unwrap_or("").to_string()
}
fn count(stat: &str, pattern: &regex::Regex) -> i64 {
    pattern.captures(stat).and_then(|c| c[1].parse::<i64>().ok()).unwrap_or(0)
}

/// Commits what the round left in the copy; the round's commit ("" when nothing changed) and how much changed.
pub async fn commit(e: &E, r: usize, folder: &str) {
    let started = e.round(r, |r| r.started_at);
    let wrote = last_text(&e.chat_id, started);
    // (What it did, in its own words: what it gave loop_done, else the first sentences of what it wrote last.)
    let plain = re!(r"```[\s\S]*?```").replace_all(&wrote, " ");
    let plain = re!(r"(?m)^#+\s*").replace_all(&plain, "");
    let plain = re!(r"\*\*|__|`").replace_all(&plain, "");
    let plain = sentences(&plain).into_iter().take(2).collect::<Vec<_>>().join(" ");
    let said_done = e.with(|s| s.mine.said_done.clone()).filter(|s| !s.is_empty());
    let summary = e.with(|s| {
        let r = &mut s.l.rounds[r];
        let from = said_done.or((!plain.is_empty()).then_some(plain)).or(r.summary.clone()).unwrap_or_default();
        let sum = cut_to(&from, 280);
        r.summary = (!sum.is_empty()).then_some(sum);
        r.summary.clone()
    });
    // (A project without a .gitignore: what npm installed is never committed.)
    let added = git(folder, &["add", "-A", "--", ".", ":(exclude,glob)**/node_modules/**"], &[], Some(180_000)).await;
    if added.ok && !git(folder, &["diff", "--cached", "--quiet"], &[], None).await.ok {
        let n = e.round(r, |r| r.n);
        let sum = summary.as_deref().unwrap_or("work in progress");
        let first = sentences(sum).into_iter().next().unwrap_or_default();
        let msg = format!("Round {n}: {}", cut_to(&first, 100));
        let id = who(folder).await;
        let mut args: Vec<&str> = id.iter().map(String::as_str).collect();
        args.extend(["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", &msg]);
        let made = git(folder, &args, &[], Some(180_000)).await;
        if !made.ok {
            let why = if made.err.is_empty() { &made.out } else { &made.err };
            note_on(e, r, &format!("its work couldn't be committed ({})", cut_to(why, 160)));
        }
    } else if !added.ok {
        let why = if added.err.is_empty() { &added.out } else { &added.err };
        note_on(e, r, &format!("its work couldn't be committed ({})", cut_to(why, 160)));
    }
    let head = git(folder, &["rev-parse", "HEAD"], &[], None).await.out.trim().to_string();
    let since = e.with(|s| s.mine.head.clone()).filter(|h| !h.is_empty()).unwrap_or_else(|| head.clone());
    let made = if !head.is_empty() && head != since { head.clone() } else { String::new() };
    let stat = if made.is_empty() {
        String::new()
    } else {
        git(folder, &["diff", "--shortstat", &since, &head], &[], None).await.out
    };
    let changed = Changed {
        files: count(&stat, re!(r"(\d+) files? changed")),
        added: count(&stat, re!(r"(\d+) insertions?")),
        removed: count(&stat, re!(r"(\d+) deletions?")),
    };
    e.round(r, |r| {
        r.commit = Some(made);
        r.changed = Some(changed);
    });
}
