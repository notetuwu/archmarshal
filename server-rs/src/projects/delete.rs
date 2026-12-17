// A chat deleted for good, with all it left.
use super::merge::{end_tree, remove_all};
use super::store::{read_project, write_project};
use super::worktrees::{busy, tree_chat};
use crate::base::Res;
use crate::shared::projects::{ChatPlaceKind, PlaceEnded};
use crate::store::{data, delete_chat, read_chat};

/// A chat deleted for good, with everything it left: its copy (worktree and branch, its work thrown away), its place in
/// its project, Keep going's pictures and notes, and its browser's profile. Refused while it works.
pub async fn delete_chat_fully(chat_id: &str) -> Res {
    busy(chat_id)?;
    let chat = read_chat(chat_id);
    let p = chat.as_ref().and_then(|c| c.project.as_deref()).and_then(read_project);
    if let (Some(p), Some(c)) = (&p, &chat) {
        let place = c.place.as_ref();
        if place.is_some_and(|x| x.kind == ChatPlaceKind::Worktree && x.ended.is_none()) {
            // (Its copy may be gone already.)
            if let Ok(t) = tree_chat(p, chat_id) {
                let _ = end_tree(p, &t, PlaceEnded::Discarded).await;
            }
        }
    }
    // (The chat goes before its project lets go of it: else, for a moment, it would be listed among the chats of no
    // project.)
    delete_chat(chat_id);
    if let Some(mut now) = p.and_then(|p| read_project(&p.id)) {
        now.chats.retain(|id| id != chat_id);
        write_project(&now);
    }
    let safe = re!(r"[^\w-]").replace_all(chat_id, "_").into_owned();
    // (A browser that still runs holds its profile: what's left goes when the server next starts, see browser.)
    for dir in [data().join("loops").join(&safe), data().join("code").join("browser").join(&safe)] {
        remove_all(&dir).await;
    }
    Ok(())
}
