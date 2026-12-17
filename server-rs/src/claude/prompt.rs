// What Claude Code is told for one answer: the tools in its system prompt (called in a small text block) and the
// conversation as one text.
use crate::ai::ToolDef;
use crate::base::js;
use crate::shared::types::{ModelMessage, ModelRole};
use serde_json::json;

pub const OPEN: &str = "<tool_call>";
pub const CLOSE: &str = "</tool_call>";

pub fn tool_guide(tools: &[ToolDef]) -> String {
    let each: Vec<String> = tools
        .iter()
        .map(|t| format!("## {}\n{}\nArguments (JSON Schema): {}", t.name, t.description, js::json(&t.parameters)))
        .collect();
    format!(
        "

# Tools
You can call the tools below. To call one, write a block exactly like this, with the JSON on one line:
{OPEN}{{\"name\": \"tool_name\", \"args\": {{\"key\": \"value\"}}}}{CLOSE}
You may write a short sentence before it, and several blocks to call several tools at once. After the blocks, stop: the results come in the next message, and you go on from there. Never write a tool's result yourself, and never mention this format to the user. Without a block, your reply is the final answer.

{}",
        each.join("\n\n")
    )
}

/// The conversation as one text for the CLI (it takes a prompt, not a list of messages).
pub fn transcript(messages: &[&ModelMessage]) -> String {
    if let [m] = messages
        && m.role == ModelRole::User
    {
        return m.content.clone();
    }
    let last = messages.len().saturating_sub(1);
    let said: Vec<String> = messages
        .iter()
        .enumerate()
        .map(|(i, m)| match m.role {
            ModelRole::User => {
                let n = m.images.as_ref().map_or(0, Vec::len);
                let pics = if n > 0 {
                    let s = if n == 1 { "" } else { "s" };
                    let gone = if i == last { "" } else { ", no longer shown" };
                    format!("\n({n} picture{s} attached{gone})")
                } else {
                    String::new()
                };
                format!("[User]\n{}{pics}", m.content)
            }
            ModelRole::Tool => format!(
                "[Result of {}]\n{}",
                m.tool_name.as_deref().filter(|n| !n.is_empty()).unwrap_or("the tool"),
                m.content
            ),
            _ => {
                let calls: String = m
                    .tool_calls
                    .iter()
                    .flatten()
                    .map(|c| format!("\n{OPEN}{}{CLOSE}", js::json(&json!({ "name": c.name, "args": c.args }))))
                    .collect();
                format!("[Assistant]\n{}{calls}", m.content)
            }
        })
        .collect();
    format!("The conversation so far:\n\n{}\n\nWrite the assistant's next reply.", said.join("\n\n"))
}
