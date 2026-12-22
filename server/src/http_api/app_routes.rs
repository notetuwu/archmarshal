// The apps (/api/apps/…): the list, checking, the catalog, finding, starting and restarting one; and a card's button
// calling a tool (/api/action).
use super::respond::{error, json};
use crate::apps::{LiveApp, live_apps};
use crate::base::{Handled, Rc, Req, Res, Value, js, json};
use crate::shared::types::{ActionRef, AppLaunch, AppTool, Grants};
use serde::Serialize;

/// An app as the page lists it (in the order the TypeScript wrote its keys).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    id: String,
    name: String,
    description: String,
    icon: String,
    url: String,
    built_in: bool,
    enabled: bool,
    running: bool,
    problem: String,
    version: String,
    frame_url: String,
    proxy: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    launch: Option<AppLaunch>,
    tools: Vec<AppTool>,
    wants: Vec<String>,
    examples: Vec<String>,
    restart: bool,
    grants: Grants,
    /// A newer version in the drive it came from (apps/drive_apps).
    #[serde(skip_serializing_if = "Option::is_none")]
    update: Option<crate::apps::AppUpdate>,
}
/// An app with a page gets the address it's shown at (its own proxy port).
async fn info(a: LiveApp, host: &str) -> Res<Info> {
    let proxy = if !a.url.is_empty() && a.enabled {
        format!("http://{host}:{}", crate::proxy::proxy_port(&a.url).await?)
    } else {
        String::new()
    };
    let tools =
        a.tools.iter().map(|t| AppTool { name: t.name.clone(), description: t.description.clone(), hidden: t.hidden });
    Ok(Info {
        frame_url: if !proxy.is_empty() && !a.page.is_empty() { format!("{proxy}{}", a.page) } else { String::new() },
        launch: a.launch.map(|l| AppLaunch { cwd: l.cwd, command: l.command }),
        tools: tools.collect(),
        proxy,
        update: crate::apps::update_of(&a.url),
        icon: crate::store::read_settings().side.icons.get(&a.id).cloned().unwrap_or(a.icon),
        id: a.id,
        name: a.name,
        description: a.description,
        url: a.url,
        built_in: a.built_in,
        enabled: a.enabled,
        running: a.running,
        problem: a.problem,
        version: a.version,
        wants: a.wants,
        examples: a.examples,
        restart: a.restart,
        grants: a.grants,
    })
}
fn url_of(b: &Value) -> String {
    b.get("url").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}

pub async fn app_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    // The apps: the ones added by address (asked for their manifest) and the ones that are part of the portal.
    if p == "/api/apps" && method == "GET" {
        let host = re!(r":\d+$")
            .replace(
                match req.header("host") {
                    "" => "localhost",
                    h => h,
                },
                "",
            )
            .into_owned();
        let all = futures_util::future::join_all(live_apps().await.into_iter().map(|a| info(a, &host))).await;
        return json(200, &all.into_iter().collect::<Res<Vec<_>>>()?);
    }
    // Before an app is added: who answers at that address, and what it would like to be given.
    if p == "/api/apps/check" && method == "POST" {
        let at = re!(r"/+$").replace(js::trim(&url_of(&req.json().await?)), "").into_owned();
        if !re!(r"^https?://[^\s/]+(:\d+)?$").is_match(&at) {
            return error(400, "An address looks like http://127.0.0.1:5173 (no path after it).");
        }
        let looked = crate::apps::manifest_of(&at, true).await;
        let local = re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$").is_match(&at);
        // (No manifest is null, as manifestOf says it.)
        let mut v = json!({ "url": at, "manifest": looked.manifest.as_deref() });
        v["problem"] = looked.problem.into();
        v["local"] = local.into();
        return json(200, &v);
    }
    // The apps the portal knows where to get (their GitHub repositories): installing and updating one.
    if p == "/api/apps/catalog" || p.starts_with("/api/apps/catalog/") {
        return match crate::apps::handle_catalog(req).await? {
            Some(r) => Ok(Some(r)),
            None => error(404, "Not found"),
        };
    }
    // The apps kept in drives (archmarshal-app.json): installing and updating one.
    if ["/api/apps/drive", "/api/apps/drive/install", "/api/apps/drive/update"].contains(&p) {
        return crate::apps::handle_drive_apps(req).await;
    }
    // "Look for running apps": what answers as an app on this computer and isn't in the list yet.
    if p == "/api/apps/find" && method == "GET" {
        let found: Vec<Value> =
            crate::apps::find_apps().await.into_iter().map(|(url, m)| json!({ "url": url, "manifest": *m })).collect();
        return json(200, &found);
    }
    // The Start button: an app that isn't running is started the way its entry says (hidden), and waited for.
    if p == "/api/apps/start" && method == "POST" {
        let at = url_of(&req.json().await?);
        let Some(entry) = crate::store::read_settings().apps.iter().find(|a| a.url == at).cloned() else {
            return error(400, "No such app.");
        };
        return match crate::apps::start_app(&entry).await {
            Ok(s) => json(200, &s),
            Err(e) => error(502, &e.message),
        };
    }
    // The Restart button: the app is asked to restart itself (it may build first, so this can take a while), then
    // waited for until it answers again.
    if p == "/api/apps/restart" && method == "POST" {
        let at = url_of(&req.json().await?);
        let app = live_apps().await.into_iter().find(|a| !a.built_in && a.url == at);
        let Some(app) = app.filter(|a| a.restart) else { return error(400, "This app can't be restarted from here.") };
        return match crate::apps::restart_app(&app.url, &app.name).await {
            Ok(r) => json(200, &r),
            Err(e) => error(502, &e.message),
        };
    }
    // A button on a card that calls a tool directly (Apply, Accept).
    if p == "/api/action" && method == "POST" {
        let b = req.json().await?;
        let num = |k: &str| b.get(k).map(js::number).filter(|n| n.is_finite());
        let action = ActionRef {
            chat_id: b.get("chatId").map(js::text).unwrap_or_default(),
            part_id: b.get("partId").map(js::text).unwrap_or_default(),
            row: b.get("row").and_then(|_| num("row")).map(|n| n as i64),
            index: num("index").unwrap_or(-1.0) as i64,
        };
        let model = url_model(&b);
        return match crate::chat::run_action(&action, &model, crate::chat::screen_of(&b).as_ref()).await {
            Ok(r) => json(200, &r),
            Err(e) => error(400, &e.message),
        };
    }
    Ok(None)
}
fn url_model(b: &Value) -> String {
    b.get("model").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}
