// Long chats: how full the model's context is, and summarizing the older messages before it overflows.
//
// The whole conversation goes to the model on every turn, so a long one outgrows what the model can read (a local
// model then silently drops the start). Before that happens the older messages are summarized by the model itself and
// only the summary is sent from then on; the last couple of exchanges stay as they are. The page keeps every message.
use super::ChatRef;
use crate::ai::{Ask, Found, ask_model};
use crate::base::*;
use crate::shared::types::{Chat, ContextOf, ContextPart, ContextUse, ModelMessage, ModelRole, Provider, ProviderKind};
use crate::store::read_settings;
use indexmap::IndexMap;

fn images(m: &ModelMessage) -> i64 {
    m.images.as_ref().map_or(0, |i| i.len() as i64)
}
fn tokens(m: &ModelMessage) -> i64 {
    let calls = m.tool_calls.as_ref().map_or(0, |c| js::len(&js::json(c)));
    (js::len(&m.content) + calls).div_ceil(3) as i64 + images(m) * 1600
}
/// What a picture takes: up to 1600 tokens with most models; Strata's reader makes 270 to 450 of any (measured).
fn picture_of(p: &Provider) -> i64 {
    if p.id == "strata" { 450 } else { 1600 }
}
/// Room kept for the instructions, the tools' descriptions and the answer.
const RESERVED: i64 = 5000;

/// `most`: how much a conversation by voice keeps in mind (TalkTurn.most). `base`: what the instructions and the
/// tools take, when it's known.
pub fn context_use(chat: &Chat, provider: &Provider, most: Option<i64>, base: Option<i64>) -> ContextUse {
    // What fills it: the summary of what came before, then the messages since, by who wrote them.
    let summary = (js::len(chat.summary.as_deref().unwrap_or("")) as i64 + 2) / 3;
    let (mut yours, mut answers, mut tools, mut pictures) = (0, 0, 0, 0);
    let mut by_tool: IndexMap<&str, i64> = IndexMap::new();
    let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
    for m in &chat.history[from..] {
        pictures += images(m) * picture_of(provider);
        let text = tokens(m) - images(m) * 1600;
        match m.role {
            ModelRole::Tool => {
                tools += text;
                *by_tool.entry(m.tool_name.as_deref().unwrap_or("a tool")).or_default() += text;
            }
            ModelRole::User => yours += text,
            _ => answers += text,
        }
    }
    let mut of: Vec<ContextOf> =
        by_tool.into_iter().map(|(name, tokens)| ContextOf { name: name.into(), tokens }).collect();
    of.sort_by(|a, b| b.tokens.cmp(&a.tokens));
    of.truncate(8);
    let parts: Vec<ContextPart> = [
        ("Summary of the earlier messages", summary),
        ("Your messages", yours),
        ("Answers", answers),
        ("What your apps' tools returned", tools),
        ("Pictures", pictures),
    ]
    .into_iter()
    .filter(|(_, t)| *t > 0)
    .map(|(name, t)| ContextPart {
        name: name.into(),
        tokens: t,
        of: (name.starts_with("What your apps") && of.len() > 1).then(|| of.clone()),
    })
    .collect();
    // Ollama reads as much as Settings gives it; the services read far more, but long prompts cost money and time.
    // Basalt reads what it was started with.
    let window = match provider.kind {
        ProviderKind::Ollama => (2000 + RESERVED).max(read_settings().ai.num_ctx),
        _ if provider.id == "basalt" => (2000 + RESERVED).max(read_settings().ai.basalt_ctx),
        _ => 0,
    };
    let room = if window > 0 { 2000.max(window - RESERVED.max(base.unwrap_or(0) + 1500)) } else { 60_000 };
    ContextUse {
        used: parts.iter().map(|p| p.tokens).sum(),
        budget: most.map_or(room, |m| m.min(room)),
        parts: Some(parts),
        window: (window > 0).then_some(window),
        harness: None,
    }
}

/// What's said of one entry of the history, for the summary.
fn said_of(m: &ModelMessage) -> String {
    match m.role {
        ModelRole::User => {
            let n = images(m);
            let with = match n {
                0 => String::new(),
                1 => " [with 1 picture]".into(),
                n => format!(" [with {n} pictures]"),
            };
            format!("User: {}{with}", m.content)
        }
        ModelRole::Tool => {
            format!("Result of {}: {}", m.tool_name.as_deref().unwrap_or("undefined"), js::cut(&m.content, 2500))
        }
        _ => {
            let used = match m.tool_calls.as_deref() {
                Some(calls) if !calls.is_empty() => {
                    let each: Vec<String> =
                        calls.iter().map(|c| format!("{}({})", c.name, js::cut(&js::json(&c.args), 400))).collect();
                    format!(" [used {}]", each.join(", "))
                }
                _ => String::new(),
            };
            format!("Assistant: {}{used}", m.content)
        }
    }
}

/// Summarizes the history up to the `keep`-th last message of theirs (never in the middle of a tool call and its
/// result); false when there's nothing older than that.
pub async fn compact_chat(chat: &ChatRef, found: &Found, signal: &Signal, keep: Option<i64>) -> Res<bool> {
    let keep = keep.unwrap_or(2).max(1) as usize;
    // (Said on the island over the screen, while Archmarshal isn't in front.)
    crate::uia::overlay::status(&chat.borrow().id, "Compacting the conversation");
    let (cut, content) = {
        let c = chat.borrow();
        let from = c.summarized.unwrap_or(0).max(0) as usize;
        let theirs: Vec<usize> = c
            .history
            .iter()
            .enumerate()
            .filter(|(i, m)| m.role == ModelRole::User && *i >= from)
            .map(|(i, _)| i)
            .collect();
        let Some(&cut) = theirs.len().checked_sub(keep).and_then(|i| theirs.get(i)) else { return Ok(false) };
        if cut <= from {
            return Ok(false);
        }
        let said: Vec<String> = c.history[from..cut].iter().map(said_of).collect();
        let before = c
            .summary
            .as_deref()
            .filter(|s| !s.is_empty())
            .map_or(String::new(), |s| format!("Summary of what came before:\n{s}\n\n"));
        (
            cut,
            format!(
                "{before}The conversation since:\n\n{}\n\nSummarize all of it in at most 350 words for the assistant who continues it: what the user wants and prefers, every fact, name, date and number that may be needed again, what the tools returned (trips, routes, what was shown to the user or accepted), what was decided, and anything still open. No preamble.",
                said.join("\n\n")
            ),
        )
    };
    let messages = vec![
        ModelMessage {
            role: ModelRole::System,
            content: "You compress conversations so they can be continued later. Write only the summary.".into(),
            ..ModelMessage::default()
        },
        ModelMessage { role: ModelRole::User, content, ..ModelMessage::default() },
    ];
    let answer = ask_model(Ask::plain(found.provider.clone(), &found.model, messages, signal.clone())).await?;
    let text = js::trim(&answer.text);
    if text.is_empty() {
        return Ok(false);
    }
    let mut c = chat.borrow_mut();
    c.summary = Some(text.to_string());
    c.summarized = Some(cut as i64);
    Ok(true)
}
