// Asking the CLI about itself without calling a model (a "control request"): its models, and the plan's limits.
use super::find::{find_claude, with_plan_env};
use crate::base::*;
use std::cell::RefCell;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// The models offered when the CLI doesn't say which it has: its own names for them.
const USUAL_MODELS: &[(&str, &str)] =
    &[("default", "Default"), ("opus", "Opus"), ("fable", "Fable"), ("sonnet", "Sonnet"), ("haiku", "Haiku")];
thread_local! {
    static MODELS_KEPT: RefCell<Option<(i64, Vec<(String, String)>)>> = const { RefCell::new(None) };
}

/// The models this Claude Code offers, as it lists them itself (so a new one shows up by itself): its name for the CLI,
/// the name shown. Asked every ten minutes at most.
pub async fn claude_models() -> Vec<(String, String)> {
    if let Some((at, list)) = MODELS_KEPT.with_borrow(|k| k.clone())
        && js::now() - at < 10 * 60_000
    {
        return list;
    }
    let said = control("initialize").await.unwrap_or(Value::Null);
    let list: Vec<(String, String)> = said
        .get("models")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let value = m.get("value")?.as_str().filter(|v| re!(r"^[\w.\[\]-]{1,60}$").is_match(v))?;
            // ("Default" says which model that is: "Default (Opus 5.5)".)
            let name = if value == "default" {
                match m.get("description").and_then(Value::as_str).filter(|d| d.contains('·')) {
                    Some(d) => format!("Default ({})", js::trim(d.split('·').next().unwrap_or(""))),
                    None => "Default".into(),
                }
            } else {
                m.get("displayName").filter(|n| js::truthy(n)).map_or_else(|| value.to_string(), js::text)
            };
            Some((value.to_string(), name))
        })
        .collect();
    if list.is_empty() {
        return USUAL_MODELS.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
    }
    MODELS_KEPT.set(Some((js::now(), list.clone())));
    list
}

/// Asks the CLI something about itself (a "control request", as the editor extensions do): it answers without calling
/// a model, so it costs none of the limits. "get_usage": the plan's limits; "initialize": among other things its
/// models. None when it can't be asked or doesn't answer in 15 seconds.
pub async fn control(subtype: &str) -> Option<Value> {
    let bin = find_claude()?;
    let mut c = proc::cmd(&bin);
    c.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--tools",
        "",
    ]);
    c.current_dir(std::env::temp_dir()).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    c.kill_on_drop(true);
    with_plan_env(&mut c);
    let mut child = c.spawn().ok()?;
    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;
    let ask = json!({ "type": "control_request", "request_id": subtype, "request": { "subtype": subtype } });
    // (The input stays open until the answer: closing it first ends the CLI before it has replied.)
    let _ = stdin.write_all(format!("{}\n", js::json(&ask)).as_bytes()).await;
    let read = async {
        let mut lines = BufReader::new(stdout).split(b'\n');
        while let Ok(Some(line)) = lines.next_segment().await {
            let Ok(ev) = serde_json::from_slice::<Value>(&line) else { continue };
            if ev.get("type").and_then(Value::as_str) == Some("control_response") {
                return ev.pointer("/response/response").filter(|r| js::truthy(r)).cloned();
            }
        }
        None
    };
    let got = tokio::time::timeout(std::time::Duration::from_secs(15), read).await.ok().flatten();
    let _ = child.start_kill();
    drop(stdin);
    got
}
