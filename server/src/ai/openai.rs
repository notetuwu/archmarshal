// Asking a model through the OpenAI chat API (Strata, Basalt, other servers, services with a key): the answer streams in, with its thinking and the tool calls pieced together.
use super::http::{auth, fail_with, fetch_err, lines};
use super::ollama::{Tool, tools};
use super::{Answer, Ask, ToolCall};
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::{CloudId, ModelMessage, ModelRole, StrataEffort};
use futures_util::StreamExt;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
struct Fun<'a> {
    name: &'a str,
    arguments: String,
}
#[derive(Serialize)]
struct Call<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    kind: &'static str,
    function: Fun<'a>,
}
#[derive(Serialize)]
#[serde(untagged)]
enum Content<'a> {
    Text(Option<&'a str>),
    Parts(Vec<Value>),
}
#[derive(Serialize)]
struct Message<'a> {
    role: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_call_id: Option<&'a str>,
    content: Content<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_calls: Option<Vec<Call<'a>>>,
}
fn message(m: &ModelMessage) -> Message<'_> {
    let role = m.role.as_str();
    let plain = Message { role, tool_call_id: None, content: Content::Text(Some(&m.content)), tool_calls: None };
    match (m.tool_calls.as_deref(), m.images.as_deref()) {
        (Some(calls), _) if m.role == ModelRole::Assistant && !calls.is_empty() => Message {
            content: Content::Text(Some(m.content.as_str()).filter(|c| !c.is_empty())),
            tool_calls: Some(
                calls
                    .iter()
                    .map(|c| Call {
                        id: &c.id,
                        kind: "function",
                        function: Fun { name: &c.name, arguments: js::json(&c.args) },
                    })
                    .collect(),
            ),
            ..plain
        },
        _ if m.role == ModelRole::Tool => Message { tool_call_id: m.tool_call_id.as_deref(), ..plain },
        (_, Some(images)) if !images.is_empty() => {
            let mut parts = vec![json!({ "type": "text", "text": m.content })];
            for i in images {
                let url = format!("data:{};base64,{}", i.kind, i.data);
                parts.push(json!({ "type": "image_url", "image_url": { "url": url } }));
            }
            Message { content: Content::Parts(parts), ..plain }
        }
        _ => plain,
    }
}
#[derive(Serialize)]
struct Body<'a> {
    model: &'a str,
    messages: Vec<Message<'a>>,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<Tool<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chat_template_kwargs: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reasoning_effort: Option<StrataEffort>,
}

#[derive(Default)]
struct Slot {
    id: String,
    name: String,
    args: String,
}
pub async fn ask_openai(a: Ask) -> Res<Answer> {
    if a.provider.id != "basalt" {
        return ask_server(a).await;
    }
    // (Basalt serves one pack at a time too, and its errors are said in words a person can act on.)
    crate::basalt::basalt_ready(&a.model, Some(&a.signal)).await?;
    ask_server(a).await.map_err(|e| Fail { message: crate::basalt::plain_error(&e.message), ..e })
}
async fn ask_server(a: Ask) -> Res<Answer> {
    let strata = a.provider.id == "strata";
    let basalt = a.provider.id == "basalt";
    let set = || crate::store::read_settings().ai.clone();
    let effort = a.level.unwrap_or_else(|| if basalt { set().basalt_effort } else { set().strata_effort });
    let effort = if basalt && effort == StrataEffort::Off { StrataEffort::Low } else { effort }; // (Mistral always thinks)
    // (Strata serves one model at a time: this one is started first when it isn't the one running.)
    if strata {
        crate::strata::strata_ready(&a.model, Some(&a.signal)).await?;
    }
    let body = Body {
        model: &a.model,
        messages: a.messages.iter().map(message).collect(),
        stream: true,
        tools: tools(&a.tools),
        // (Strata answers a request without sampling settings at the model card's temperature of 1.0, and its release
        // notes say a reply then sometimes skips a tool call: with tools, a lower one is asked for.)
        temperature: (strata && !a.tools.is_empty()).then_some(0.6),
        max_tokens: a.most.filter(|n| *n != 0),
        // (Local servers are llama.cpp's kind: this keeps a thinking model from thinking when it was told not to, as
        // for code completion. Online services have no such switch. Strata is told the level with every request, so
        // a change counts from the next message, without a new start.)
        chat_template_kwargs: ((a.no_think || (strata && effort == StrataEffort::Off))
            && a.provider.place != ModelPlace::Online)
            .then(|| json!({ "enable_thinking": false })),
        reasoning_effort: None,
    };
    let body = Body {
        reasoning_effort: ((strata || basalt) && body.chat_template_kwargs.is_none()).then_some(effort),
        ..body
    };
    let mut r = client::http()
        .post(format!("{}/chat/completions", a.provider.base_url))
        .header("Content-Type", "application/json")
        .body(js::json(&body));
    drop(body);
    for (k, v) in auth(&a.provider) {
        r = r.header(k, v);
    }
    let res = a.signal.race(r.send()).await?.map_err(fetch_err)?;
    // (A Gemini key's requests a day are limited per model, and Google doesn't say how many were made: counted here.)
    if a.provider.cloud == Some(CloudId::Gemini) && res.status().is_success() {
        crate::usage::count_gemini(&a.model);
    }
    if !res.status().is_success() {
        return Err(a.signal.race(fail_with(res)).await?);
    }
    let mut out = Answer::default();
    let mut calls: BTreeMap<u64, Slot> = BTreeMap::new();
    let mut hold = super::leaked::Hold::default();
    let mut said = lines(res);
    while let Some(line) = a.signal.race(said.next()).await? {
        let line = line?;
        let Some(data) = line.strip_prefix("data:") else { continue };
        let data = js::trim(data);
        if data == "[DONE]" {
            break;
        }
        let Ok(d) = serde_json::from_str::<Value>(data) else { continue };
        if let Some(e) = d.get("error").filter(|e| js::truthy(e)) {
            let m = e.get("message").filter(|m| js::truthy(m)).unwrap_or(e);
            bail!("{}", js::text(m));
        }
        let delta = d.pointer("/choices/0/delta").filter(|x| js::truthy(x)).cloned().unwrap_or(Value::Null);
        let thought = delta.get("reasoning_content").filter(|x| js::truthy(x)).or_else(|| delta.get("reasoning"));
        if let Some(Value::String(t)) = thought.filter(|t| js::truthy(t)) {
            (a.on_thinking)(t);
        }
        if let Some(Value::String(c)) = delta.get("content").filter(|c| js::truthy(c)) {
            out.text.push_str(c);
            // (A tool call written into the text is held back, and taken for a call below: leaked.rs.)
            let shown = hold.next(&out.text);
            if !shown.is_empty() {
                (a.on_text)(shown);
            }
        }
        for c in delta.get("tool_calls").and_then(Value::as_array).into_iter().flatten() {
            let slot = calls.entry(c.get("index").and_then(Value::as_u64).unwrap_or(0)).or_default();
            if let Some(id) = c.get("id").filter(|x| js::truthy(x)) {
                slot.id = js::text(id);
            }
            if let Some(n) = c.pointer("/function/name").filter(|x| js::truthy(x)) {
                slot.name.push_str(&js::text(n));
            }
            if let Some(x) = c.pointer("/function/arguments").filter(|x| js::truthy(x)) {
                slot.args.push_str(&js::text(x));
            }
        }
    }
    for c in calls.into_values().filter(|c| !c.name.is_empty()) {
        // (Arguments that can't be read are left empty: the tool says what's missing.)
        let text = if c.args.is_empty() { "{}" } else { &c.args };
        let args = serde_json::from_str::<Value>(text).ok().and_then(|v| v.as_object().cloned()).unwrap_or_default();
        let id = if c.id.is_empty() { js::uuid()[..8].to_string() } else { c.id };
        out.tool_calls.push(ToolCall { id, name: c.name, args });
    }
    if out.tool_calls.is_empty() && out.text.contains("<tool_call>") && !a.tools.is_empty() {
        (out.text, out.tool_calls) = super::leaked::calls(&out.text);
    }
    Ok(out)
}
