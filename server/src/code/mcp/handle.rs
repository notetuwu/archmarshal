// The line: /mcp/<token> answers the harness's JSON-RPC messages (initialize, ping, tools/list, tools/call), a tool
// call as a stream kept open while it works.
use super::call::call;
use super::common::{Said, Token};
use super::tokens::TOKENS;
use super::tools::{research_tool, tools_of};
use crate::base::reply::{stream, whole};
use crate::base::*;

pub const VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

fn answer_json(status: u16, b: Option<&Value>) -> Handled {
    Ok(Some(match b {
        Some(b) => whole(status, &[("content-type", "application/json")], js::json(b)),
        None => whole(status, &[], ""),
    }))
}

/// /mcp/<token>. None: not one of them.
pub async fn handle_mcp(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/mcp/") else { return Ok(None) };
    let token = rest.split('/').next().unwrap_or("");
    let Some(t) = TOKENS.with_borrow(|all| all.get(token).cloned()) else { return Ok(None) };
    // (What the harness asks a model on this computer: passed on to its server, pass.rs.)
    if let Some(rest) = rest.strip_prefix(token).and_then(|r| r.strip_prefix("/model/")) {
        return super::pass::pass(&t, req, rest).await;
    }
    // (No stream of the server's own, and no session to end.)
    match req.method() {
        "GET" => return Ok(Some(whole(405, &[("allow", "POST")], ""))),
        "DELETE" => return answer_json(200, Some(&json!({}))),
        "POST" => {}
        _ => return Ok(Some(whole(405, &[("allow", "POST")], ""))),
    }
    let parse_error = json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } });
    let Ok(body) = req.bytes(4_000_000).await else { return answer_json(400, Some(&parse_error)) };
    let msg: Value = if body.is_empty() {
        Value::Null
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => return answer_json(400, Some(&parse_error)),
        }
    };
    drop(body);
    // (Several at once aren't sent by the harness; were they, each that asks is answered.)
    let list: Vec<Value> = match &msg {
        Value::Array(a) => a.clone(),
        m => vec![m.clone()],
    };
    let asks: Vec<Value> = list
        .into_iter()
        .filter(|m| m.as_object().is_some_and(|o| o.contains_key("id")) && js::truthy(&m["method"]))
        .collect();
    if asks.is_empty() {
        return answer_json(202, None);
    }
    if asks.len() == 1 && asks[0]["method"] == "tools/call" {
        // A call may wait for another chat for minutes: answered as a stream that is kept open, with its one message
        // at the end.
        let headers =
            [("content-type", "text/event-stream"), ("cache-control", "no-cache"), ("connection", "keep-alive")];
        let (out, r) = stream(200, &headers);
        out.write(": working\n\n");
        let m = asks.into_iter().next().unwrap_or_default();
        go(async move {
            let beat = {
                let out = out.clone();
                every(15_000, move || {
                    out.write(": still working\n\n");
                })
            };
            let said = answer(&t, &m).await;
            beat.stop();
            out.write(format!("event: message\ndata: {}\n\n", js::json(&said)));
        });
        return Ok(Some(r));
    }
    let answers = futures_util::future::join_all(asks.iter().map(|m| answer(&t, m))).await;
    let b = if msg.is_array() { Value::Array(answers) } else { answers.into_iter().next().unwrap_or_default() };
    answer_json(200, Some(&b))
}

fn result(m: &Value, r: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": m["id"], "result": r })
}

async fn answer(t: &Rc<Token>, m: &Value) -> Value {
    let method = js::text(&m["method"]);
    match method.as_str() {
        "initialize" => {
            let asked = js::text(&m["params"]["protocolVersion"]);
            let chat = crate::store::read_chat(&t.chat_id);
            let project = chat.as_ref().is_some_and(|c| c.project.is_some());
            let lp = chat.as_ref().is_some_and(|c| c.r#loop.is_some());
            let version = if VERSIONS.contains(&asked.as_str()) { asked.as_str() } else { VERSIONS[1] };
            // (A model on this computer that got none of Archmarshal's own tools isn't told of them: more_tools.rs.)
            let own = crate::own::own_mcp_tools();
            let none = t.lean.as_deref().is_some_and(|asked| super::more_tools::lean(own, asked).is_empty());
            let instructions = format!(
                "A browser of your own for pages on this computer: open one (browser_open), take a picture of it (browser_screenshot), click, type, press keys and drag (browser_click, browser_type, browser_key, browser_drag), read it (browser_text) and its console (browser_console), ask how something looks exactly (browser_inspect).{}{} {} The user sees every such call live.",
                if project && !none {
                    " The other chats of the user's project: see them (chats_list), message one (chat_send), start a new one as a worker (chat_start, with a model from models_list), read one's answer (chat_read)."
                } else {
                    ""
                },
                if lp {
                    " Keep going: note what you assumed (loop_note), say which items are met (loop_item), and when all are (loop_done)."
                } else {
                    ""
                },
                if none { String::new() } else { crate::own::own_guide(crate::own::Kind::Code) }
            );
            result(
                m,
                json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": {} },
                    "serverInfo": {
                        "name": "archmarshal",
                        "title": "Archmarshal: a browser, and this project's chats",
                        "version": "1.1.0",
                    },
                    "instructions": instructions,
                }),
            )
        }
        "ping" => result(m, json!({})),
        "tools/list" => {
            let chat = crate::store::read_chat(&t.chat_id);
            let mut tools = tools_of(chat.as_ref(), t.lean.as_deref());
            if crate::code::shown::shown_of(&t.chat_id).is_some() {
                tools.push(crate::code::shown::confirm_tool());
                tools.push(crate::code::shown::review_tool());
                tools.push(crate::code::shown::brief_tool());
            }
            if t.research.borrow().is_some() {
                tools.push(research_tool());
            }
            result(m, json!({ "tools": tools }))
        }
        "tools/call" => {
            let p = &m["params"];
            let name = if js::truthy(&p["name"]) { js::text(&p["name"]) } else { String::new() };
            let args = if js::truthy(&p["arguments"]) { p["arguments"].clone() } else { json!({}) };
            let use_id = &p["_meta"]["claudecode/toolUseId"];
            let use_id = if js::truthy(use_id) { js::text(use_id) } else { String::new() };
            match call(t, &name, &args, &use_id).await {
                Ok(Said::Text(s)) => result(m, json!({ "content": [{ "type": "text", "text": s }] })),
                Ok(Said::Blocks(b)) => result(m, json!({ "content": b })),
                Err(e) => {
                    let text = if e.is("Refused") { e.message } else { format!("That didn't work: {}", e.message) };
                    result(m, json!({ "content": [{ "type": "text", "text": text }], "isError": true }))
                }
            }
        }
        _ => {
            json!({ "jsonrpc": "2.0", "id": m["id"], "error": { "code": -32601, "message": format!("Method not found: {}", method) } })
        }
    }
}
