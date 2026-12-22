// The routes handed on to the portal's parts: local model programs, map data, web search, projects, voice, loop,
// talk, games, runs, updates and the window. Each part reads the request itself.
use super::respond::{error, json};
use crate::base::{Handled, Rc, Req, json};

/// A part that answers all of its paths: what it doesn't know is "Not found".
fn all(h: Handled) -> Handled {
    match h? {
        Some(r) => Ok(Some(r)),
        None => error(404, "Not found"),
    }
}
fn under(p: &str, base: &str) -> bool {
    p == base || p.strip_prefix(base).is_some_and(|rest| rest.starts_with('/'))
}
macro_rules! try_part {
    ($e:expr) => {
        if let Some(r) = $e.await? {
            return Ok(Some(r));
        }
    };
}

pub async fn service_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    // Ollama (Settings → AI models): installed and running, installing it, its models, the library, downloads.
    if under(p, "/api/ollama") {
        return all(crate::ollama::handle_ollama(req).await);
    }
    // Model servers on the person's other computers (Settings → Local models → Other computers): testing an address.
    if p.starts_with("/api/machines/") {
        return all(crate::machines::handle_machines(req).await);
    }
    // Strata (Settings → AI models): installed and serving, installing it, getting and running a model, stopping it.
    if under(p, "/api/strata") {
        return all(crate::strata::handle_strata(req).await);
    }
    // Basalt (Settings → Local models): how it stands, starting a model pack, stopping it.
    if under(p, "/api/basalt") {
        return all(crate::basalt::handle_basalt(req).await);
    }
    // Map data (Settings → Map data, maps): the downloads, the areas kept offline, and the tiles the maps read.
    if under(p, "/api/maps") {
        try_part!(crate::maps::handle_maps(req));
    }
    // SearXNG (Settings → Web search): how it stands, setting it up, starting it, taking it away.
    if under(p, "/api/searxng") {
        return all(crate::searxng::handle_searxng(req).await);
    }
    // Projects, and turns that run by themselves (shared::projects).
    if under(p, "/api/projects") {
        try_part!(crate::projects::handle_projects(req));
    }
    // Reading aloud: text turned into speech here (speech).
    if p.starts_with("/api/voice/") {
        try_part!(crate::speech::handle_speech(req));
    }
    // Voice input: what's said into the microphone, turned into text here (voice).
    if under(p, "/api/voice") {
        try_part!(crate::voice::handle_voice(req));
    }
    // Keep going (shared::loops), and Sharpen: a rough message made into a clear ask.
    if p.starts_with("/api/loop/") {
        try_part!(crate::loops::handle_loop(req));
    }
    // What the person might write next, offered in the message box after an answer (suggest).
    if p == "/api/suggest" && method == "POST" {
        let b = req.json().await?;
        return json(200, &json!({ "text": crate::suggest::suggest_next(&b, Some(&req.gone)).await? }));
    }
    if p == "/api/sharpen" && method == "POST" {
        return match crate::sharpen::sharpen(&req.json().await?).await {
            Ok(s) => json(200, &json!({ "text": s })),
            Err(e) => error(502, &e.message),
        };
    }
    // The built copy rebuilding itself (live).
    if under(p, "/api/live") {
        try_part!(crate::live::handle_live(req));
    }
    // The installed app: its updates (update) and its window (desktop).
    if under(p, "/api/update") {
        try_part!(crate::update::handle_update(req));
    }
    if under(p, "/api/desktop") {
        try_part!(crate::desktop::handle_desktop(req, crate::remote::is_local_host(req)));
    }
    if method == "POST" && p == "/api/talk/log" {
        crate::talk::talk_logged(&req.json().await?);
        return json(200, &serde_json::json!({ "ok": true }));
    }
    // (The conversation's state, for the island over the screen: listening, muted, speaking.)
    if method == "POST" && p == "/api/overlay/talk" {
        crate::uia::overlay::talk_said(&req.json().await?);
        return json(200, &json!({ "ok": true }));
    }
    if p == "/api/talk/warm" && method == "POST" {
        return json(200, &json!({ "did": crate::chat::read_ahead(&req.json().await?).await? }));
    }
    try_part!(crate::games::handle_games(req));
    if p.starts_with("/api/talk/") {
        try_part!(crate::talk::handle_talk(req));
    }
    if under(p, "/api/runs") {
        try_part!(crate::runs::handle_runs(req));
    }
    Ok(None)
}
