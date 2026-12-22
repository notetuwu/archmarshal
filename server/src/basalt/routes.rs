// /api/basalt: how it stands, starting a pack, stopping, and the engine's own check of the setup.
use super::config::{find_pack, folder, last_pack, program, same_pack};
use super::health::{health, usage};
use super::launch::{blocked, launch};
use super::ready::{basalt_starting, chats_at_work};
use super::status::status;
use crate::base::reply::reply;
use crate::base::*;
use crate::gamestate::change;

fn error(status: u16, e: impl Into<String>) -> Handled {
    reply(status, &json!({ "error": e.into() }))
}
fn answering() -> Handled {
    reply(409, &json!({ "error": "A model is answering something right now.", "busy": true }))
}

pub async fn handle_basalt(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method().to_string(), req.path().to_string());
    if method == "GET" && p == "/api/basalt" {
        return reply(200, &status().await);
    }
    if method != "POST" {
        return error(404, "Not found");
    }
    let body = req.json().await?;
    let force = body.get("force") == Some(&Value::Bool(true));
    if p == "/api/basalt/start" {
        if !blocked().is_empty() {
            return error(409, blocked());
        }
        let asked = body.get("model").and_then(Value::as_str).unwrap_or_default();
        let Some(pack) = (if asked.is_empty() { last_pack() } else { find_pack(asked) }) else {
            return error(404, "That model pack isn't there (anymore). Look at Settings → Local models → Basalt.");
        };
        if basalt_starting() {
            return error(409, "Basalt is busy starting a model. Wait for it, or stop it.");
        }
        let now = health().await;
        let again = body.get("restart") == Some(&Value::Bool(true));
        if !again && now.as_ref().is_some_and(|h| same_pack(&h.model, &pack.name)) {
            return reply(200, &json!({ "ok": true, "running": true }));
        }
        if !force {
            let mine = now.is_some() && (usage().await.is_some_and(|u| u.busy) || chats_at_work());
            let mut others = false;
            for l in crate::local::loaded_local().await.iter().filter(|l| l.provider_id != "basalt") {
                others = others || !crate::local::in_use(l).await.is_empty();
            }
            if mine || others {
                return answering();
            }
        }
        // (Start was pressed while a game has the card: that is "Load anyway".)
        change(|m| m.anyway = true);
        launch(pack, force);
        return reply(202, &json!({ "ok": true }));
    }
    if p == "/api/basalt/stop" {
        if !force && !basalt_starting() && (usage().await.is_some_and(|u| u.busy) || chats_at_work()) {
            return answering();
        }
        return match super::stop::stop_basalt().await {
            Ok(()) => reply(200, &json!({ "ok": true })),
            Err(e) => error(500, e.message),
        };
    }
    if p == "/api/basalt/doctor" {
        let (Some(program), Some(dir)) = (program(), folder()) else { return error(409, blocked()) };
        let o = proc::Opts { cwd: Some(dir), timeout: 120_000, most: 1 << 20, ..Default::default() };
        let ran = proc::run(&program, &["doctor"], o).await?;
        let said = format!("{}\n{}", ran.out(), ran.err());
        return reply(200, &json!({ "ok": ran.ok(), "text": js::from(js::trim(&said), -6000) }));
    }
    error(404, "Not found")
}
