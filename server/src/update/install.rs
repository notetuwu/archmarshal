// Installing an update: the release file downloaded (to disk, checked as it comes), then the Windows installer run
// silently, or the new files swapped in by a small script that waits for this one to exit and starts the new version
// without a window.
use super::kept::{NAME, failed, home, ua};
use super::launch::{launch, run};
use super::mode::mac_bundle;
use super::state::STATUS;
use super::swap::{Swap, sh_script, windows_script};
use crate::base::{Fail, Res, client, files};
use crate::shared::update::{Asset, UpdateInfo, UpdateMode, UpdatePhase};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

async fn download(asset: &Asset, to: &Path) -> Res {
    STATUS.with_borrow_mut(|s| {
        s.phase = UpdatePhase::Downloading;
        s.received = 0;
        s.total = asset.size;
        s.error = None;
    });
    let c = client::base().redirect(reqwest::redirect::Policy::limited(10)).build()?;
    let fetch = async {
        let res = c.get(&asset.url).header("User-Agent", ua()).send().await?;
        if !res.status().is_success() {
            return Err(Fail::new(format!("The download failed: HTTP {}.", res.status().as_u16())));
        }
        if STATUS.with_borrow(|s| s.total == 0) {
            let n = res.content_length().unwrap_or(0) as i64;
            STATUS.with_borrow_mut(|s| s.total = n);
        }
        let (mut file, mut hash) = (std::fs::File::create(to)?, Sha256::new());
        let mut body = res.bytes_stream();
        while let Some(chunk) = body.next().await {
            let chunk = chunk?;
            hash.update(&chunk);
            file.write_all(&chunk)?;
            STATUS.with_borrow_mut(|s| s.received += chunk.len() as i64);
        }
        file.sync_all()?;
        Ok(hex::encode(hash.finalize()))
    };
    let sum = tokio::time::timeout(Duration::from_secs(20 * 60), fetch)
        .await
        .map_err(|_| Fail::new("The operation was aborted due to timeout"))??;
    if asset.sha256.as_ref().is_some_and(|want| *want != sum) {
        let _ = std::fs::remove_file(to);
        return Err(Fail::new("The download is damaged (its checksum doesn't match). Try again."));
    }
    Ok(())
}

pub async fn install(i: UpdateInfo) -> Res {
    let asset = i.asset.clone().ok_or_else(|| Fail::new("No release file"))?;
    let log = crate::store::data().join("logs").join("update.log");
    if i.mode == UpdateMode::Installer {
        let setup = std::env::temp_dir().join(&asset.name);
        download(&asset, &setup).await?;
        STATUS.with_borrow_mut(|s| s.phase = UpdatePhase::Installing);
        std::fs::create_dir_all(log.parent().unwrap_or(Path::new(".")))?;
        println!("Update: starting the installer for {} (its log: {}).", i.latest, files::text(&log));
        // (It waits for this app to exit, installs, and starts the new version without a window: see
        // packaging/archmarshal.iss.)
        let args = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS", "/FORCECLOSEAPPLICATIONS"];
        let mut args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        args.push(format!("/LOG={}", files::text(&log)));
        launch(&files::text(&setup), &args)?;
        crate::desktop::close_for_installer();
        crate::desktop::stop_server().await;
        crate::desktop::exit(0);
    }
    // Unpacked next to what it replaces (the same disk, so it's moved in, not copied).
    let mac = i.mode == UpdateMode::Mac;
    let target = if mac { mac_bundle().ok_or_else(|| Fail::new("No app bundle"))? } else { home() };
    let stage = target.parent().unwrap_or(Path::new(".")).join(".archmarshal-update");
    let _ = std::fs::remove_dir_all(&stage);
    std::fs::create_dir_all(&stage)?;
    let archive = stage.join(&asset.name);
    download(&asset, &archive).await?;
    STATUS.with_borrow_mut(|s| s.phase = UpdatePhase::Installing);
    std::fs::create_dir_all(log.parent().unwrap_or(Path::new(".")))?;
    let (a, st) = (files::text(&archive), files::text(&stage));
    match i.mode {
        // (ditto keeps the bundle's links, rights and signature.)
        UpdateMode::Mac => run("ditto", &["-x".into(), "-k".into(), a, st]).await?,
        UpdateMode::Linux => run("tar", &["-xzf".into(), a, "-C".into(), st]).await?,
        // (Windows' own tar reads zips.)
        _ => {
            let root =
                std::env::var("SystemRoot").ok().filter(|r| !r.is_empty()).unwrap_or_else(|| "C:\\Windows".into());
            let tar = files::text(PathBuf::from(root).join("System32").join("tar.exe"));
            run(&tar, &["-xf".into(), a, "-C".into(), st]).await?
        }
    }
    let _ = std::fs::remove_file(&archive);
    // What's swapped: the whole .app on macOS; the program and its app folder otherwise (the portable copy's data
    // folder stays).
    let fresh = stage.join(match i.mode {
        UpdateMode::Mac => "Archmarshal.app",
        UpdateMode::Linux => "archmarshal",
        _ => "Archmarshal",
    });
    let home = home();
    let items: Vec<(PathBuf, PathBuf)> = if mac {
        vec![(fresh.clone(), target.clone())]
    } else {
        vec![(fresh.join(NAME), home.join(NAME)), (fresh.join("app"), home.join("app"))]
    };
    for (from, _) in &items {
        if !from.exists() {
            let name = from.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            return Err(Fail::new(format!("The update doesn't contain {name}.")));
        }
    }
    let start = if mac { target.join("Contents").join("MacOS").join(NAME) } else { home.join(NAME) };
    let swap = Swap {
        log: files::text(&log),
        target: files::text(&target),
        home: files::text(&home),
        items: items.iter().map(|(f, t)| (files::text(f), files::text(t))).collect(),
        failed: files::text(failed()),
        start: files::text(&start),
        stage: files::text(&stage),
        pid: std::process::id(),
        mac,
    };
    if cfg!(windows) {
        // (Not in the staging folder: the script ends by deleting that folder, and PowerShell keeps the running script
        // open, so a script inside it would leave the folder behind.)
        let script = std::env::temp_dir().join(format!("archmarshal-swap-{}.ps1", std::process::id()));
        std::fs::write(&script, windows_script(&swap))?;
        let args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"];
        let mut args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        args.push(files::text(&script));
        launch("powershell.exe", &args)?;
    } else {
        let script = stage.join("swap.sh");
        std::fs::write(&script, sh_script(&swap))?;
        #[cfg(unix)]
        std::fs::set_permissions(&script, std::os::unix::fs::PermissionsExt::from_mode(0o755))?;
        launch("/bin/sh", &[files::text(&script)])?;
    }
    println!("Update: {} is swapped in once this one has closed.", i.latest);
    crate::desktop::stop_server().await;
    crate::base::sleep(300).await;
    crate::desktop::exit(0);
}
