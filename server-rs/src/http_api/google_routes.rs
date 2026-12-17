// Google (Settings → Accounts, /api/google/…): the sign-in ID, the Gmail accounts, connecting and forgetting one.
use super::respond::{error, json};
use crate::base::{Handled, Rc, Req, Res, Value, client, js, json};
use crate::google::{self, Client};

/// The Google sign-in ID saved in the trip planner (its Settings → Accounts), to use here too: asked for only when
/// the person presses the button for it.
async fn planner_google_client() -> Res<(Value, Value)> {
    let apps = crate::apps::live_apps().await;
    let trip = apps.iter().find(|a| a.id == "trip" && a.running);
    let res = match trip {
        Some(t) => {
            let r = client::http().get(format!("{}/api/sync/client", t.url)).timeout(std::time::Duration::from_secs(8));
            r.send().await.ok()
        }
        None => None,
    };
    let answered = res.is_some();
    let c: Value = match res {
        Some(r) if r.status().is_success() => r.json().await.unwrap_or(Value::Null),
        _ => Value::Null,
    };
    let (id, secret) = (c.get("id").cloned().unwrap_or_default(), c.get("secret").cloned().unwrap_or_default());
    if !js::truthy(&id) || !js::truthy(&secret) {
        bail!(
            "{}",
            if answered {
                "The trip planner has no Google client saved (its Settings → Accounts)."
            } else {
                "The trip planner isn't running."
            }
        );
    }
    Ok((js::text(&id).into(), js::text(&secret).into()))
}
fn status() -> Handled {
    json(200, &google::google_status())
}
fn email(b: &Value) -> String {
    b.get("email").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}

pub async fn google_routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/google/drive-account" && method == "PUT" {
        google::set_drive_account(&email(&req.json().await?))?;
        return status();
    }
    // Google (Settings → Accounts): the sign-in ID, the Gmail accounts, connecting and forgetting one.
    if p == "/api/google" && method == "GET" {
        return status();
    }
    if p == "/api/google/client" && method == "PUT" {
        let b = req.json().await?;
        let set = async {
            // "from the trip planner": the client it has saved, which works here too once the Gmail API is on in its
            // project.
            let c: Client = if js::truthy(b.get("fromPlanner").unwrap_or(&Value::Null)) {
                let (id, secret) = planner_google_client().await?;
                google::parse_client(&id, &secret)?
            } else {
                let none = Value::Null;
                google::parse_client(b.get("id").unwrap_or(&none), b.get("secret").unwrap_or(&none))?
            };
            google::set_client(Some(c)).await
        };
        return match set.await {
            Ok(()) => status(),
            Err(e) => error(400, &e.message),
        };
    }
    // The Copy buttons beside the sign-in ID: the ID and its secret, to use the same client somewhere else.
    if p == "/api/google/client" && method == "GET" {
        return match google::client_for_copy() {
            Some(c) => json(200, &json!({ "id": c.id, "secret": c.secret })),
            None => error(404, "No sign-in ID is saved."),
        };
    }
    if p == "/api/google/client" && method == "DELETE" {
        google::set_client(None).await?;
        return status();
    }
    if p == "/api/google/gmail/signin" && method == "POST" {
        let started = async {
            let b = req.json().await?;
            let yes = |k: &str| b.get(k) == Some(&Value::Bool(true));
            google::start_gmail_sign_in(yes("drive"), yes("cloud")).await
        };
        return match started.await {
            Ok(url) => json(200, &json!({ "url": url })),
            Err(e) => error(400, &e.message),
        };
    }
    if p == "/api/google/gmail/signout" && method == "POST" {
        google::gmail_sign_out(&email(&req.json().await?)).await?;
        return status();
    }
    Ok(None)
}
