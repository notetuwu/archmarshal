// A project as the left bar lists it: its chats, each with where it works, what it's doing and what it said last.
// Read from the chats' index (store/chat_index.rs), never from the chats' files.
use crate::base::js;
use crate::runs::run_states;
use crate::shared::projects::{ChatPlace, ChatPlaceKind, ChatRun, Project, ProjectChat, ProjectSummary, RunState};
use crate::store::chat_info;
use std::collections::HashMap;

pub type Runs = HashMap<String, ChatRun>;
pub fn runs_now() -> Runs {
    run_states().into_iter().map(|r| (r.chat_id.clone(), r)).collect()
}

/// A project as the left bar lists it: its chats that still exist, each with where it works and what it's doing.
pub fn summary(p: &Project, runs: &Runs) -> ProjectSummary {
    let since = js::now() - 14 * 24 * 3_600_000;
    let chats = p
        .chats
        .iter()
        .filter_map(|id| {
            let c = chat_info(id)?;
            if c.project.as_deref() != Some(p.id.as_str()) {
                return None;
            }
            let run = runs.get(id).cloned().unwrap_or_else(|| ChatRun {
                chat_id: id.clone(),
                state: RunState::Idle,
                since: c.updated_at,
                started_by: c.started_by.clone().filter(|s| !s.is_empty()),
                ..ChatRun::default()
            });
            // (The helpers of its answers of the last two weeks.)
            let helpers: Vec<_> = c.helpers.iter().flatten().filter(|h| h.at >= since).cloned().collect();
            Some(ProjectChat {
                id: id.clone(),
                title: c.title.clone(),
                created_at: c.created_at,
                updated_at: c.updated_at,
                model: run.model.clone().or_else(|| c.model.clone()).filter(|m| !m.is_empty()),
                place: c.place.clone().unwrap_or_else(|| ChatPlace {
                    kind: ChatPlaceKind::Folder,
                    path: p.folder.clone(),
                    ..ChatPlace::default()
                }),
                run,
                started_by: c.started_by.clone().filter(|s| !s.is_empty()),
                color: c.color.unwrap_or(0),
                last: c.last.clone(),
                helpers: (!helpers.is_empty()).then_some(helpers),
            })
        })
        .collect();
    ProjectSummary {
        id: p.id.clone(),
        name: p.name.clone(),
        folder: p.folder.clone(),
        updated_at: p.updated_at,
        icon: p.icon.clone(),
        color: p.color.clone(),
        pinned: p.pinned,
        folders: p.folders.clone().filter(|f| !f.is_empty()),
        chats,
    }
}
