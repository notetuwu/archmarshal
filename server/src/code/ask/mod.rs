// A quick question about code, asked in the editor's text (the page's side is src/code/ext/inlineAsk/): the picked
// model answers it briefly, from the code it's about and some of the file around it, and the answer streams back. It
// is a short conversation that isn't kept; "Continue in a chat" makes it a chat (of the project the folder is, when
// it's one), with the code as its first message's context.
//
//   POST /api/code/x/ask {model, path, root?, rel?, language, lines, kind, name?, code, before, beforeFrom, after,
//        afterFrom, turns: [{q, a}], question}                → {id}: the answer is being written
//   GET  /api/code/x/ask/<id>?at=<n>   → {text, at, done, thinking?, error?}: what was written after the first n
//        characters (it waits up to 12 seconds for more); `error` says in plain words why it stopped
//   POST /api/code/x/ask/<id>/stop     → {ok}: stops it (the box was closed, or Stop pressed)
//   POST /api/code/x/ask/chat {model, path, root?, rel?, language, lines, kind, name?, code, turns: [{q, a, model}]}
//        → {chatId, project?}: the chat that was made
//
// An answer nobody asks after for a while (the page went away) is stopped. A file kept from the model (the project's
// patterns) is refused, as suggestions refuse it (code/kept_away).
//
// The parts: prompt.rs (what the model is told), jobs.rs (answers being written), chat.rs (Continue in a chat),
// common.rs (limits).
mod chat;
mod common;
mod jobs;
mod prompt;
#[cfg(test)]
mod tests;

use crate::base::*;

/// /api/code/x/ask…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/ask") else { return Ok(None) };
    let method = req.method();
    if rest.is_empty() && method == "POST" {
        let b = req.json().await?;
        return reply::reply(200, &jobs::start(&b)?);
    }
    if rest == "/chat" && method == "POST" {
        let b = req.json().await?;
        return reply::reply(200, &chat::make_chat(&b).await?);
    }
    let Some(m) = re!(r"^/([\w-]{8,64})(/stop)?$").captures(rest) else { return Ok(None) };
    let id = &m[1];
    if m.get(2).is_none() && method == "GET" {
        let at = js::number(&req.query("at").map_or(Value::Null, Value::String));
        let at = if at.is_nan() || at <= 0.0 {
            0
        } else if at.is_infinite() {
            usize::MAX
        } else {
            at.floor() as usize
        };
        return reply::reply(200, &jobs::poll(id, at).await?);
    }
    if m.get(2).is_some() && method == "POST" {
        jobs::stop(id);
        return reply::reply(200, &json!({ "ok": true }));
    }
    Ok(None)
}
