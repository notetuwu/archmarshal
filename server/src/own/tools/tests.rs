// The tool list compared with what the TypeScript has (fixture.json, dumped from ownMcpTools(), the guides and the
// labels): names, labels, descriptions, schemas, kinds and risks word for word.
use super::*;
use crate::base::*;
use crate::own::{Kind, Tense};

const FIXTURE: &str = include_str!("fixture.json");
const KEYS: &[&str] = &[
    "app", "model", "setting", "find", "part", "item", "action", "catalog", "address", "skill", "name", "folder",
    "kept", "terminal", "command", "words", "project", "chat", "title", "message", "query", "place", "which", "branch",
    "file", "path", "paths", "remote", "to", "ref", "count", "allow",
];
fn sample() -> Args {
    KEYS.iter().map(|k| (k.to_string(), Value::String(format!("  Some\n{k}  value  ")))).collect()
}
fn ours() -> Value {
    let a = sample();
    let tools: Vec<Value> = all_tools()
        .iter()
        .map(|t| {
            json!({
                "name": t.name,
                "label": t.label,
                "about": t.about.map(|f| f(&a)),
                "aboutLabel": own_label(t.name, Some(&a), Tense::Doing),
                "saying": t.saying.map(|f| f(&a)),
                "description": t.description,
                "parameters": t.parameters,
                "kinds": t.kinds.iter().map(|k| k.as_str()).collect::<Vec<_>>(),
                "risk": t.risk.as_str(),
            })
        })
        .collect();
    let mcp: Vec<Value> = own_mcp_tools().into_iter().map(|t| t["name"].clone()).collect();
    json!({
        "tools": tools,
        "guides": { "chat": own_guide(Kind::Chat), "code": own_guide(Kind::Code), "talk": own_guide(Kind::Talk) },
        "mcp": mcp,
    })
}

#[test]
fn the_tools_are_the_typescripts() {
    let _data = crate::store::testing::folder();
    let want: Value = serde_json::from_str(FIXTURE).unwrap();
    let got = ours();
    let names = |v: &Value| -> Vec<String> {
        v["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect()
    };
    assert_eq!(names(&got), names(&want), "the tools and their order");
    let mut wrong = vec![];
    for (g, w) in got["tools"].as_array().unwrap().iter().zip(want["tools"].as_array().unwrap()) {
        for (k, wv) in w.as_object().unwrap() {
            if &g[k] != wv {
                wrong.push(format!("{}.{k}:\n  rust: {}\n  ts:   {}", w["name"], g[k], wv));
            }
        }
    }
    for k in ["chat", "code", "talk"] {
        if got["guides"][k] != want["guides"][k] {
            wrong.push(format!("guide {k}:\n  rust: {}\n  ts:   {}", got["guides"][k], want["guides"][k]));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    assert_eq!(got["mcp"], want["mcp"], "the code chat's tools");
}
