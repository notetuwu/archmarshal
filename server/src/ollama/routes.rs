// /api/ollama…: installed and running, installing and updating it, the library, downloads, deleting a model.
use super::common::{INSTALL_COMMAND, install_view, ollama, ollama_json, remote, url};
use super::install::install_ollama;
use super::program::{gpu_info, ollama_installed, running};
use super::pulls::{cancel, pull, pull_view, pull_views};
use super::recommend::{library_tags, recommend, search_library};
use super::update::{ensure_ollama, ollama_update};
use crate::base::reply::reply;
use crate::base::*;
use std::time::Duration;

/// /api/ollama…: see the top of the file.
pub async fn handle_ollama(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p != "/api/ollama" && !p.starts_with("/api/ollama/") {
        return Ok(None);
    }
    let body = if method == "GET" { Value::Null } else { req.json().await? };
    let name = js::trim(&body.get("name").filter(|n| js::truthy(n)).map(js::text).unwrap_or_default()).to_string();
    let update = ollama_update();
    match (method, p) {
        ("GET", "/api/ollama/update") => return reply(200, &update.status(false).await?),
        ("POST", "/api/ollama/update/check") => return reply(200, &update.status(true).await?),
        ("POST", "/api/ollama/update") => {
            let why = update.start().await;
            return if why.is_empty() {
                reply(202, &json!({ "ok": true }))
            } else {
                reply(409, &json!({ "error": why }))
            };
        }
        _ => {}
    }
    if method != "GET" && update.running() {
        return reply(409, &json!({ "error": "Ollama is being updated." }));
    }
    if method == "GET" && p == "/api/ollama" {
        return reply(200, &overview().await);
    }
    if p == "/api/ollama/install" && method == "POST" {
        if remote() {
            return reply(409, &json!({ "error": "Ollama's address is another computer. Install Ollama there." }));
        }
        if !cfg!(windows) {
            return reply(400, &json!({ "error": format!("Run this in a terminal: {INSTALL_COMMAND}") }));
        }
        install_ollama();
        return reply(200, &install_view(true));
    }
    // Started by hand (for when Settings says it doesn't start by itself).
    if p == "/api/ollama/start" && method == "POST" {
        if remote() {
            return reply(409, &json!({ "error": "Ollama's address is another computer. Start Ollama there." }));
        }
        if ensure_ollama(true).await {
            return reply(200, &json!({ "ok": true }));
        }
        let error = if ollama_installed() {
            "Ollama didn't answer after it was started. Try again in a moment."
        } else {
            "Ollama isn't installed here."
        };
        return reply(409, &json!({ "error": error }));
    }
    if method == "GET" && p == "/api/ollama/library" {
        let q = req.q("q");
        let cap: String = req.q("cap").chars().filter(char::is_ascii_lowercase).collect();
        return match search_library(js::cut(&q, 60), &cap).await {
            Ok(m) => reply(200, &m),
            Err(e) => reply(502, &json!({ "error": e.message })),
        };
    }
    if method == "GET" && p == "/api/ollama/tags" {
        let model = req.q("model");
        if !re!(r"^[\w.\-/]{1,80}$").is_match(&model) {
            return reply(400, &json!({ "error": "That isn't a model name." }));
        }
        return match library_tags(&model).await {
            Ok(t) => reply(200, &t),
            Err(e) => reply(502, &json!({ "error": e.message })),
        };
    }
    if method == "GET" && p == "/api/ollama/recommend" {
        let gpu = if remote() { None } else { gpu_info().await };
        let Some(gpu) = gpu else { return reply(200, &json!({ "gpu": null, "models": [] })) };
        return match recommend(gpu.mem_gb, gpu.unified == Some(true), 4).await {
            Ok(models) => reply(200, &json!({ "gpu": gpu, "models": models })),
            Err(e) => reply(502, &json!({ "error": e.message })),
        };
    }
    // Model names as Ollama writes them: "qwen3.5:9b", "library/model:tag", "hf.co/user/repo:Q4_K_M".
    if !re!(r"^[\w.\-/:]{1,120}$").is_match(&name) {
        return reply(400, &json!({ "error": "That isn't a model name." }));
    }
    if method == "POST" && p == "/api/ollama/pull" {
        if !ensure_ollama(true).await {
            return reply(409, &json!({ "error": "Ollama isn't running. Install or start it first." }));
        }
        if pull_view(&name).is_none_or(|p| p.done) {
            pull(&name);
        }
        return reply(202, &pull_view(&name));
    }
    if method == "POST" && p == "/api/ollama/cancel" {
        cancel(&name);
        return reply(200, &json!({ "ok": true }));
    }
    if method == "DELETE" && p == "/api/ollama/model" {
        return match ollama("/api/delete", "DELETE", Some(&json!({ "model": name })), 20_000, None).await {
            Ok(_) => reply(200, &json!({ "ok": true })),
            Err(e) => reply(500, &json!({ "error": e.message })),
        };
    }
    reply(404, &json!({ "error": "Not found" }))
}

/// GET /api/ollama: whether it's installed and running, its version, the graphics card, its models and downloads.
async fn overview() -> Value {
    let far = remote();
    // (The page doesn't wait for an update: it only looks.)
    let up = if far {
        let r = client::http().get(format!("{}/api/tags", url())).timeout(Duration::from_secs(6));
        r.send().await.is_ok_and(|r| r.status().is_success())
    } else if ollama_update().running() {
        running().await
    } else {
        ensure_ollama(false).await
    };
    let none = || json!({ "models": [] });
    let version = async {
        if !up {
            return String::new();
        }
        let v = ollama_json("/api/version", 4000).await.ok();
        v.and_then(|j| j.get("version").filter(|v| js::truthy(v)).map(js::text)).unwrap_or_default()
    };
    let tags = async { if up { ollama_json("/api/tags", 4000).await.unwrap_or_else(|_| none()) } else { none() } };
    let ps = async { if up { ollama_json("/api/ps", 4000).await.unwrap_or_else(|_| none()) } else { none() } };
    let gpu = async { if far { None } else { gpu_info().await } };
    let (version, tags, ps, gpu) = futures_util::join!(version, tags, ps, gpu);
    let list = |v: &Value| v.get("models").and_then(Value::as_array).cloned().unwrap_or_default();
    let loaded: Vec<Value> = list(&ps).iter().map(|m| m.get("name").cloned().unwrap_or(Value::Null)).collect();
    let mut models: Vec<Value> = list(&tags)
        .iter()
        .map(|m| {
            let detail =
                |k: &str| m.pointer(&format!("/details/{k}")).filter(|v| js::truthy(v)).cloned().unwrap_or(json!(""));
            let name = m.get("name").cloned().unwrap_or(Value::Null);
            let mut o = Map::new();
            o.insert("name".into(), name.clone());
            if let Some(size) = m.get("size") {
                o.insert("size".into(), size.clone());
            }
            o.insert("params".into(), detail("parameter_size"));
            o.insert("quant".into(), detail("quantization_level"));
            o.insert("loaded".into(), json!(loaded.contains(&name)));
            Value::Object(o)
        })
        .collect();
    models.sort_by(|a, b| crate::ai::locale_compare(&js::text(&a["name"]), &js::text(&b["name"])));
    json!({
        "installed": if far { up } else { ollama_installed() || up },
        "running": up,
        "version": version,
        "gpu": gpu,
        "url": url(),
        "remote": far,
        "models": models,
        "pulls": pull_views(),
        "install": install_view(cfg!(windows)),
    })
}
