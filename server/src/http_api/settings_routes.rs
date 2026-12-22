// Settings (/api/settings), the wallpaper behind the portal, and what the AI side says of itself (limits, usage,
// models).
use super::respond::{error, json};
use super::wallpaper::{save_wallpaper, wallpaper_file};
use crate::base::{Handled, Rc, Req, Value, json, reply};
use crate::store::{read_settings, settings_view, write_settings};

pub async fn settings_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/settings" && method == "GET" {
        return json(200, &settings_view(&read_settings()));
    }
    if p == "/api/settings" && method == "PUT" {
        let before: Vec<String> = read_settings().apps.iter().map(|a| a.url.clone()).collect();
        let s = write_settings(&req.json().await?)?;
        // An app taken out no longer has a port of its own.
        for gone in before.iter().filter(|u| !s.apps.iter().any(|a| a.url == **u)) {
            crate::proxy::drop_proxy(gone);
            crate::apps::removed_app(gone);
        }
        return json(200, &settings_view(&s));
    }
    // The picture behind the portal (Settings → Theme): kept in data/, served back to the page. One per kind (dark and
    // light); setting a new one replaces the old file, whatever its format was.
    if p == "/api/wallpaper" && method == "POST" {
        return save_wallpaper(&req.json().await?);
    }
    // (A large one goes smaller and as WebP: wallpaper.rs.)
    if method == "GET" {
        if let Some(m) = re!(r"^/api/wallpaper/(dark|light)\.(jpe?g|png|webp|gif)$").captures(p) {
            let Some(f) = wallpaper_file(&m[1] == "dark", &m[2]).await else {
                return error(404, "No picture of that one is kept.");
            };
            let Ok(file) = tokio::fs::File::open(&f.file).await else {
                return error(404, "No picture of that one is kept.");
            };
            let headers = [
                ("content-type", f.kind.as_str()),
                ("x-content-type-options", "nosniff"),
                ("cache-control", "private, max-age=300"),
            ];
            let body = futures_util::StreamExt::map(tokio_util::io::ReaderStream::new(file), |b| b.map_err(Into::into));
            return Ok(Some(reply::pipe(200, &headers, Some(f.size), body)));
        }
    }
    // How much of each connected AI is left (the Claude plan, a Gemini key's limits, OpenRouter's credit).
    if p == "/api/limits" && method == "GET" {
        return json(200, &crate::limits::limits(req.query("fresh").is_some()).await);
    }
    // The warning in the chat's message box while the picked model's usage is critical.
    if p == "/api/usage" && method == "GET" {
        let notice = crate::limits::usage_notice(&req.q("model")).await;
        return json(200, &json!({ "notice": notice.map_or(Value::Null, |n| json!(n)) }));
    }
    if p == "/api/models" && method == "GET" {
        return json(200, &crate::ai::list_models().await);
    }
    Ok(None)
}
