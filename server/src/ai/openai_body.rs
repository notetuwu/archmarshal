// What a server that speaks the OpenAI chat API is sent: the conversation's messages in its words, and the rest of the
// request (openai.rs asks it).
use super::ollama::Tool;
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole, StrataEffort, ToolCall};
use serde::Serialize;

#[derive(Serialize)]
pub struct Fun<'a> {
    name: &'a str,
    arguments: String,
}
#[derive(Serialize)]
pub struct Call<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    kind: &'static str,
    function: Fun<'a>,
    /// What the service gave with the call and wants back with it (gemini.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    extra_content: Option<Value>,
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Content<'a> {
    Text(Option<&'a str>),
    Parts(Vec<Value>),
}
#[derive(Serialize)]
pub struct Message<'a> {
    role: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_call_id: Option<&'a str>,
    content: Content<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_calls: Option<Vec<Call<'a>>>,
}
/// A message as the API takes it. `extra`: what goes with its tool calls, by their place, where the service wants it.
pub fn message(m: &ModelMessage, extra: impl Fn(usize, &ToolCall) -> Option<Value>) -> Message<'_> {
    let role = m.role.as_str();
    let plain = Message { role, tool_call_id: None, content: Content::Text(Some(&m.content)), tool_calls: None };
    match (m.tool_calls.as_deref(), m.images.as_deref()) {
        (Some(calls), _) if m.role == ModelRole::Assistant && !calls.is_empty() => Message {
            content: Content::Text(Some(m.content.as_str()).filter(|c| !c.is_empty())),
            tool_calls: Some(
                calls
                    .iter()
                    .enumerate()
                    .map(|(i, c)| Call {
                        id: &c.id,
                        kind: "function",
                        function: Fun { name: &c.name, arguments: js::json(&c.args) },
                        extra_content: extra(i, c),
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
pub struct Body<'a> {
    pub model: &'a str,
    pub messages: Vec<Message<'a>>,
    pub stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<Tool<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_tokens: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_template_kwargs: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning_effort: Option<StrataEffort>,
}
