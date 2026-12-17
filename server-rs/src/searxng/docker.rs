// Docker as SearXNG needs it: its command, whether it's installed and running, starting Docker Desktop, and installing
// it with winget on Windows.
use super::Job;
use super::state::step;
use crate::base::*;
use std::cell::RefCell;
use std::path::PathBuf;

fn desktop_dir() -> PathBuf {
    let pf = std::env::var("ProgramFiles").ok().filter(|p| !p.is_empty()).unwrap_or_else(|| "C:\\Program Files".into());
    files::resolve(PathBuf::from(pf).join("Docker").join("Docker"))
}
/// Docker's command: its full path on Windows, so it's found right after installing (before PATH is refreshed).
fn docker_bin() -> PathBuf {
    let full = desktop_dir().join("resources").join("bin").join("docker.exe");
    if cfg!(windows) && full.exists() { full } else { "docker".into() }
}
/// Runs docker with these arguments within `ms` (20 s when None): what it printed, trimmed; an error with the last
/// line of what it said.
pub async fn docker(args: &[&str], ms: Option<u64>) -> Res<String> {
    let opts = proc::Opts { timeout: ms.unwrap_or(20_000), most: 4 << 20, ..Default::default() };
    let ran = match proc::run(docker_bin(), args, opts).await {
        Ok(r) => r,
        Err(e) => bail!("spawn docker {}", if e.kind.is_empty() { "failed" } else { e.kind }),
    };
    if ran.ok() {
        return Ok(js::trim(&ran.out()).to_string());
    }
    let said = ran.err();
    let said = if said.is_empty() { format!("Command failed: docker {}", args.join(" ")) } else { said };
    let last = js::trim(&said).split('\n').next_back().unwrap_or("").to_string();
    bail!("{}", if last.is_empty() { "docker failed".into() } else { last })
}

/// "missing": no Docker; "stopped": Docker is installed but its engine isn't running; "ok".
pub async fn docker_state() -> &'static str {
    match docker(&["version", "--format", "{{.Server.Version}}"], Some(8000)).await {
        Ok(_) => "ok",
        Err(e) if re!(r"(?i)not recognized|ENOENT|not found").is_match(&e.message) => "missing",
        Err(_) => "stopped",
    }
}

/// Starts Docker Desktop on Windows and waits up to two minutes for its engine.
pub async fn start_docker() -> Res {
    let exe = desktop_dir().join("Docker Desktop.exe");
    if !cfg!(windows) || !exe.exists() {
        bail!("Docker isn't running: start Docker, then try again");
    }
    // -Autostart is what Windows' own start-at-login uses: Docker comes up in the tray without opening its dashboard.
    let mut c = proc::cmd(&exe);
    c.arg("-Autostart").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null());
    c.stderr(std::process::Stdio::null());
    if let Ok(mut child) = c.spawn() {
        go(async move { child.wait().await });
    }
    for _ in 0..60 {
        sleep(2000).await;
        if docker_state().await == "ok" {
            return Ok(());
        }
    }
    bail!("Docker Desktop didn't start in time: open it, wait until it says it's running, then try again")
}

/// Installs Docker Desktop with winget (Windows asks for permission). It may need WSL and a restart before it runs.
pub async fn install_docker(j: &RefCell<Job>) -> Res {
    if !cfg!(windows) {
        bail!("Docker isn't installed: install Docker (docker.com), then try again");
    }
    step(j, "docker-install", "Installing Docker Desktop (Windows will ask for permission; this takes a few minutes)…");
    let args = [
        "install",
        "-e",
        "--id",
        "Docker.DockerDesktop",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
    ];
    let ran =
        proc::run("winget", &args, proc::Opts { timeout: 30 * 60_000, most: 8 << 20, ..Default::default() }).await;
    let there = desktop_dir().join("Docker Desktop.exe").exists();
    match ran {
        Err(_) if !there => {
            bail!("Couldn't install Docker: winget is missing. Get Docker Desktop from docker.com, then try again")
        }
        Ok(r) if !r.ok() && !there => {
            let out = r.out();
            let out =
                if js::trim(&out).is_empty() { format!("Command failed: winget {}", args.join(" ")) } else { out };
            bail!("Couldn't install Docker Desktop: {}", js::trim(&out).split('\n').next_back().unwrap_or(""))
        }
        _ => {}
    }
    step(j, "docker-start", "Starting Docker for the first time…");
    if start_docker().await.is_err() {
        bail!(
            "Docker Desktop is installed. Restart the computer, open Docker Desktop once and accept its terms, then press Set up again"
        );
    }
    Ok(())
}
