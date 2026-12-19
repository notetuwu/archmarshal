// The tokens of the chats' runs: one is made for each run, and the MCP config the harness is started with points at
// /mcp/<token>, so a call says by its address which chat makes it.
use super::common::{AskWeb, NamedPicture, Token};
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    pub static TOKENS: RefCell<HashMap<String, Rc<Token>>> = RefCell::new(HashMap::new());
}

/// A run's own address of the MCP server; `done` takes the token back.
pub struct McpAddress {
    pub url: String,
    pub done: Rc<dyn Fn()>,
}

/// A token for one run of a chat: the MCP config the harness is started with points at /mcp/<token>. None: there is
/// no such chat (or the server doesn't know its own port yet). `apart`: for a model whose server doesn't pass on a
/// picture that stands in a tool's answer (Strata drops it there, though its model reads pictures in a message): the
/// browser's pictures are handed to this instead, just before the tool answers, so the harness can give each to the
/// model as a message that arrives with the answer.
pub fn mcp_for(
    chat_id: &str,
    research: Option<AskWeb>,
    apart: Option<Rc<dyn Fn(NamedPicture)>>,
    lean: Option<String>,
    model_at: Option<String>,
) -> Option<McpAddress> {
    crate::store::read_chat(chat_id)?;
    let port = crate::share::api_port();
    if port == 0 {
        return None;
    }
    let token: String = js::random(24).iter().map(|b| format!("{b:02x}")).collect();
    let research = RefCell::new(research);
    let t = Rc::new(Token { chat_id: chat_id.into(), stop: Signal::new(), apart, research, lean, model_at });
    TOKENS.with_borrow_mut(|all| all.insert(token.clone(), t.clone()));
    Some(McpAddress {
        url: format!("http://127.0.0.1:{port}/mcp/{token}"),
        done: Rc::new(move || {
            TOKENS.with_borrow_mut(|all| all.remove(&token));
            t.stop.abort("This operation was aborted");
        }),
    })
}
