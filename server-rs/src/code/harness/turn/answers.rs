// What the harness writes of the model: its session as it starts, its words and thinking as they stream, its tool
// calls as they start, and each of its answers whole (how much it read, its calls, its words when they weren't
// streamed). The rest of what it writes is read in lines.rs.
use super::super::context::context_of;
use super::life::recount;
use super::state::Turn;
use super::steps::step_of;
use super::talk::{control, show};
use crate::base::*;
use crate::chat::Flow;
use crate::shared::code::CodeState;
use crate::shared::types::{ChatEvent, Part, Resume, Role};

/// The harness's session: kept with the chat; and in its first turn, how much it reads at once.
pub fn init(t: &Rc<Turn>, ev: &Value) {
    let r = &t.r;
    if let Some(session) = ev["session_id"].as_str() {
        {
            let mut chat = r.chat.borrow_mut();
            let context = chat.code.as_ref().and_then(|c| c.context.clone());
            chat.code = Some(CodeState {
                folder: r.folder.clone(),
                allow: t.allow.get(),
                session: Some(session.into()),
                context,
                ..CodeState::default()
            });
        }
        (r.save)();
    }
    // (Its first turn: how much it reads at once is asked now, so the ring is there while it works.)
    if r.chat.borrow().code.as_ref().is_none_or(|c| c.context.is_none()) {
        let t = t.clone();
        go(async move {
            let u = control(&t, json!({ "subtype": "get_context_usage" }), 10_000).await;
            let Some(c) = u.as_ref().and_then(context_of) else { return };
            let settled = t.settled();
            let mut chat = t.r.chat.borrow_mut();
            if let Some(code) = chat.code.as_mut().filter(|c| c.context.is_none() && !settled) {
                code.context = Some(c.clone());
                drop(chat);
                (t.r.send)(ChatEvent::Context { context: c });
            }
        });
    }
}

/// The model's words and thinking as they stream, and the tool calls as they start.
pub fn streamed(t: &Rc<Turn>, ev: &Value) {
    let e = &ev["event"];
    let own = !js::truthy(&ev["parent_tool_use_id"]);
    let kind = e["type"].as_str().unwrap_or("");
    // (A helper's own words aren't the answer: what it found comes back as its step's result.)
    if kind == "message_start" && own {
        let mut s = t.s.borrow_mut();
        if let Some(id) = e["message"]["id"].as_str().filter(|i| !i.is_empty()) {
            s.streamed.insert(id.into());
        }
        s.gap = true;
    } else if kind == "content_block_start" && e["content_block"]["type"] == "tool_use" {
        let b = &e["content_block"];
        let id = step_of(t, &js::text(&b["id"]), &js::text(&b["name"]), &b["input"], &ev["parent_tool_use_id"]);
        show(t, &id);
    } else if kind == "content_block_delta" && own {
        let d = &e["delta"];
        let any = ["thinking", "text", "partial_json"].iter().map(|k| &d[*k]).find(|v| js::truthy(v));
        t.s.borrow_mut().chars += any.map_or(0, |v| js::len(&js::text(v)));
        if d["type"] == "thinking_delta" {
            if let Some(th) = d["thinking"].as_str().filter(|s| !s.is_empty()) {
                (t.r.grow)(Flow::Thinking, th);
            }
        }
        if d["type"] == "text_delta" {
            if let Some(text) = d["text"].as_str().filter(|s| !s.is_empty()) {
                // (Text after a pause for another request to the model, with no step in between: a new paragraph.)
                let gap = t.s.borrow().gap;
                let after_text =
                    matches!(t.r.parts.borrow().last(), Some(Part::Text { text }) if !js::trim(text).is_empty());
                if gap && after_text {
                    (t.r.grow)(Flow::Text, &format!("\n\n{text}"));
                } else {
                    (t.r.grow)(Flow::Text, text);
                }
                t.s.borrow_mut().gap = false;
            }
        }
    }
}

/// One of the model's answers, whole: how much it read, where it is in the session, its calls, and its words when
/// they weren't streamed.
pub fn assistant(t: &Rc<Turn>, ev: &Value) {
    let r = &t.r;
    let own = !js::truthy(&ev["parent_tool_use_id"]);
    let msg = &ev["message"];
    let synthetic = msg["model"] == "<synthetic>";
    // (Where this answer is in the session, so the conversation can go on from it later: CodeState.fork.)
    {
        let mut chat = r.chat.borrow_mut();
        let session = chat.code.as_ref().and_then(|c| c.session.clone());
        if let (true, Some(uuid), Some(session)) = (own, ev["uuid"].as_str(), session) {
            if let Some(reply) = chat.messages.last_mut().filter(|m| m.role == Role::Assistant) {
                reply.resume = Some(Resume { session, at: uuid.into() });
            }
        }
    }
    // How much it read for this answer: the ring fills while it works (the parts are counted when the turn ends).
    let was = r.chat.borrow().code.as_ref().and_then(|c| c.context.clone());
    let usage = &msg["usage"];
    if let (true, Some(was)) = (js::truthy(usage), was) {
        if own && !synthetic {
            let n = |k: &str| {
                let v = js::number(&usage[k]);
                if v.is_nan() { 0.0 } else { v }
            };
            let used = n("input_tokens")
                + n("cache_read_input_tokens")
                + n("cache_creation_input_tokens")
                + n("output_tokens");
            let last = t.s.borrow().last_used;
            if used > 0.0 && (used - last as f64).abs() > was.budget as f64 / 200.0 {
                t.s.borrow_mut().last_used = used as i64;
                (r.send)(ChatEvent::Context { context: crate::shared::types::ContextUse { used: used as i64, ..was } });
            }
            recount(t);
        }
    }
    let message_id = js::text(&msg["id"]);
    for b in msg["content"].as_array().map_or(&[][..], |a| &a[..]) {
        if b["type"] == "tool_use" {
            let id = step_of(t, &js::text(&b["id"]), &js::text(&b["name"]), &b["input"], &ev["parent_tool_use_id"]);
            show(t, &id);
        } else if b["type"] == "text" && js::truthy(&b["text"]) && own && !synthetic {
            // (Not streamed, as some servers do: the text as a whole.)
            if !t.s.borrow().streamed.contains(&message_id) {
                (r.grow)(Flow::Text, &js::text(&b["text"]));
            }
        }
    }
}
