// Archmarshal's own tools, the chats' group: finding chats and reading them, starting one, sending one a message,
// stopping one, renaming one, bringing one into a project, and taking the person to a place in Archmarshal.
//
// They are one set for every kind of chat, under the same names. What a chat does with its own work goes on without
// asking: a code chat starting a worker in its own project or messaging a chat of its project, and any chat messaging
// or stopping a chat it started itself (a worker, a conductor's task). Everything else that changes something is asked
// of the person first (tools/registry.rs, call_own). Deleting a chat isn't offered to a model.
//
// go_to takes the person somewhere: only in a turn that is their own message (never news of a task, a message from
// another chat or a round of Keep going), once a turn, and only in the page that follows this chat's turn (runs,
// to_page). A place that isn't there is answered as such, and nothing moves.
mod find;
mod go_places;
mod go_to;
mod helpers;
mod limits;
mod pick;
mod read;
mod rename;
mod send;
mod start;
mod start_go;

pub use pick::pick_chat;

use super::Kind;
use super::tools::OwnTool;

pub fn tools() -> Vec<OwnTool> {
    vec![
        find::list(),
        read::read(),
        start::start(),
        send::send(),
        send::stop(),
        rename::rename(),
        rename::into_project(),
        go_to::go_to(),
    ]
}

/// Which of them still work where nobody can be asked (a chat in Keep going): its own work only.
pub fn unasked_chat_tools() -> Vec<String> {
    ["chats_list", "chat_read", "chat_send", "chat_start", "chat_stop"].map(String::from).to_vec()
}

/// For the system prompts (tools/guide.rs, own_guide).
pub fn chats_guide(kind: Kind) -> String {
    let base = "Its chats: find them (chats_list: by words, project, what they're doing), read one (chat_read), send one a message (chat_send), stop one (chat_stop), rename one (chat_rename), put a chat in code mode into the project on its folder (chat_to_project)";
    let go = " When the user asks to be taken somewhere (a chat, a project, an app, Mail, Search, Settings, the terminal, a new chat), go_to takes them there; only then, never on your own.";
    if kind == Kind::Talk {
        format!(
            "{base}. Your tasks are the chats you started (chats_list with mine; chat_read, chat_send and chat_stop work on them without asking).{go}"
        )
    } else {
        format!("{base}, start one (chat_start: a plain chat, or in a project).{go}")
    }
}

#[cfg(test)]
mod tests;
