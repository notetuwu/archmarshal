// Asking a model on an Ollama server, through its own API: the answer streams in, with its thinking and tool calls.
use super::http::{auth, fail_with, failure, fetch_err, lines};
use super::{Answer, Ask, ToolCall, ToolDef};
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole, StrataEffort};
use futures_util::StreamExt;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashSet;

thread_local! {
    /// Ollama models that can't have their thinking switched off (found by asking once, as in code/complete.rs).
    static NO_THINK_OFF: RefCell<HashSet<String>> = RefCell::default();
}

#[derive(Serialize)]
struct Fun<'a, A: Serialize> {
    name: &'a str,
    arguments: A,
}
#[derive(Serialize)]
struct Call<'a> {
    function: Fun<'a, &'a Map<String, Value>>,
}
#[derive(Serialize)]
struct Message<'a> {
    role: &'a str,
    content: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_calls: Option<Vec<Call<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_name: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    images: Option<Vec<&'a str>>,
}
fn message(m: &ModelMessage) -> Message<'_> {
    let mut out =
        Message { role: m.role.as_str(), content: &m.content, tool_calls: None, tool_name: None, images: None };
    match m.tool_calls.as_deref() {
        Some(calls) if m.role == ModelRole::Assistant && !calls.is_empty() => {
            out.tool_calls =
                Some(calls.iter().map(|c| Call { function: Fun { name: &c.name, arguments: &c.args } }).collect());
        }
        _ if m.role == ModelRole::Tool => out.tool_name = m.tool_name.as_deref(),
        _ => out.images = m.images.as_deref().filter(|i| !i.is_empty()).map(|i| i.iter().map(|p| &*p.data).collect()),
    }
    out
}
/// A tool as the servers want it.
#[derive(Serialize)]
pub(super) struct Tool<'a> {
    #[serde(rename = "type")]
    kind: &'static str,
    function: Fun2<'a>,
}
#[derive(Serialize)]
pub(super) struct Fun2<'a> {
    name: &'a str,
    description: &'a str,
    parameters: &'a Value,
}
pub(super) fn tools(t: &[ToolDef]) -> Option<Vec<Tool<'_>>> {
    (!t.is_empty()).then(|| {
        t.iter()
            .map(|t| Tool {
                kind: "function",
                function: Fun2 { name: &t.name, description: &t.description, parameters: &t.parameters },
            })
            .collect()
    })
}
#[derive(Serialize)]
struct Body<'a> {
    model: &'a str,
    messages: &'a [Message<'a>],
    stream: bool,
    options: Options,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<Tool<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    think: Option<bool>,
}
#[derive(Serialize)]
struct Options {
    num_ctx: i64,
}

pub async fn ask_ollama(a: Ask) -> Res<Answer> {
    let messages: Vec<Message> = a.messages.iter().map(message).collect();
    crate::local::room_for(&a.provider, &a.model, false).await?;
    let send = |no_think: bool| {
        let body = Body {
            model: &a.model,
            messages: &messages,
            stream: true,
            options: Options { num_ctx: crate::store::read_settings().ai.num_ctx },
            tools: tools(&a.tools),
            think: no_think.then_some(false),
        };
        let mut r = client::http()
            .post(format!("{}/api/chat", a.provider.base_url))
            .header("Content-Type", "application/json")
            .body(js::json(&body));
        for (k, v) in auth(&a.provider) {
            r = r.header(k, v);
        }
        let signal = &a.signal;
        async move { signal.race(r.send()).await?.map_err(fetch_err) }
    };
    let level = a.level.unwrap_or_else(|| crate::store::read_settings().ai.strata_effort);
    let quiet = a.no_think || level == StrataEffort::Off;
    let tried_off = quiet && !NO_THINK_OFF.with_borrow(|n| n.contains(&a.model));
    let mut res = send(tried_off).await?;
    if !res.status().is_success() && tried_off {
        // (A model that can't have its thinking switched off says so: left as it is from then on.)
        let status = res.status();
        let why = a.signal.race(res.text()).await?.unwrap_or_default();
        if !re!(r"(?i)think").is_match(&why) {
            return Err(failure(status, &why));
        }
        NO_THINK_OFF.with_borrow_mut(|n| n.insert(a.model.clone()));
        res = send(false).await?;
    }
    drop(messages);
    if !res.status().is_success() {
        return Err(a.signal.race(fail_with(res)).await?);
    }
    let mut out = Answer::default();
    let mut said = lines(res);
    while let Some(line) = a.signal.race(said.next()).await? {
        let Ok(d) = serde_json::from_str::<Value>(&line?) else { continue };
        if let Some(e) = d.get("error").filter(|e| js::truthy(e)) {
            bail!("{}", js::text(e));
        }
        let m = d.get("message").cloned().unwrap_or(Value::Null);
        if let Some(t) = m.get("thinking").filter(|t| js::truthy(t)) {
            (a.on_thinking)(&js::text(t));
        }
        if let Some(c) = m.get("content").filter(|c| js::truthy(c)) {
            let c = js::text(c);
            out.text.push_str(&c);
            (a.on_text)(&c);
        }
        for c in m.get("tool_calls").and_then(Value::as_array).into_iter().flatten() {
            let f = c.get("function");
            let Some(name) = f.and_then(|f| f.get("name")).filter(|n| js::truthy(n)) else { continue };
            let args = f.and_then(|f| f.get("arguments")).and_then(Value::as_object).cloned().unwrap_or_default();
            out.tool_calls.push(ToolCall { id: js::uuid()[..8].to_string(), name: js::text(name), args, extra: None });
        }
        // It stopped because its context was full, before a word of the answer: it thought the room away (seen with a
        // skill's text in a 16,384-token context). Said, not shown as an empty answer.
        let done = d.get("done").is_some_and(js::truthy);
        if done
            && d.get("done_reason").and_then(Value::as_str) == Some("length")
            && js::trim(&out.text).is_empty()
            && out.tool_calls.is_empty()
        {
            let ctx = js::grouped(crate::store::read_settings().ai.num_ctx as f64);
            bail!(
                "{} used up its room ({ctx} tokens of context) thinking and never got to the answer. Give it more under Settings → Chat → Context for Ollama models, then ask again.",
                a.model
            );
        }
    }
    Ok(out)
}
