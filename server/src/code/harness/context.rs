// How full the harness's context is, from what it says of itself (get_context_usage), in this app's words.
use super::common::OURS;
use crate::base::*;
use crate::shared::types::{ContextOf, ContextPart, ContextUse};

/// The harness's own names for what fills the context, in this app's words.
fn part_name(id: &str) -> Option<&'static str> {
    Some(match id {
        "system_prompt" => "Instructions",
        "system_tools" => "Claude Code's tools",
        "mcp_tools" => "The app's own tools",
        "mcp_tools_deferred" => "The app's own tools (read when needed)",
        "memory_files" => "Memory files",
        "custom_agents" => "Helpers' descriptions",
        "skills" => "Skills",
        "messages" => "The conversation",
        _ => return None,
    })
}
/// Math.max(0, Math.round(Number(x) || 0))
fn n(x: &Value) -> i64 {
    let v = js::number(x);
    if v.is_nan() { 0 } else { (v + 0.5).floor().max(0.0) as i64 }
}
fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], |a| &a[..])
}
fn of_list(v: &Value, name: impl Fn(&Value) -> String, tokens: impl Fn(&Value) -> i64) -> Vec<ContextOf> {
    list(v).iter().map(|t| ContextOf { name: name(t), tokens: tokens(t) }).collect()
}
fn tool_name(t: &Value) -> String {
    js::text(&t["name"]).replacen(OURS, "", 1)
}

/// What the harness says of its context (its `get_context_usage`, what its /context shows), as the page shows it: the
/// budget is where it summarizes by itself. None when it didn't say.
pub fn context_of(u: &Value) -> Option<ContextUse> {
    let cats = list(&u["categories"]);
    let window = {
        let w = js::number(&u["maxTokens"]);
        if w.is_nan() { 0.0 } else { w }
    };
    if window == 0.0 || cats.is_empty() {
        return None;
    }
    let kept: i64 = cats.iter().filter(|c| c["kind"] == "buffer").map(|c| n(&c["tokens"])).sum();
    let budget = if u["isAutoCompactEnabled"] != Value::Bool(false) && n(&u["autoCompactThreshold"]) > 0 {
        n(&u["autoCompactThreshold"])
    } else {
        ((window - kept as f64).max(1.0)) as i64
    };
    let b = &u["messageBreakdown"];
    let mut parts: Vec<ContextPart> = vec![];
    let part = |name: &str, tokens: i64, of: Vec<ContextOf>| ContextPart {
        name: name.into(),
        tokens,
        of: (!of.is_empty()).then_some(of),
    };
    for c in cats {
        if c["kind"] != "used" || n(&c["tokens"]) == 0 {
            continue;
        }
        let id = js::text(&c["id"]);
        let all = n(&c["tokens"]);
        let said = n(&b["userMessageTokens"])
            + n(&b["assistantMessageTokens"])
            + n(&b["toolCallTokens"])
            + n(&b["toolResultTokens"]);
        if id == "messages" && said > 0 && said <= all {
            // The conversation, by what it's made of; what the tools returned, by tool.
            let mut by_tool =
                of_list(&b["toolCallsByType"], tool_name, |t| n(&t["callTokens"]) + n(&t["resultTokens"]));
            by_tool.retain(|t| !t.name.is_empty() && t.tokens != 0);
            by_tool.sort_by(|x, y| y.tokens.cmp(&x.tokens));
            by_tool.truncate(8);
            // (What the harness itself puts between the messages: reminders, lists of what there is. Its copy of the
            // instructions is counted with those, not here.)
            let mut notes =
                of_list(&b["attachmentsByType"], |t| js::text(&t["name"]).replace('_', " "), |t| n(&t["tokens"]));
            notes.retain(|t| !t.name.is_empty() && t.tokens != 0 && t.name != "prompt snapshot");
            notes.truncate(8);
            let added = notes.iter().map(|t| t.tokens).sum::<i64>().min(all - said);
            let rows = [
                ("Your messages", n(&b["userMessageTokens"]), vec![]),
                ("Answers", n(&b["assistantMessageTokens"]), vec![]),
                (
                    "Steps (commands, files read, what came back)",
                    n(&b["toolCallTokens"]) + n(&b["toolResultTokens"]),
                    by_tool,
                ),
                ("Claude Code's notes to the model", added, notes),
                ("The rest of the conversation", all - said - added, vec![]),
            ];
            for (name, tokens, of) in rows {
                if tokens != 0 {
                    parts.push(part(name, tokens, of));
                }
            }
            continue;
        }
        let of = if id == "memory_files" && u["memoryFiles"].is_array() {
            let base = |f: &Value| {
                let p = js::text(&f["path"]);
                p.rsplit(['\\', '/']).next().filter(|s| !s.is_empty()).map_or(p.clone(), String::from)
            };
            let mut of = of_list(&u["memoryFiles"], base, |f| n(&f["tokens"]));
            of.retain(|f| f.tokens != 0);
            of
        } else if id.starts_with("mcp_tools") && u["mcpTools"].is_array() {
            let mut of = of_list(&u["mcpTools"], tool_name, |t| n(&t["tokens"]));
            of.retain(|t| t.tokens != 0);
            of.truncate(12);
            of
        } else {
            vec![]
        };
        let name = match part_name(&id) {
            Some(p) => p.to_string(),
            None if re!(r"(?i)^mcp.*instructions").is_match(&js::text(&c["name"])) => {
                "How to use the app's tools".into()
            }
            None if js::truthy(&c["name"]) => js::text(&c["name"]),
            None => id.clone(),
        };
        parts.push(part(&name, all, of));
    }
    let total = n(&u["totalTokens"]);
    Some(ContextUse {
        used: if total != 0 { total } else { parts.iter().map(|p| p.tokens).sum() },
        budget,
        window: Some(window as i64),
        parts: Some(parts),
        harness: Some(true),
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn what_fills_it() {
        let u = serde_json::json!({
            "maxTokens": 200000, "totalTokens": 5000, "autoCompactThreshold": 160000,
            "categories": [
                { "id": "system_prompt", "kind": "used", "tokens": 3000 },
                { "id": "messages", "kind": "used", "tokens": 2000 },
                { "id": "x", "name": "MCP server instructions", "kind": "used", "tokens": 10 },
                { "kind": "buffer", "tokens": 40000 }
            ],
            "messageBreakdown": { "userMessageTokens": 500, "assistantMessageTokens": 700,
                "toolCallsByType": [{ "name": "mcp__archmarshal__browser_open", "callTokens": 1, "resultTokens": 2 }],
                "toolCallTokens": 100, "toolResultTokens": 200 }
        });
        let c = super::context_of(&u).unwrap();
        assert_eq!((c.used, c.budget, c.window), (5000, 160000, Some(200000)));
        let names: Vec<_> = c.parts.as_ref().unwrap().iter().map(|p| (p.name.as_str(), p.tokens)).collect();
        assert_eq!(
            names,
            [
                ("Instructions", 3000),
                ("Your messages", 500),
                ("Answers", 700),
                ("Steps (commands, files read, what came back)", 300),
                ("The rest of the conversation", 500),
                ("How to use the app's tools", 10)
            ]
        );
        assert_eq!(c.parts.unwrap()[3].of.as_ref().unwrap()[0].name, "browser_open");
        assert!(super::context_of(&serde_json::json!({})).is_none());
    }
}
