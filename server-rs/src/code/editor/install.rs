// Downloading the language servers with npm into data/lsp, removing them, and the list the page is shown.
use super::find::{kit_dir, npm, own_in, ready};
use super::running::stop_kit;
use super::servers::{SERVERS, WIN, kit, server};
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::shared::editor::{LspList, LspServerInfo, LspSource};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;

thread_local! {
    static INSTALLING: RefCell<HashMap<&'static str, Shared<()>>> = RefCell::default();
    static FAILED: RefCell<HashMap<&'static str, String>> = RefCell::default();
}
/// "typescript 7.0.1": the package and its version, as installed in the folder.
pub fn version_in(dir: &Path, p: &str) -> String {
    let file = dir.join("node_modules").join(p).join("package.json");
    match files::read_json::<Value>(&file) {
        Some(v) => format!("{p} {}", v.get("version").map_or("undefined".into(), |v| js::text(v))),
        None => p.to_string(),
    }
}
pub fn versions(k: &str) -> String {
    kit(k).pkgs.iter().map(|p| version_in(&kit_dir(k), p)).collect::<Vec<_>>().join(", ")
}
pub fn list(root: Option<&Path>) -> LspList {
    let servers = SERVERS
        .iter()
        .map(|s| {
            let own = own_in(s, root);
            let kit_ready = s.kit.is_some() && ready(s, None);
            let is_ready = ready(s, root);
            let failed = s.kit.and_then(|k| FAILED.with_borrow(|f| f.get(k).cloned()));
            LspServerInfo {
                id: s.id.into(),
                name: s.name.into(),
                exts: s.exts.iter().map(|e| (*e).to_string()).collect(),
                source: if s.kit.is_some() { LspSource::Download } else { LspSource::Path },
                ready: is_ready,
                installing: s.kit.filter(|k| INSTALLING.with_borrow(|i| i.contains_key(k))).map(|_| true),
                error: failed.or_else(|| {
                    (s.kit.is_none() && !is_ready).then(|| format!("{} isn't on the PATH.", s.cmd.unwrap_or_default()))
                }),
                what: match (own, s.kit) {
                    (Some(_), _) => {
                        format!("the folder's own {}", version_in(root.unwrap_or(Path::new("")), "typescript"))
                    }
                    (None, Some(k)) if kit_ready => versions(k),
                    (None, Some(k)) => kit(k).pkgs.join(", "),
                    (None, None) => s.cmd.unwrap_or_default().into(),
                },
                size: s.kit.map(|k| kit(k).size),
            }
        })
        .collect();
    LspList { servers, npm: npm().is_some() }
}
/// The list as the page is sent it.
pub fn list_json(root: Option<&Path>) -> Value {
    let l = list(root);
    json!({ "npm": l.npm, "servers": l.servers })
}

pub const NO_NPM: &str =
    "Installing it needs npm, which comes with Node.js. Install Node.js from nodejs.org, then try again.";
pub async fn install(id: &str) -> Res {
    let Some(k) = server(id).and_then(|s| s.kit) else {
        bail!(400; "That one isn't a download: install it yourself, so it's on the PATH.")
    };
    let Some(npm) = npm() else { return Err(fail!(400; "{NO_NPM}")) };
    if let Some(was) = INSTALLING.with_borrow(|i| i.get(k).cloned()) {
        was.await;
        return Ok(());
    }
    FAILED.with_borrow_mut(|f| f.remove(k));
    let pkgs: Vec<String> = kit(k).pkgs.iter().map(|p| format!("{p}@latest")).collect();
    let job = shared(async move {
        if let Err(e) = npm_install(
            &npm,
            &kit_dir(k),
            &format!("archmarshal-lsp-{k}"),
            "A language server for Archmarshal's code editor",
            &pkgs,
        )
        .await
        {
            FAILED.with_borrow_mut(|f| f.insert(k, format!("It couldn't be installed: {}", e.message)));
        }
        INSTALLING.with_borrow_mut(|i| i.remove(k));
    });
    INSTALLING.with_borrow_mut(|i| i.insert(k, job.clone()));
    job.await;
    Ok(())
}
/// npm install into a folder of its own, with a package.json saying what it's for.
pub async fn npm_install(npm: &str, dir: &Path, name: &str, description: &str, pkgs: &[String]) -> Res {
    std::fs::create_dir_all(dir)?;
    let pkg = json!({ "name": name, "private": true, "description": description });
    std::fs::write(dir.join("package.json"), js::json2(&pkg))?;
    let mut args: Vec<String> =
        ["install", "--no-audit", "--no-fund", "--no-package-lock", "--omit=dev", "--loglevel=error"]
            .map(String::from)
            .to_vec();
    args.extend_from_slice(pkgs);
    // (npm is a .cmd on Windows: run through the shell, with nothing but fixed words on its line.)
    let c = if WIN {
        proc::shell(&format!("npm {}", args.join(" ")))
    } else {
        let mut c = proc::cmd(npm);
        c.args(&args);
        c
    };
    let ran = proc::finish(c, proc::Opts { cwd: Some(dir.to_path_buf()), most: 1 << 20, ..Default::default() }).await?;
    if ran.ok() {
        return Ok(());
    }
    let err = ran.err();
    let err = js::from(&err, -2000);
    let lines: Vec<&str> = err.trim().split('\n').filter(|l| !l.is_empty()).collect();
    let said = lines[lines.len().saturating_sub(3)..].join(" ");
    if said.is_empty() {
        bail!("npm stopped with code {}.", ran.code.map_or("null".into(), |c| c.to_string()))
    }
    bail!("{said}")
}
pub fn remove(id: &str) -> Res {
    let Some(k) = server(id).and_then(|s| s.kit) else {
        bail!(400; "That one isn't a download: it's a program of your own.")
    };
    if INSTALLING.with_borrow(|i| i.contains_key(k)) {
        bail!(409; "It's being installed right now.");
    }
    stop_kit(k);
    if let Err(e) = std::fs::remove_dir_all(kit_dir(k))
        && e.kind() != std::io::ErrorKind::NotFound
    {
        return Err(e.into());
    }
    FAILED.with_borrow_mut(|f| f.remove(k));
    Ok(())
}
