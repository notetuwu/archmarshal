// SearXNG's container: what Docker says of it, whether it answers searches, its settings file, and setting it up,
// starting it again or removing it.
use super::Job;
use super::docker::{docker, docker_state, install_docker, start_docker};
use super::state::*;
use crate::base::*;
use std::cell::RefCell;
use std::time::Duration;

pub async fn container_state() -> String {
    docker(&["inspect", "-f", "{{.State.Status}}", NAME], Some(8000)).await.unwrap_or_default()
}
/// The folder the container reads its settings from, as Docker has it ("" when there's none).
async fn mount_of() -> String {
    let f = r#"{{range .Mounts}}{{if eq .Destination "/etc/searxng"}}{{.Source}}{{end}}{{end}}"#;
    docker(&["inspect", "-f", f, NAME], Some(8000)).await.unwrap_or_default()
}
/// The container reads its settings from a folder that is gone: it was made before Archmarshal's folder was moved or
/// renamed (Docker then keeps the old folder alive, and the settings written here never reach it). A folder that is
/// still there is another copy of Archmarshal's on this computer (the one worked on beside the one in use, each with
/// its own data): they share the one container as it is. (Seen on 2026-12-13: each copy, when started, took the
/// container away from the other and downloaded SearXNG again.)
pub async fn moved() -> bool {
    let at = mount_of().await;
    !at.is_empty()
        && files::text(files::resolve(&at)).to_lowercase() != files::text(dir()).to_lowercase()
        && !std::path::Path::new(&at).join("settings.yml").exists()
}
/// SearXNG's image is on this computer already (then it isn't downloaded again).
async fn have_image() -> bool {
    docker(&["image", "inspect", "-f", "{{.Id}}", IMAGE], Some(8000)).await.is_ok_and(|id| !js::trim(&id).is_empty())
}

/// Answers a JSON search? (Fresh SearXNG takes a few seconds to start.)
pub async fn answers() -> bool {
    if port() == 0 {
        return false;
    }
    let r = client::http().get(format!("{}/search?q=test&format=json", searxng_url())).timeout(Duration::from_secs(8));
    r.send().await.is_ok_and(|r| r.status().is_success())
}

fn write_config() -> Res {
    let d = dir();
    std::fs::create_dir_all(&d)?;
    let file = d.join("settings.yml");
    if file.exists() {
        return Ok(());
    }
    // The defaults, plus the JSON format apps search with; no rate limiter (only this computer can reach it).
    let key = hex::encode(js::random(24));
    let text = [
        "use_default_settings: true",
        "server:",
        &format!("  secret_key: \"{key}\""),
        "  limiter: false",
        "  image_proxy: false",
        "search:",
        "  formats:",
        "    - html",
        "    - json",
        "",
    ]
    .join("\n");
    std::fs::write(file, text)?;
    Ok(())
}

/// Sets SearXNG up, or (start) only starts Docker and SearXNG again: a start never installs Docker by itself.
pub async fn install(j: &RefCell<Job>) -> Res {
    let state = docker_state().await;
    if state == "missing" && j.borrow().action == "start" {
        bail!("Docker isn't installed: press Set up to install it");
    }
    if state == "missing" {
        install_docker(j).await?;
    }
    if state == "stopped" {
        step(j, "docker-start", "Starting Docker…");
        start_docker().await?;
    }
    write_config()?;
    let there = container_state().await;
    let elsewhere = !there.is_empty() && moved().await;
    if there.is_empty() || port() == 0 || elsewhere {
        // (A container left from a set-up whose port isn't known any more, or that reads another folder, is made anew.)
        if !there.is_empty() {
            let _ = docker(&["rm", "-f", NAME], None).await;
        }
        if !have_image().await {
            step(j, "pull", "Downloading SearXNG (about 200 MB)…");
            docker(&["pull", IMAGE], Some(15 * 60_000)).await?;
        }
        step(j, "run", "Starting SearXNG…");
        // (Made anew because the folder moved: on the port it had, which apps may have been told.)
        let p = if elsewhere && port() != 0 { port() } else { free_port(47716).await? };
        // Only this computer can reach it; it starts again with Docker.
        let (publish, volume) = (format!("127.0.0.1:{p}:8080"), format!("{}:/etc/searxng", files::text(dir())));
        let args = ["run", "-d", "--name", NAME, "--restart", "unless-stopped", "-p", &publish, "-v", &volume, IMAGE];
        docker(&args, Some(60_000)).await?;
        std::fs::write(state_file(), js::json(&json!({ "port": p })))?;
        set_port(Some(p));
    } else {
        step(j, "run", "Starting SearXNG…");
        docker(&["start", NAME], None).await?;
    }
    step(j, "wait", "Waiting for SearXNG to answer…");
    for _ in 0..45 {
        if answers().await {
            break;
        }
        sleep(2000).await;
    }
    if !answers().await {
        bail!("SearXNG started but doesn't answer searches yet: try again in a minute");
    }
    Ok(())
}

pub async fn uninstall(j: &RefCell<Job>) -> Res {
    if docker_state().await == "ok" {
        step(j, "remove", "Removing SearXNG…");
        let _ = docker(&["rm", "-f", NAME], None).await;
        // (Kept if something else uses it: an app's own SearXNG.)
        let _ = docker(&["rmi", IMAGE], Some(60_000)).await;
    } else if installed() {
        bail!("Docker isn't running: start it so SearXNG can be removed, then try again");
    }
    let _ = std::fs::remove_dir_all(dir());
    let _ = std::fs::remove_file(state_file());
    set_port(None);
    Ok(())
}
