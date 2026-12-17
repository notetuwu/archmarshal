// What the harness writes, line by line: its session, the model's words and thinking as they stream, the tool calls
// and their results, our messages it took up, its questions (control requests) and its result.
use super::super::context::context_of;
use super::ask::ask;
use super::done::done;
use super::hooks::hook;
use super::life::{cut_off, end, recount};
use super::state::Turn;
use super::steps::step_of;
use super::talk::{control, show, write};
use crate::base::*;
use crate::chat::Flow;
use crate::shared::code::CodeState;
use crate::shared::types::{ChatEvent, Part, Resume, Role};

/// One line the harness wrote (a JSON object).
pub fn line(t: &Rc<Turn>, text: &[u8]) {
    let Ok(ev) = serde_json::from_slice::<Value>(text) else { return };
    let r = &t.r;
    let (kind, sub) = (ev["type"].as_str().unwrap_or(""), ev["subtype"].as_str().unwrap_or(""));
    match kind {
        "system" if sub == "background_tasks_changed" => {
            let bg: Vec<(String, String)> = ev["tasks"]
                .as_array()
                .map_or(&[][..], |a| &a[..])
                .iter()
                .map(|j| {
                    let id = if js::truthy(&j["task_id"]) { js::text(&j["task_id"]) } else { String::new() };
                    let what = &j["description"];
                    (id, if js::truthy(what) { js::text(what) } else { "a background task".into() })
                })
                .collect();
            let mut s = t.s.borrow_mut();
            s.bg = bg;
            if let Some(q) = s.bg_quiet.take() {
                q.stop();
            }
            // (The last one finished: its turn should start now. If none does, the run ends after a while all the same.)
            if s.bg.is_empty() && s.idle {
                let t2 = t.clone();
                s.bg_quiet = Some(after(30_000, move || {
                    if t2.nothing_waits() {
                        end(&t2);
                    }
                }));
            }
        }
        "system" if sub == "task_notification" => {
            // (A job finished: the harness takes it up in a turn of its own, which is under way from here.)
            let mut s = t.s.borrow_mut();
            s.idle = false;
            if let Some(q) = s.bg_quiet.take() {
                q.stop();
            }
        }
        "system" if sub == "init" => init(t, &ev),
        "stream_event" => streamed(t, &ev),
        "assistant" => assistant(t, &ev),
        "user" if js::truthy(&ev["isReplay"]) => {
            // The harness has given the model one of our messages: one the person sent meanwhile shows in the answer.
            let uuid = if js::truthy(&ev["uuid"]) { js::text(&ev["uuid"]) } else { String::new() };
            let (q, was_cut) = {
                let mut s = t.s.borrow_mut();
                let q = s.sent.get(&uuid).cloned().flatten();
                s.untaken.retain(|u| *u != uuid);
                s.idle = false;
                (q, std::mem::replace(&mut s.interrupted, false))
            };
            if was_cut {
                cut_off(t);
            }
            if let Some(q) = q {
                (t.picked_up)(q);
                t.s.borrow_mut().gap = false;
            }
        }
        "control_response" => {
            let res = &ev["response"];
            let id = if js::truthy(&res["request_id"]) { js::text(&res["request_id"]) } else { String::new() };
            let waiting = t.s.borrow_mut().asks.remove(&id);
            if let Some(w) = waiting {
                let said = if res["subtype"] == "success" {
                    Some(if res["response"].is_null() { json!({}) } else { res["response"].clone() })
                } else {
                    None
                };
                let _ = w.send(said);
            }
        }
        "user" => {
            let blocks = ev["message"]["content"].as_array().map_or(&[][..], |a| &a[..]);
            let results: Vec<&Value> = blocks.iter().filter(|b| b["type"] == "tool_result").collect();
            let extra = if results.len() == 1 { &ev["tool_use_result"] } else { &Value::Null };
            for b in &results {
                done(t, b, extra);
            }
            if !results.is_empty() && !js::truthy(&ev["parent_tool_use_id"]) {
                recount(t);
            }
        }
        "control_request" => {
            let sub = ev["request"]["subtype"].as_str().unwrap_or("");
            if sub == "can_use_tool" {
                go(ask(t.clone(), ev));
            } else if sub == "hook_callback" && (t.watch.is_some() || t.plan_hooks) {
                hook(t, &ev);
            } else {
                write(
                    t,
                    &json!({
                        "type": "control_response",
                        "response": { "subtype": "error", "request_id": ev["request_id"], "error": "Not supported here." },
                    }),
                );
            }
        }
        "result" => {
            let cut = {
                let mut s = t.s.borrow_mut();
                let mut res = ev;
                res["cut"] = Value::Bool(s.interrupted);
                s.result = Some(res);
                s.idle = true;
                s.interrupted
            };
            if cut {
                cut_off(t);
            }
            // How full its context is now (it says so itself, without asking the model). Then the run ends; with a
            // message of the person's still waiting, the harness goes on with it by itself.
            let t = t.clone();
            go(async move {
                let u = control(&t, json!({ "subtype": "get_context_usage" }), 10_000).await;
                if let Some(c) = u.as_ref().and_then(context_of) {
                    let settled = t.settled();
                    let mut chat = t.r.chat.borrow_mut();
                    if let Some(code) = chat.code.as_mut().filter(|_| !settled) {
                        code.context = Some(c.clone());
                        drop(chat);
                        t.s.borrow_mut().last_used = c.used;
                        (t.r.send)(ChatEvent::Context { context: c });
                        (t.r.save)();
                    }
                }
                if t.nothing_waits() {
                    end(&t);
                }
            });
        }
        _ => {}
    }
    let _ = r;
}

/// The harness's session: kept with the chat; and in its first turn, how much it reads at once.
fn init(t: &Rc<Turn>, ev: &Value) {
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
fn streamed(t: &Rc<Turn>, ev: &Value) {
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
fn assistant(t: &Rc<Turn>, ev: &Value) {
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
