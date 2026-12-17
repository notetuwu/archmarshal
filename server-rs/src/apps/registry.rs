// The list of apps as it stands, calling an added app's tools over HTTP (progress lines as they come, then the result),
// and asking an app to restart itself.
use super::manifests::{last_known, manifest_of};
use super::{LiveApp, LiveTool, Restarted, RunContext, ToolDone};
use crate::app_share::headers_for;
use crate::base::*;
use crate::shared::protocol::{Card, ToolResult};
use crate::shared::types::AppEntry;
use futures_util::StreamExt;
use std::collections::HashSet;

/// `typeof v === "string" ? v.slice(0, max) : ""`
fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(s, max).to_string(),
        _ => String::new(),
    }
}
/// A card as an app sent it, cut to what a card can be (an app can't make the chat's file grow without bound).
fn clean_card(c: Option<&Value>) -> Option<Card> {
    let c = c.filter(|c| c.is_object())?;
    let title = text(c.get("title"), 300);
    if title.is_empty() {
        return None;
    }
    if js::len(&js::json(c)) > 400_000 {
        let v = json!({ "title": title, "text": "(This card was too large to show.)" });
        return serde_json::from_value(v).ok();
    }
    // (Kept as it was sent, also where a part isn't what a card's part would be.)
    serde_json::from_value(c.clone()).ok().or_else(|| {
        let mut rest = c.as_object().cloned().unwrap_or_default();
        let title = rest.shift_remove("title").and_then(|t| t.as_str().map(String::from)).unwrap_or_default();
        Some(Card { title, rest, ..Card::default() })
    })
}
pub(crate) fn clean_result(r: &Value) -> ToolResult {
    let card = clean_card(r.get("card"));
    let t = text(r.get("text"), 60_000);
    ToolResult {
        text: if t.is_empty() { "(The tool said nothing.)".into() } else { t },
        card,
        open: r.get("open").cloned(),
    }
}

/// Runs one of an added app's tools: its progress lines go to the chat as they come, its result comes back.
async fn call(url: &str, app_name: &str, tool: &str, args: Map<String, Value>, ctx: &RunContext) -> Res<ToolResult> {
    let signal = &ctx.signal;
    let mut r = client::http()
        .post(format!("{url}/api/portal/tools/{tool}"))
        .header("content-type", "application/json")
        .body(js::json(&json!({ "args": args, "context": ctx.context })));
    for (k, v) in headers_for(url) {
        r = r.header(k, v);
    }
    let res = match client::send(r, signal).await {
        Ok(res) => res,
        Err(_) if signal.aborted() => bail!("Cancelled"),
        Err(_) => bail!("{app_name} isn't answering. Start it, then try again."),
    };
    let status = res.status().as_u16();
    if !res.status().is_success() {
        let said: Value = signal.race(res.json()).await?.unwrap_or(Value::Null);
        let e = text(said.get("error"), 500);
        bail!("{}", if e.is_empty() { format!("{app_name} said {status}.") } else { e });
    }
    let ndjson = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").contains("ndjson");
    if !ndjson {
        let said: Value = signal.race(res.json()).await?.unwrap_or(Value::Null);
        return Ok(clean_result(&said));
    }
    let mut lines = crate::ai::lines(res);
    while let Some(line) = signal.race(lines.next()).await? {
        let Ok(ev) = serde_json::from_str::<Value>(&line?) else { continue };
        match ev.get("type").and_then(Value::as_str) {
            Some("status") => (ctx.status)(&text(ev.get("text"), 200)),
            Some("error") => {
                let e = text(ev.get("error"), 500);
                bail!("{}", if e.is_empty() { "It didn't work." } else { &e });
            }
            Some("result") => return Ok(clean_result(&ev)),
            _ => {}
        }
    }
    bail!("{app_name} stopped before finishing.")
}

/// url.host: the name and the port when it isn't the usual one.
fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| {
            u.host_str().map(|h| match u.port() {
                Some(p) => format!("{h}:{p}"),
                None => h.to_string(),
            })
        })
        .unwrap_or_else(|| url.to_string())
}

async fn added(entry: AppEntry) -> LiveApp {
    let looked = if entry.enabled {
        manifest_of(&entry.url, false).await
    } else {
        super::Looked { manifest: None, problem: "switched off".into() }
    };
    let m = looked.manifest.clone();
    // (Not running: shown as it last was, without its tools.)
    let was = if m.is_none() { last_known(&entry.url).map(Rc::new) } else { None };
    let d = m.clone().or(was);
    let tools: Vec<LiveTool> = m
        .iter()
        .flat_map(|m| m.tools.iter().map(move |t| (m.clone(), t.clone())))
        .map(|(m, t)| {
            let (url, app_name, name) = (entry.url.clone(), m.name.clone(), t.name.clone());
            let saying = t.saying.clone().map(|s| Rc::new(move |_: &Map<String, Value>| s.clone()) as super::Saying);
            LiveTool {
                name: format!("{}_{}", m.id, t.name),
                label: t.label.clone().filter(|l| !l.is_empty()).unwrap_or_else(|| t.name.replace('_', " ")),
                description: t.description.clone(),
                parameters: t.parameters.clone().unwrap_or_else(|| json!({ "type": "object", "properties": {} })),
                hidden: t.hidden == Some(true),
                listed: None,
                saying,
                run: Rc::new(move |args, ctx| {
                    let (url, app_name, name) = (url.clone(), app_name.clone(), name.clone());
                    Box::pin(async move { call(&url, &app_name, &name, args, &ctx).await.map(ToolDone::from) })
                }),
            }
        })
        .collect();
    let some = |f: &dyn Fn(&crate::shared::protocol::Manifest) -> Option<String>| d.as_deref().and_then(f);
    LiveApp {
        id: d.as_ref().map(|d| d.id.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| entry.url.clone()),
        name: d.as_ref().map(|d| d.name.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| host_of(&entry.url)),
        description: d.as_ref().map(|d| d.description.clone()).unwrap_or_default(),
        icon: some(&|d| d.icon.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| "box".into()),
        guide: m.as_ref().and_then(|m| m.guide.clone()).unwrap_or_default(),
        built_in: false,
        url: entry.url.clone(),
        page: some(&|d| d.page.clone()).unwrap_or_default(),
        version: m.as_ref().and_then(|m| m.version.clone()).unwrap_or_default(),
        enabled: entry.enabled,
        running: m.is_some(),
        problem: looked.problem,
        wants: d.as_ref().map(|d| d.wants.iter().map(|w| w.as_str().to_string()).collect()).unwrap_or_default(),
        restart: m.as_ref().is_some_and(|m| m.restart == Some(true)),
        examples: m.as_ref().map(|m| m.examples.clone()).unwrap_or_default(),
        grants: entry.grants,
        launch: d.as_ref().and_then(|d| d.launch.clone()),
        offered_to: None,
        tools: Rc::new(tools),
    }
}

/// Asks an app to restart itself (one whose manifest says it can), then waits until it answers again. The app may
/// build itself first, so its answer can take a while; `rebuilt` passes on whether it said it did.
pub async fn restart_app(url: &str, name: &str) -> Res<Restarted> {
    let mut r =
        client::http().post(format!("{url}/api/portal/restart")).header("content-type", "application/json").body("{}");
    for (k, v) in headers_for(url) {
        r = r.header(k, v);
    }
    let signal = Signal::timeout(5 * 60_000);
    let Ok(res) = client::send(r, &signal).await else {
        bail!("{name} isn't answering, so it can't be asked to restart. Start it the way you usually do.");
    };
    let status = res.status();
    let said: Value = signal.race(res.json()).await.ok().and_then(Result::ok).unwrap_or(Value::Null);
    if !status.is_success() {
        let e = text(said.get("error"), 600);
        bail!("{}", if e.is_empty() { format!("{name} said {}.", status.as_u16()) } else { e });
    }
    // It ends a moment after answering, and the new copy needs a moment to come up: first let it go, then wait for it.
    // No fixed wait: it's asked until it stops answering (three seconds at most), then until it answers again.
    let t0 = js::now();
    while js::now() - t0 < 3000 && manifest_of(url, true).await.manifest.is_some() {
        sleep(100).await;
    }
    let t0 = js::now();
    while js::now() - t0 < 60_000 {
        if let Some(m) = manifest_of(url, true).await.manifest {
            let rebuilt = said.get("rebuilt") == Some(&Value::Bool(true));
            return Ok(Restarted { ok: true, rebuilt, version: m.version.clone().unwrap_or_default() });
        }
        sleep(if js::now() - t0 < 5000 { 100 } else { 500 }).await;
    }
    bail!("{name} ended but didn't come back within a minute. Start it the way you usually do.")
}

/// Every app, as it stands right now.
pub async fn live_apps() -> Vec<LiveApp> {
    let entries = crate::store::read_settings().apps.clone();
    let list = futures_util::future::join_all(entries.into_iter().map(added)).await;
    // (Two added apps with the same id: the first keeps it, so tool names stay unique.)
    let mut ids = HashSet::new();
    let mut out: Vec<LiveApp> = list.into_iter().filter(|a| ids.insert(a.id.clone())).collect();
    out.extend([
        super::mail::mail_app(crate::own::Kind::Chat),
        super::drive::drive_app(),
        super::web::web_app(),
        super::skills::skills_app(),
    ]);
    out
}
