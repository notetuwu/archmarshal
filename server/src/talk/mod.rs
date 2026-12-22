// Conversation mode (src/voice/Talk.tsx): the person talks with a chat, and it talks back, while the work is done in
// the background. One model can't do both at once (a model on this computer answers one request at a time), so the
// chat's turns are answered by the conversation model (Settings → Conversation mode; the chat's own by default), which
// doesn't do the work itself: it hands each task to a background chat run by the work model (the one picked in the
// chat), through the tools below, given to it as a built-in app the way the apps' tools are (agent mode). The tasks are
// ordinary chats, started as a project's chat_start starts a worker (code/mcp/): in the chat's project, or in its
// folder, or without a folder as a plain chat with the apps. Whatever they do is shown and asked as in any chat.
//
// The page hears what the tasks do from the runs (/api/runs/watch, as the island does) and, at a quiet moment, sends
// the conductor a turn with the news (`talk.news`): finished, failed, asks something, wants an OK. For an OK the
// conductor asks the person aloud; their answer in their next message lets it allow or deny that one step
// (tasks_decide): never "always", never in a turn that is news, and only what the harness asks the person at all
// (anything its rules refuse is refused before it asks).
//
//   GET /api/talk/:chatId/tasks         → [{chatId, title, state, doing}]: the tasks this chat started
//   GET /api/talk/:chatId/news/:taskId  → {text, title}: what the conductor is told of a task now
mod app;
mod decide;
mod log;
mod system;
mod tasks;
mod tuck;
mod turn;

use crate::base::*;
use crate::store::chat_info;

pub use app::talk_app;
pub use log::talk_logged;
pub use system::talk_system;
pub use tasks::{ask_words, asking_of, news_of, tasks_now};
pub use tuck::tuck;
pub use turn::{QUIET, Replies, TalkTurn, talk_of};

/// /api/talk/… None: not one of them.
pub async fn handle_talk(req: &Rc<Req>) -> Handled {
    let Some(m) = re!(r"^/api/talk/([\w-]+)/(tasks|news/([\w-]+))$").captures(req.path()) else { return Ok(None) };
    if req.method() != "GET" {
        return Ok(None);
    }
    let me = &m[1];
    if &m[2] == "tasks" {
        let list: Vec<Value> = tasks::tasks_of(me)
            .iter()
            .filter_map(|id| chat_info(id))
            .map(|c| {
                let (state, doing) = tasks::state_of(&c.id);
                json!({ "chatId": c.id, "title": c.title, "state": state, "doing": doing })
            })
            .collect();
        return reply::reply(200, &list);
    }
    match news_of(me, &m[3]) {
        Some((text, title)) => reply::reply(200, &json!({ "text": text, "title": title })),
        None => reply::reply(404, &json!({ "error": "Nothing new of that task." })),
    }
}

#[cfg(test)]
mod tests;
