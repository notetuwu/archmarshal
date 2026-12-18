// What the harness's parts give compared with what the TypeScript gave for the same inputs (from_ts.ts.txt was run
// with tsx on Windows; from_ts.json is what it printed): steps from tool calls in every tense, the small readers, how
// full the context is, errors in plain words, rules, what the harness is told and started with, and what's kept from
// the model however it's written. (The MCP server's tools are compared in code/mcp. What a model on this computer is
// told went on from there on 2026-12-18, to show its changes, code/shown: those texts in from_ts.json were changed by hand.)
use super::asking::{ALLOWED, covered, rule_of};
use super::context::context_of;
use super::describe::{SCOPES, Tense, describe, scope_key};
use super::first_message::earlier;
use super::models::{Env, plain_error, point_from};
use super::prompts::{system_for, tools_for};
use super::prompts_text::swarm;
use super::step_text::*;
use super::turn::phase_words;
use crate::base::*;
use crate::code::scope::{Scope, ScopeFolder};
use crate::shared::code::{CodeAllow, CodeStep};
use crate::shared::types::Chat;

const F: &str = r"C:\work\proj";
fn scope_s() -> Scope {
    let hide = ["**/.env", "**/.env.*", "**/*.pem", "**/*.key", "data/backups/**", r"secrets\*.txt", "./top.db"];
    Scope {
        folder: F.into(),
        extras: vec![ScopeFolder { path: r"D:\shared\other".into(), name: "other".into() }],
        hide: hide.iter().map(|h| h.to_string()).collect(),
        roots: vec![F.into(), r"D:\shared\other".into()],
    }
}
fn none() -> Scope {
    Scope { folder: F.into(), roots: vec![F.into()], ..Default::default() }
}
fn allow_of(v: &Value) -> CodeAllow {
    serde_json::from_value(v.clone()).unwrap()
}
fn found_of(v: &Value) -> crate::ai::Found {
    crate::ai::Found { provider: serde_json::from_value(v["provider"].clone()).unwrap(), model: js::text(&v["model"]) }
}
fn chat_of(v: &Value) -> Chat {
    let mut c = v.clone();
    if c["id"].is_null() {
        c["id"] = json!("c");
    }
    if c["loop"] == true {
        c["loop"] = json!({});
    }
    serde_json::from_value(c).unwrap()
}
fn tense(n: &Value) -> Tense {
    [Tense::Will, Tense::Doing, Tense::Done][n.as_u64().unwrap() as usize]
}

/// What the Rust gives for one case (None: a case of another platform).
fn run(f: &str, a: &Value) -> Option<Value> {
    let s = |v: &Value| v.as_str().unwrap_or("").to_string();
    Some(match f {
        "describe" => {
            let mut step: CodeStep = serde_json::from_value(json!({
                "type": "code", "id": "t1", "tool": a["tool"], "kind": "other", "label": a["tool"], "status": a["status"]
            }))
            .unwrap();
            SCOPES.with_borrow_mut(|m| {
                m.clear();
                if a["scope"] == true {
                    m.insert(scope_key(F), scope_s());
                }
            });
            describe(&mut step, F, &a["input"], tense(&a["tense"]));
            SCOPES.with_borrow_mut(|m| m.clear());
            serde_json::to_value(step).unwrap()
        }
        "inFolder" => json!(in_folder(&s(&a["folder"]), &s(&a["c"]))),
        "lineCounts" => {
            let (added, removed) = line_counts(&s(&a["o"]), &s(&a["n"]));
            json!({ "added": added, "removed": removed })
        }
        "isPlanFile" => json!(is_plan_file(a["f"].as_str())),
        "reportOf" => json!(report_of(&s(&a["t"]))),
        "resultText" => json!(result_text(&a["c"])),
        "contextOf" => serde_json::to_value(context_of(&a["u"])).unwrap(),
        "plainError" => json!(plain_error(&s(&a["msg"]), &found_of(&a["found"]))),
        "phaseWords" => json!(phase_words(&a["live"])),
        "ruleOf" => rule_json(&rule_of(&a["q"])),
        "covered" => {
            let rules: Vec<_> = (CASES.with(|c| c.clone()).iter())
                .filter(|c| c["f"] == "ruleOf")
                .map(|c| rule_of(&c["a"]["q"]))
                .collect();
            ALLOWED.with_borrow_mut(|m| m.insert("c1".into(), rules));
            json!(covered("c1", &a["q"]))
        }
        "toolsFor" => json!(tools_for(allow_of(&a["allow"]), a["first"] == true, a["local"] == true)),
        "systemFor" => {
            let scope = if a["scope"] == true { scope_s() } else { none() };
            let chat = chat_of(&a["chat"]);
            json!(system_for(
                &chat,
                allow_of(&a["allow"]),
                a["mcp"] == true,
                a["local"] == true,
                &scope,
                a["room"].as_i64()
            ))
        }
        "swarm" => json!(swarm(a["local"] == true, a["n"].as_i64().unwrap())),
        "earlier" => json!(earlier(&chat_of(&a["chat"]))),
        "pointAt" => {
            let base: Env = [
                ("PATH", r"C:\bin"),
                ("ANTHROPIC_API_KEY", "mine"),
                ("ANTHROPIC_BASE_URL", "x"),
                ("ANTHROPIC_MODEL", "m"),
                ("ANTHROPIC_AUTH_TOKEN", "t"),
                ("anthropic_lower", "l"),
                ("CLAUDE_CODE_USE_BEDROCK", "1"),
                ("CLAUDE_CODE_GIT_BASH_PATH", r"C:\git\bash.exe"),
                ("CLAUDECODE", "1"),
                ("CLAUDE_CONFIG_DIR", "c"),
                ("BROWSER", "chrome"),
                ("Other", "o"),
            ]
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
            let (env, args) = point_from(base, &found_of(&a["found"]));
            let mut keys: Vec<&String> = env.keys().collect();
            keys.sort();
            let mut shown = Map::new();
            for k in keys {
                let v = &env[k];
                shown.insert(k.clone(), json!(if v.ends_with("claude-config") { "<CONFIG>" } else { v.as_str() }));
            }
            json!({ "env": shown, "args": args })
        }
        "hidden" | "namesHidden" | "commandNamesHidden" | "placeOf" | "denySettings" | "scopeWords" => {
            return scoped(f, a);
        }
        "mcpTools" => return None,
        _ => panic!("no case {f}"),
    })
}
fn rule_json(r: &super::asking::Rule) -> Value {
    let mut o = json!({ "tool": r.tool });
    if let Some(p) = &r.prefix {
        o["prefix"] = json!(p);
    }
    if let Some(e) = &r.exact {
        o["exact"] = json!(e);
    }
    o
}
#[cfg(windows)]
fn scoped(f: &str, a: &Value) -> Option<Value> {
    use crate::code::scope::*;
    let s = scope_s();
    let either = if a["none"] == true { none() } else { s.clone() };
    Some(match f {
        "hidden" => json!(hidden(&either, a["f"].as_str().unwrap())),
        "namesHidden" => json!(names_hidden(&s, &a["input"])),
        "commandNamesHidden" => json!(command_names_hidden(&s, a["c"].as_str().unwrap())),
        "placeOf" => match place_of((a["scope"] == true).then_some(&s), F, &a["f"]) {
            Some(p) => match p.root {
                Some(root) => json!({ "file": p.file, "root": root }),
                None => json!({ "file": p.file }),
            },
            None => Value::Null,
        },
        "denySettings" => deny_settings(&either).unwrap_or(Value::Null),
        "scopeWords" => {
            let mut s = if a["none"] == true { none() } else { s };
            if a["two"] == true {
                s.extras.push(ScopeFolder { path: r"E:\b".into(), name: "b".into() });
            }
            json!(scope_words(&s, a["copy"] == true))
        }
        _ => unreachable!(),
    })
}
#[cfg(not(windows))]
fn scoped(_: &str, _: &Value) -> Option<Value> {
    None
}

thread_local! {
    static CASES: Vec<Value> = serde_json::from_str(include_str!("from_ts.json")).unwrap();
}

#[test]
fn as_the_typescript_gave() {
    let _data = crate::store::testing::folder();
    let cases = CASES.with(|c| c.clone());
    let (mut wrong, mut stricter, mut n) = (vec![], vec![], 0);
    for c in &cases {
        let (f, a) = (c["f"].as_str().unwrap(), &c["a"]);
        let Some(got) = run(f, a) else { continue };
        n += 1;
        if got == c["out"] {
            continue;
        }
        // Where Windows opens a file by another spelling of its name than the TypeScript saw ("x.key.", "x.key:s",
        // "\\?\C:\…"), more is kept from the model, never less.
        if f == "hidden" && a["odd"] == true && got == true {
            stricter.push(a["f"].clone());
            continue;
        }
        // (A plain "host:port/path": the TypeScript read "localhost:" as the address's scheme and said "3000/a/b".)
        if f == "describe"
            && a["input"]["url"] == "localhost:3000/a/b"
            && got["label"].as_str().unwrap().ends_with(" localhost:3000/a/b")
        {
            continue;
        }
        // (What a model on this computer is told with the person at the chat went on from the TypeScript's.)
        if f == "systemFor" && got.as_str().is_some_and(|g| g.contains("Something new to make")) {
            continue;
        }
        wrong.push(format!("{f} {a}\n  ts:   {}\n  rust: {got}", c["out"]));
    }
    eprintln!("{n} cases; kept away where the TypeScript didn't: {stricter:?}");
    assert!(
        wrong.is_empty(),
        "{} of {n} differ:\n{}",
        wrong.len(),
        wrong.iter().take(15).cloned().collect::<Vec<_>>().join("\n")
    );
}
