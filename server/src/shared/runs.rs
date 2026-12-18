// Turns that run on the server by themselves ("runs"), chats talking to chats, and the messages that wait while a
// chat works (the queue above the message box). Routes: POST /api/runs, GET /api/runs/:chatId/events (ndjson),
// POST /api/runs/:chatId/stop, GET /api/runs, GET /api/runs/watch, and the queue's under /api/runs/:chatId/queue.
// Chats talking to chats: at most 4 chats started and 12 messages sent per turn, at most 3 levels deep, 8 messages
// from chats in a row without the person; no chat may message itself.
use crate::shared::types::Picture;
use serde::{Deserialize, Serialize};

/// A message that came from another chat: how its turn's user message is marked (Chat.messages[].from).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct FromChat {
    pub chat_id: String,
    pub title: String,
}

/// A message the person sent while a turn runs, waiting in the chat's queue: a code chat picks it up at the next
/// break between two steps, any other chat starts on it when the turn is through.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Queued {
    pub id: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub images: Option<Vec<Picture>>,
    pub at: i64,
}
