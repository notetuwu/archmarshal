// The chats (/api/chats/…): the list, one chat, summarizing, forking, renaming, deleting; and one turn of a chat
// (/api/chat).
use super::respond::{error, json};
use crate::base::{Handled, Map, Rc, Req, Signal, Value, js, json, reply};
use crate::shared::projects::RunState;
use crate::shared::step_cut::{chat_for_page, step_in};
use crate::shared::types::{Chat, ChatEvent, Part, Role};
use crate::store::{list_chats, read_chat, write_chat};
use std::cell::RefCell;

fn working(chat_id: &str, also: &[RunState]) -> bool {
    crate::runs::run_states()
        .iter()
        .any(|s| s.chat_id == chat_id && s.state != RunState::Idle && !also.contains(&s.state))
}
fn add_summary(c: &mut Chat, text: String) {
    if let Some(last) = c.messages.last_mut().filter(|m| m.role == Role::Assistant) {
        last.parts.get_or_insert_with(Vec::new).push(Part::Summary { text });
    }
}

pub async fn chat_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/chats" && method == "GET" {
        return json(200, &list_chats(&req.q("q")));
    }
    // Summarize the older messages now (the ring in the message box), rather than when the context is full.
    if let Some(m) = re!(r"^/api/chats/([\w-]+)/compact$").captures(p).filter(|_| method == "POST") {
        let b = req.json().await?;
        let (c, found) = (read_chat(&m[1]), crate::ai::find_model(&b.get("model").map(js::text).unwrap_or_default()));
        let (Some(c), Some(found)) = (c, found) else { return error(400, "A chat and a model are needed") };
        let id = c.id.clone();
        let chat = Rc::new(RefCell::new(c));
        // A chat in code mode: its conversation is the harness's, which summarizes it itself (its /compact).
        if b.get("code") == Some(&Value::Bool(true)) {
            if working(&id, &[]) {
                return error(409, "It's working right now: summarize when it's through.");
            }
            let keep = b.get("keep").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default();
            let keep = js::cut(&keep, 2000);
            let signal = Signal::timeout(600_000);
            let r =
                match crate::code::harness::compact_code(&chat, &found, &signal, Some(keep).filter(|k| !k.is_empty()))
                    .await
                {
                    Ok(r) => r,
                    Err(e) => return error(400, &e.message),
                };
            let mut now = read_chat(&id).unwrap_or_else(|| chat.borrow().clone());
            let summary = if !r.summary.is_empty() {
                r.summary.clone()
            } else {
                let more = match &r.context {
                    Some(c) if r.before != 0 => format!(
                        ": about {} tokens before, {} now",
                        js::grouped(r.before as f64),
                        js::grouped(c.used as f64)
                    ),
                    _ => String::new(),
                };
                format!("Claude Code summarized the conversation so far{more}.")
            };
            if let Some(code) = now.code.as_mut() {
                code.session = Some(r.session.clone());
                if r.context.is_some() {
                    code.context = r.context.clone();
                }
            }
            add_summary(&mut now, summary.clone());
            write_chat(&now)?;
            let context = r.context.clone().or_else(|| now.code.as_ref().and_then(|c| c.context.clone()));
            return json(200, &json!({ "done": true, "summary": summary, "context": context }));
        }
        let done = crate::chat::compact_chat(&chat, &found, &Signal::timeout(180_000), Some(1)).await?;
        let mut c = chat.borrow().clone();
        if done {
            let s = c.summary.clone().unwrap_or_default();
            add_summary(&mut c, s);
            write_chat(&c)?;
        }
        let context = crate::chat::context_use(&c, &found.provider, None, None);
        return json(
            200,
            &json!({ "done": done, "summary": c.summary.clone().unwrap_or_default(), "context": context }),
        );
    }
    // Continue in a new chat from here: the chat up to that message, as a new chat (of its project, when it's in one).
    if let Some(m) = re!(r"^/api/chats/([\w-]+)/fork$").captures(p).filter(|_| method == "POST") {
        let c = read_chat(&m[1]);
        let at = js::number(req.json().await?.get("at").unwrap_or(&Value::Null));
        let ok = at.fract() == 0.0 && at.is_finite() && at >= 0.0;
        let Some(c) = c.filter(|c| ok && (at as usize) < c.messages.len()) else {
            return error(400, "That message isn't in the chat (any more).");
        };
        if working(&c.id, &[RunState::Error]) {
            return error(409, "It's working right now: wait until it's through.");
        }
        let made = async {
            let into = match c.project.as_deref().filter(|p| crate::projects::read_project(p).is_some()) {
                Some(project) => {
                    let o = crate::projects::NewChat {
                        allow: c.code.as_ref().map(|c| c.allow.clone()),
                        ..Default::default()
                    };
                    read_chat(&crate::projects::new_project_chat(project, o).await?)
                }
                None => None,
            };
            let made = crate::chat::fork_chat(&c, at as i64, into)?;
            write_chat(&made)?;
            Ok::<_, crate::base::Fail>(made)
        };
        return match made.await {
            Ok(made) => {
                let mut v = json!({ "chatId": made.id });
                if let Some(p) = made.project {
                    v["project"] = p.into();
                }
                json(200, &v)
            }
            Err(e) => error(400, &e.message),
        };
    }
    let one = re!(r"^/api/chats/([\w-]+)$").captures(p).map(|m| m[1].to_string());
    // (?model=…: with how full that model's context is with this chat.)
    if let Some(id) = one.as_deref().filter(|_| method == "GET") {
        let Some(c) = read_chat(id) else { return error(404, "No such chat") };
        #[derive(serde::Serialize)]
        struct Sent<'a> {
            #[serde(flatten)]
            chat: crate::shared::step_cut::PageChat<'a>,
            #[serde(skip_serializing_if = "Option::is_none")]
            context: Option<crate::shared::types::ContextUse>,
        }
        let context = crate::ai::find_model(&req.q("model"))
            .map(|found| crate::chat::context_use(&c, &found.provider, None, None));
        return json(200, &Sent { chat: chat_for_page(&c), context });
    }
    // One step's output and command in full, which the chat above was sent cut (shared::step_cut): from the turn that
    // runs now, else from the chat on disk.
    if let Some(m) = re!(r"^/api/chats/([\w-]+)/steps/([^/]+)$").captures(p).filter(|_| method == "GET") {
        let id = js::decode(&m[2]).ok_or_else(|| crate::base::Fail::new("URI malformed"))?;
        let on_disk;
        let s = match crate::runs::live_step(&m[1], &id) {
            Some(s) => Some(s),
            None => {
                on_disk = read_chat(&m[1]);
                on_disk.as_ref().and_then(|c| step_in(&c.messages, &id)).cloned()
            }
        };
        let Some(s) = s else { return error(404, "No such step") };
        let mut v = Map::new();
        if let Some(o) = s.output {
            v.insert("output".into(), o.into());
        }
        if let Some(c) = s.command {
            v.insert("command".into(), c.into());
        }
        return json(200, &v);
    }
    // (Everything of it: its copy, its project's list, Keep going's pictures, its browser. Refused while it works.)
    if let Some(id) = one.as_deref().filter(|_| method == "DELETE") {
        crate::projects::delete_chat_fully(id).await?;
        return json(200, &json!({ "ok": true }));
    }
    if let Some(id) = one.as_deref().filter(|_| method == "PATCH") {
        let c = read_chat(id);
        let given = req.json().await?.get("title").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default();
        let title = js::cut(js::trim(&given), 80).to_string();
        let Some(mut c) = c.filter(|_| !title.is_empty()) else { return error(400, "A chat and a title are needed") };
        c.title = title;
        write_chat(&c)?;
        return json(200, &json!({ "ok": true }));
    }
    // One turn of the chat, streamed as one JSON object per line. The turn itself runs on the server by itself (runs):
    // this is its start and a first look at it, so a page that goes away (closed, reloaded) doesn't stop it. Stopping
    // is POST /api/runs/<chat>/stop.
    if p == "/api/chat" && method == "POST" {
        let fail = |error: String| {
            let (out, r) = reply::stream(
                200,
                &[("content-type", "application/x-ndjson; charset=utf-8"), ("cache-control", "no-cache")],
            );
            out.line(&ChatEvent::Error { error });
            Ok(Some(r))
        };
        let turn = match crate::runs::turn_of(&req.json().await?) {
            Ok(t) => t,
            Err(e) if e == "Nothing to send" => return error(400, &e),
            Err(e) => return fail(e),
        };
        return match crate::runs::start_run(turn, Vec::new()).await {
            Ok(chat_id) => Ok(Some(crate::runs::watch_run(&chat_id))),
            Err(e) => fail(e.message),
        };
    }
    Ok(None)
}
