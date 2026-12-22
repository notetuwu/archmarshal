// Summarizing a code chat's session now (the harness's own /compact), rather than when its context is full.
use super::context::context_of;
use super::models::{How, answer_room_of, how_of, plain_error, point_at};
use super::processes;
use super::prompts::{system_for, tools_for};
use super::reach::reach;
use super::step_text::result_text;
use crate::ai::Found;
use crate::base::*;
use crate::chat::ChatRef;
use crate::code::{deny_settings, scope_of};
use crate::shared::types::ContextUse;

#[derive(Clone, Debug, Default)]
pub struct Compacted {
    pub context: Option<ContextUse>,
    pub summary: String,
    pub before: i64,
    pub session: String,
}

/// A file of settings for the harness, in the system's temporary folder (removed again by whoever made it).
pub fn temp_file(name: &str, v: &Value) -> Res<String> {
    let f = std::env::temp_dir().join(format!("archmarshal-{name}-{}.json", js::uuid()));
    std::fs::write(&f, js::json(v))?;
    Ok(files::text(f))
}

/// Summarizes a code chat's session now (the harness's own /compact, which the model writes), rather than when its
/// context is full. `keep`: what the summary should hold on to, in the person's words. Says how full it is after.
pub async fn compact_code(chat: &ChatRef, found: &Found, signal: &Signal, keep: Option<&str>) -> Res<Compacted> {
    let bin = crate::claude::find_claude();
    let how = how_of(&found.provider);
    let (Some(bin), Some(how)) = (bin, how) else {
        bail!("This model can't work in a folder, so there is nothing of Claude Code's to summarize.");
    };
    let Some(code) = chat.borrow().code.clone().filter(|c| c.session.is_some()) else {
        bail!("This chat hasn't worked in its folder yet: there is nothing to summarize.");
    };
    reach(found, Some(signal)).await?;
    let (env, model_args) = point_at(found);
    let first = matches!(how, How::Plan | How::Anthropic);
    let local = matches!(how, How::Strata | How::Basalt | How::Ollama);
    // (Started as a turn is, so that what it counts afterwards is what a turn reads.)
    let snapshot = chat.borrow();
    let mcp = crate::code::mcp::mcp_for(&snapshot.id, None, None, None, None);
    let scope = scope_of(&snapshot, &code.folder);
    let deny = deny_settings(&scope);
    let mut temp: Vec<String> = vec![];
    let mut args: Vec<String> = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--strict-mcp-config",
        "--permission-mode",
        "default",
        "--tools",
    ]
    .map(String::from)
    .to_vec();
    args.push(tools_for(code.allow, first, local));
    args.push("--append-system-prompt".into());
    args.push(system_for(&snapshot, code.allow, mcp.is_some(), local, &scope, answer_room_of(&found.provider)));
    args.extend(model_args);
    drop(snapshot);
    let made = (|| -> Res {
        if let Some(m) = &mcp {
            let f = temp_file("mcp", &json!({ "mcpServers": { "archmarshal": { "type": "http", "url": m.url } } }))?;
            temp.push(f.clone());
            args.extend(["--mcp-config".into(), f]);
        }
        for e in &scope.extras {
            args.extend(["--add-dir".into(), e.path.clone()]);
        }
        if let Some(d) = &deny {
            let f = temp_file("settings", d)?;
            temp.push(f.clone());
            args.extend(["--settings".into(), f]);
        }
        Ok(())
    })();
    let session0 = code.session.clone().unwrap_or_default();
    args.extend(["--resume".into(), session0.clone()]);
    let forget = |temp: &[String]| {
        if let Some(m) = &mcp {
            (m.done)();
        }
        for f in temp {
            let _ = std::fs::remove_file(f);
        }
    };
    let h = match made.and_then(|()| processes::start(&bin, &args, &code.folder, &env)) {
        Ok(h) => h,
        Err(e) => {
            forget(&temp);
            bail!("Claude Code couldn't be started: {}", e.message);
        }
    };
    let (input, pid) = (h.input.clone(), h.pid);
    let over = Signal::new();
    processes::kill_on(signal.clone(), over.clone(), pid);
    let keep = js::trim(keep.unwrap_or("")).to_string();
    let text = if keep.is_empty() { "/compact".to_string() } else { format!("/compact {keep}") };
    input.write(&json!({
        "type": "user",
        "message": { "role": "user", "content": [{ "type": "text", "text": text }] },
        "uuid": js::uuid(),
    }));
    let (mut summary, mut before, mut session) = (String::new(), 0i64, session0);
    let (mut result, mut context, mut asked): (Option<Value>, Option<ContextUse>, bool) = (None, None, false);
    let (_, stderr) = h
        .follow(|line| {
            let Ok(ev) = serde_json::from_slice::<Value>(line) else { return };
            let (kind, sub) = (ev["type"].as_str().unwrap_or(""), ev["subtype"].as_str().unwrap_or(""));
            if kind == "system" && sub == "init" && ev["session_id"].is_string() {
                session = js::text(&ev["session_id"]);
            } else if kind == "system" && sub == "compact_boundary" {
                let m = &ev["compact_metadata"];
                let pre = if m["pre_tokens"].is_null() { &m["preTokens"] } else { &m["pre_tokens"] };
                let n = js::number(pre);
                before = if n.is_nan() { 0 } else { n as i64 };
            } else if kind == "user" && summary.is_empty() {
                // (What it keeps of the conversation: it hands that to the model as a message of the person's.)
                let c = &ev["message"]["content"];
                let text = c.as_str().map_or_else(|| result_text(c), String::from);
                let text = js::trim(&text);
                if re!(r"(?i)^This session is being continued").is_match(text) {
                    summary = text.to_string();
                }
            } else if kind == "control_response" && asked {
                let r = &ev["response"];
                context = if r["subtype"] == "success" { context_of(&r["response"]) } else { None };
                processes::end_side(&input, pid);
            } else if kind == "control_request" {
                input.write(&json!({
                    "type": "control_response",
                    "response": { "subtype": "error", "request_id": ev["request_id"], "error": "Not supported here." },
                }));
            } else if kind == "result" {
                result = Some(ev);
                asked = true;
                input.write(&json!({
                    "type": "control_request",
                    "request_id": js::uuid(),
                    "request": { "subtype": "get_context_usage" },
                }));
                let input = input.clone();
                after(10_000, move || processes::end_side(&input, pid));
            }
        })
        .await;
    over.abort("over");
    forget(&temp);
    if signal.aborted() {
        bail!("Stopped");
    }
    let said = processes::last_said(&stderr);
    let Some(result) = result else {
        let why = if said.is_empty() { ".".into() } else { format!(": {said}") };
        bail!("{}", plain_error(&format!("Claude Code stopped without summarizing{why}"), found));
    };
    if js::truthy(&result["is_error"]) {
        let first = &result["errors"].as_array().and_then(|e| e.first().cloned()).unwrap_or(Value::Null);
        let why = [&result["result"], first].into_iter().find(|v| js::truthy(v)).map(js::text);
        let why = why.unwrap_or_else(|| "Claude Code couldn't summarize it.".into());
        bail!("{}", plain_error(&why, found));
    }
    Ok(Compacted { context, summary, before, session })
}
