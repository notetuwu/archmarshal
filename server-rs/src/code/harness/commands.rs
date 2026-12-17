// The harness's own commands a chat can be sent (/init, /code-review, a skill or command of the person's or the
// folder's), asked of the harness itself and kept for a while.
use super::common::short;
use super::models::{How, how_of, point_at};
use super::processes;
use crate::ai::Found;
use crate::base::task::{Shared, shared};
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use tokio::sync::oneshot;

/// A command of the harness's own that a chat can be sent ("/init", "/code-review", a skill or command of the
/// person's or the folder's).
#[derive(Clone, Debug, Default, Serialize)]
pub struct HarnessCommand {
    pub name: String,
    /// What it does (`about` in what's sent).
    #[serde(rename = "about")]
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// The person's or the folder's own, not one the harness comes with (always true when set).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub own: Option<bool>,
}
/// Of the harness's built-in commands, the ones that are a task for the model in the folder (the others are for its
/// own terminal: its settings, its windows, its account).
const TASKS: &[&str] = &["init", "code-review", "security-review", "simplify", "verify", "debug", "run"];

type Kept = (i64, Shared<Vec<HarnessCommand>>);
thread_local! {
    static KEPT: RefCell<HashMap<String, Kept>> = RefCell::new(HashMap::new());
}

/// The commands as the harness lists them.
fn read(ev: &Value) -> Vec<HarnessCommand> {
    let all = ev["response"]["response"]["commands"].as_array().map_or(&[][..], |a| &a[..]);
    all.iter()
        .filter(|c| {
            let builtin = js::truthy(&c["builtin"]);
            c["name"].as_str().is_some_and(|n| {
                re!(r"^[\w:.-]{1,60}$").is_match(n) && (!builtin || TASKS.contains(&n))
            })
        })
        .map(|c| {
            let about = if js::truthy(&c["menuDescription"]) { &c["menuDescription"] } else { &c["description"] };
            let about = if js::truthy(about) { js::text(about) } else { String::new() };
            HarnessCommand {
                name: js::text(&c["name"]),
                description: short(&about, 150),
                hint: c["argumentHint"].as_str().filter(|h| !h.is_empty()).map(|h| short(h, 60)),
                own: (!js::truthy(&c["builtin"])).then_some(true),
            }
        })
        .collect()
}

/// Asks a harness started for it; None when it didn't say.
async fn ask(bin: String, folder: String, found: Found, key: String, said: oneshot::Sender<Vec<HarnessCommand>>) {
    let args: Vec<String> = [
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
    ]
    .map(String::from)
    .to_vec();
    let Ok(h) = processes::start(&bin, &args, &folder, &point_at(&found).0) else {
        KEPT.with_borrow_mut(|k| k.remove(&key));
        let _ = said.send(vec![]);
        return;
    };
    let (input, pid) = (h.input.clone(), h.pid);
    input.write(&json!({ "type": "control_request", "request_id": "initialize", "request": { "subtype": "initialize" } }));
    let mut said = Some(said);
    let mut got = false;
    h.follow(|line| {
        let Ok(ev) = serde_json::from_slice::<Value>(line) else { return };
        if ev["type"] != "control_response" {
            return;
        }
        got = true;
        if let Some(s) = said.take() {
            let _ = s.send(read(&ev));
        }
        processes::end_side(&input, pid);
    })
    .await;
    if !got {
        KEPT.with_borrow_mut(|k| k.remove(&key));
    }
}

/// The commands a chat in this folder can send to the harness with this model: asked of the harness itself (it lists
/// them without calling a model), every five minutes at most.
pub async fn harness_commands(folder: &str, found: &Found) -> Res<Vec<HarnessCommand>> {
    let (Some(bin), Some(how)) = (crate::claude::find_claude(), how_of(&found.provider)) else { return Ok(vec![]) };
    // (A model that isn't the plan's has the harness's own config folder: the same commands whichever it is.)
    let own = if how == How::Plan { "plan" } else { "own" };
    let key = format!("{own}\n{}", files::text(files::resolve(folder)).to_lowercase());
    if let Some((at, list)) = KEPT.with_borrow(|k| k.get(&key).cloned()) {
        if js::now() - at < 5 * 60_000 {
            return Ok(list.await);
        }
    }
    let (tx, rx) = oneshot::channel();
    go(ask(bin, folder.to_string(), found.clone(), key.clone(), tx));
    let list = shared(async move {
        tokio::time::timeout(std::time::Duration::from_secs(20), rx).await.ok().and_then(Result::ok).unwrap_or_default()
    });
    KEPT.with_borrow_mut(|k| k.insert(key, (js::now(), list.clone())));
    Ok(list.await)
}
