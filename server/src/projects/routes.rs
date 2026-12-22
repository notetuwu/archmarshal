// /api/projects and below: the projects, their page's layout, tests, office, and their chats' work.
use super::chats::post_chat;
use super::edit::{create, patch, remove};
use super::layout::{read_layout, write_layout};
use super::merge::{discard, merge};
use super::store::{all_projects, need};
use super::summary::{runs_now, summary};
use super::worktrees::diff;
use crate::automations::handle_automations;
use crate::base::{Handled, Map, Rc, Req, Value, js, reply::reply};
use crate::code::tests_run::handle_tests;
use crate::office::suggest_rooms;
use crate::remote::{device_of, is_local_host};

/// /api/projects and below. None: not one of them.
pub async fn handle_projects(req: &Rc<Req>) -> Handled {
    let path = req.path();
    if path != "/api/projects" && !path.starts_with("/api/projects/") {
        return Ok(None);
    }
    match routes(req).await {
        Ok(r) => Ok(r),
        Err(e) => {
            let mut body = Map::new();
            body.insert("error".into(), e.message.clone().into());
            if let Value::Object(more) = e.data {
                body.extend(more);
            }
            reply(e.status.unwrap_or(500), &body)
        }
    }
}

async fn routes(req: &Rc<Req>) -> Handled {
    let method = req.method();
    let parts: Vec<String> = req.parts().into_iter().skip(2).collect();
    let at = |i: usize| parts.get(i).map_or("", String::as_str);
    let (id, sub, chat_id, what) = (at(0), at(1), at(2), at(3));
    let body = || async { if method == "GET" || method == "DELETE" { Ok(Value::Null) } else { req.json().await } };
    if parts.is_empty() {
        return match method {
            "GET" => {
                let runs = runs_now();
                let all: Vec<_> = all_projects().iter().map(|x| summary(x, &runs)).collect();
                reply(200, &all)
            }
            "POST" => reply(200, &create(&body().await?)?),
            _ => Ok(None),
        };
    }
    if parts.len() == 1 {
        return match method {
            "GET" => {
                let x = need(id)?;
                let mut out = as_map(&x);
                out.insert("chatIds".into(), x.chats.clone().into());
                out.extend(as_map(&summary(&x, &runs_now())));
                reply(200, &out)
            }
            "PATCH" => reply(200, &patch(id, &body().await?, from_page(req))?),
            "DELETE" => reply(200, &remove(id)?),
            _ => Ok(None),
        };
    }
    if sub == "view" && parts.len() == 2 {
        return match method {
            "GET" => {
                need(id)?;
                reply(200, &read_layout(id))
            }
            "PUT" => reply(200, &write_layout(&need(id)?, &body().await?)?),
            _ => Ok(None),
        };
    }
    if sub == "tests" {
        let p = need(id)?;
        return handle_tests(req, &p, &parts[2..]).await;
    }
    if sub == "automations" {
        need(id)?;
        return handle_automations(req, id, &parts[2..], from_page(req)).await;
    }
    if sub == "office" {
        if parts.len() != 3 || chat_id != "suggest" || method != "POST" {
            return Ok(None);
        }
        let b = body().await?;
        let model = b.get("model").filter(|m| js::truthy(m)).map(js::text).unwrap_or_default();
        let rooms = suggest_rooms(&need(id)?, &model).await?;
        return reply(200, &crate::base::json!({ "rooms": rooms }));
    }
    if sub != "chats" {
        return Ok(None);
    }
    match (parts.len(), what, method) {
        (2, _, "POST") => reply(200, &post_chat(id, &body().await?).await?),
        (4, "diff", "GET") => reply(200, &diff(&need(id)?, chat_id).await?),
        (4, "merge", "POST") => reply(200, &merge(&need(id)?, chat_id).await?),
        (4, "discard", "POST") => reply(200, &discard(&need(id)?, chat_id).await?),
        _ => Ok(None),
    }
}
fn as_map(v: &impl serde::Serialize) -> Map<String, Value> {
    match serde_json::to_value(v) {
        Ok(Value::Object(m)) => m,
        _ => Map::new(),
    }
}

/// A request the person's own page made: the browser says where it comes from by itself; a model's command or an
/// app's server calling the API doesn't (what only the person may set, a project's test command, needs this).
fn from_page(req: &Req) -> bool {
    let origin = req.header("origin");
    !origin.is_empty() && !refused(req) && req.header("sec-fetch-site") == "same-origin"
}
/// (http's `refused`: the API only answers this computer's own pages, and paired phones.)
fn refused(req: &Req) -> bool {
    if !is_local_host(req) {
        return device_of(req).is_none();
    }
    let origin = req.header("origin");
    if origin == "null" && req.method() == "GET" && req.target.starts_with("/api/code/site/") {
        return false;
    }
    !origin.is_empty()
        && !re!(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$").is_match(&re!(r"^https?://").replace(origin, ""))
}
