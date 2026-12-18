// Which tools a chat is given: the models list, deep research, the browser's, the loop's, and Archmarshal's own.
use super::browser_tools::browser_tools;
use super::common::str_arg as s;
use crate::base::*;
use crate::shared::types::Chat;

// (The chats' own tools, chats_list, chat_read, chat_send, chat_start, are Archmarshal's own now: own/chats.)
pub fn models_tool() -> Value {
    json!({
        "name": "models_list",
        "description": "The models a new chat can be started with: id, name, whether it runs on this computer (free, private, slower) and whether it can code (only those can be used for chat_start in a project).",
        "inputSchema": { "type": "object", "properties": {} },
    })
}
pub fn research_tool() -> Value {
    json!({
        "name": "deep_research",
        "description": "Has a question researched on the web: several searches, the best pages read, notes taken from each. Takes minutes and answers with the notes, numbered by source. Only for this message, and once. Look at the project first, so that the context says what matters.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "question": s("The question to research, complete: it's all the researcher knows besides the context."),
                "context": s("What of the project bears on it, in a few sentences: what it is, languages, libraries and their versions, how it does this now, what the limits are. No secrets, keys, or names of people or customers."),
            },
            "required": ["question", "context"],
        },
    })
}
/// Keep going (shared/loops): what the builder says to the loop instead of to the person.
pub fn loop_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "loop_note",
            "description": "Writes down something for the person to read later, instead of asking them (nobody is there to answer). kind \"assumption\": you had to decide something yourself; say what and why. kind \"question\": something only they can answer; it is shown to them at the end. Then go on with the work. Example: {\"kind\": \"assumption\", \"text\": \"Prices are in euros: the sample data uses €.\"}.",
            "inputSchema": {
                "type": "object",
                "properties": { "kind": { "type": "string", "enum": ["assumption", "question"] }, "text": s("One or two sentences.") },
                "required": ["kind", "text"],
            },
        }),
        json!({
            "name": "loop_item",
            "description": "Says that an item of the checklist is met (or not met after all), with what shows it: a test's name, a picture's name, what the console says. Call it when you have checked the item, not when you have only written the code. Your word doesn't close the item: the checks and the judge decide after the round. Example: {\"id\": \"3\", \"done\": true, \"evidence\": \"Picture r2-1.png shows the list with three items; npm test passes (list.test.js).\"}.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": s("The item's id, as in the checklist."),
                    "done": { "type": "boolean", "description": "true: met. false: not met (yet, or any more)." },
                    "evidence": s("What shows it, in a sentence."),
                },
                "required": ["id", "done", "evidence"],
            },
        }),
        json!({
            "name": "loop_done",
            "description": "Says that you believe every item of the checklist is met. Call it only after you have run and looked at what you built. Then end your turn: the checks and the judge look next, and you are told what they found. Example: {\"summary\": \"All 8 items met: the list, adding and removing work, tests pass, no console errors.\"}.",
            "inputSchema": {
                "type": "object",
                "properties": { "summary": s("What was built and what shows that it's done, in a sentence or two.") },
                "required": ["summary"],
            },
        }),
    ]
}
/// Archmarshal's own tools (own/tools: its projects and chats), for every code chat; one that keeps going, where
/// nobody is there to be asked, only gets the chats' tools that do its own work without asking.
fn own_for(chat: Option<&Chat>) -> Vec<Value> {
    let all = crate::own::own_mcp_tools();
    if chat.is_some_and(|c| c.r#loop.is_some()) {
        let unasked = crate::own::unasked_chat_tools();
        return all
            .into_iter()
            .filter(|t| t["name"].as_str().is_some_and(|n| unasked.iter().any(|u| u == n)))
            .collect();
    }
    all
}
/// The tools one chat is given. (A name Archmarshal's own tools have too, models_list, is theirs: it isn't listed
/// twice. A chat that keeps going gets only its own few of those, so there the one here stays.) `lean`: the person's
/// message, for a model on this computer (more_tools.rs).
pub fn tools_of(chat: Option<&Chat>, lean: Option<&str>) -> Vec<Value> {
    let own = own_for(chat);
    let own = match lean {
        Some(asked) => super::more_tools::lean(own, asked),
        None => own,
    };
    let mut out = vec![];
    if chat.is_some_and(|c| c.project.is_some()) {
        let m = models_tool();
        if !own.iter().any(|t| t["name"] == m["name"]) {
            out.push(m);
        }
    }
    out.extend(browser_tools());
    out.extend(super::more_tools::hands_tools());
    if chat.is_some_and(|c| c.r#loop.is_some()) {
        out.extend(loop_tools());
    }
    out.extend(own);
    out
}
