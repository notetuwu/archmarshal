// Getting the engine and a model's files: a response written to a file, the engine's archive checked and unpacked, a
// model fetched file by file.
use super::Download;
use super::engine::{ORT_VERSION, engine_dir, engine_size, engine_users, pinned};
use super::files::{VoiceEngine, model, size_of, voice_dir};
use crate::base::*;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::io::Write;
use std::path::Path;

/// A failed request (offline, the name not found): told as "couldn't be reached".
pub fn unreachable(e: reqwest::Error) -> Fail {
    Fail::kind("TypeError", e.to_string())
}
pub async fn get(url: &str, signal: &Signal) -> Res<reqwest::Response> {
    signal.race(client::http().get(url).send()).await?.map_err(unreachable)
}

/// Writes a response's body to a file, counting what came.
pub async fn save(res: reqwest::Response, file: &Path, count: &dyn Fn(i64)) -> Res {
    let mut out = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(file)?);
    let mut body = res.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk.map_err(unreachable)?;
        out.write_all(&chunk)?;
        count(chunk.len() as i64);
    }
    out.flush()?;
    Ok(())
}

/// The engine: Microsoft's archive of onnxruntime for this system (ARCHMARSHAL_VOICE_URL: from elsewhere, to try
/// one), checked, its library taken out beside where it goes, then put in place of the one there was.
pub async fn fetch_engine(d: Rc<RefCell<Download>>, signal: &Signal) -> Res {
    *d.borrow_mut() = Download { stage: "engine".into(), received: 0, total: engine_size() };
    let other = std::env::var("ARCHMARSHAL_VOICE_URL").ok().filter(|u| !u.is_empty());
    let pin = pinned();
    let url = match (&other, &pin) {
        (Some(u), _) => u.clone(),
        (None, Some(p)) => {
            format!("https://github.com/microsoft/onnxruntime/releases/download/v{ORT_VERSION}/{}", p.name)
        }
        (None, None) => bail!("This version's voice engine isn't on GitHub ({}).", crate::desktop::version()),
    };
    let res = get(&url, signal).await?;
    if !res.status().is_success() {
        if res.status() == 404 {
            bail!("This version's voice engine isn't on GitHub ({}).", crate::desktop::version());
        }
        bail!("GitHub answered HTTP {} for the voice engine.", res.status().as_u16());
    }
    let total = res.content_length().map_or(0, |n| n as i64);
    d.borrow_mut().total = if total > 0 { total } else { engine_size() };
    let zip = url.to_ascii_lowercase().ends_with(".zip");
    let voice = voice_dir();
    let archive = voice.join(if zip { "engine-download.zip" } else { "engine-download.tar.gz" });
    let fresh = voice.join("engine-new");
    std::fs::create_dir_all(&voice)?;
    let _ = std::fs::remove_dir_all(&fresh);
    let r = async {
        let dd = d.clone();
        signal.race(save(res, &archive, &move |n| dd.borrow_mut().received += n)).await??;
        let want = d.borrow().total;
        if want != 0 && std::fs::metadata(&archive)?.len() as i64 != want {
            bail!("The voice engine came incomplete. Try again.");
        }
        let (a, f) = (archive.clone(), fresh.clone());
        let sha = pin.filter(|_| other.is_none()).map(|p| p.sha256);
        heavy(move || unpack(&a, &f, zip, sha)).await??;
        for u in engine_users() {
            (u.let_go)();
        }
        super::model::let_go();
        let _ = std::fs::remove_dir_all(engine_dir());
        std::fs::rename(&fresh, engine_dir())?;
        Ok(())
    }
    .await;
    let _ = std::fs::remove_file(&archive);
    let _ = std::fs::remove_dir_all(&fresh);
    r
}

/// The archive checked against its SHA-256, and onnxruntime's libraries in it put into `to`, with engine.json.
fn unpack(archive: &Path, to: &Path, zip: bool, sha256: Option<&str>) -> Res {
    if let Some(want) = sha256 {
        let (mut h, mut f, mut buf) = (Sha256::new(), std::fs::File::open(archive)?, vec![0u8; 1 << 20]);
        loop {
            let n = std::io::Read::read(&mut f, &mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        if hex::encode(h.finalize()) != want {
            bail!("The voice engine that came isn't the one this version needs.");
        }
    }
    std::fs::create_dir_all(to)?;
    let wanted = |name: &str| {
        let n = name.rsplit('/').next().unwrap_or("");
        n.eq_ignore_ascii_case("onnxruntime.dll")
            || n.eq_ignore_ascii_case("onnxruntime_providers_shared.dll")
            || (n.starts_with("libonnxruntime") && (n.contains(".so") || n.ends_with(".dylib")))
    };
    let broken = |e: &dyn std::fmt::Display| fail!("The voice engine couldn't be unpacked: {e}");
    if zip {
        let mut z = zip::ZipArchive::new(std::fs::File::open(archive)?).map_err(|e| broken(&e))?;
        for i in 0..z.len() {
            let mut f = z.by_index(i).map_err(|e| broken(&e))?;
            let name = f.name().map_err(|e| broken(&e))?.replace('\\', "/");
            if f.is_file() && wanted(&name) {
                let file = to.join(name.rsplit('/').next().unwrap_or(""));
                std::io::copy(&mut f, &mut std::fs::File::create(file)?)?;
            }
        }
    } else {
        let gz = flate2::read::GzDecoder::new(std::fs::File::open(archive)?);
        let mut t = tar::Archive::new(gz);
        for e in t.entries().map_err(|e| broken(&e))? {
            let mut e = e.map_err(|e| broken(&e))?;
            let name = e.path().map_err(|e| broken(&e))?.to_string_lossy().replace('\\', "/");
            if e.header().entry_type().is_file() && wanted(&name) {
                let file = to.join(name.rsplit('/').next().unwrap_or(""));
                std::io::copy(&mut e, &mut std::fs::File::create(file)?)?;
            }
        }
    }
    let has =
        std::fs::read_dir(to)?.flatten().any(|e| e.file_name().to_str().is_some_and(|n| n.contains("onnxruntime")));
    if !has {
        bail!("The voice engine that came isn't the one this version needs.");
    }
    std::fs::write(to.join("engine.json"), js::json(&json!({ "id": format!("ort-{ORT_VERSION}") })))?;
    Ok(())
}

/// A model's files, one after the other (those already whole are kept).
pub async fn fetch_model(m: VoiceEngine, d: &Rc<RefCell<Download>>, signal: &Signal) -> Res {
    let md = model(m);
    *d.borrow_mut() = Download { stage: "model".into(), received: 0, total: size_of(m) };
    for (f, size) in md.files {
        let file = md.dir.join(f);
        std::fs::create_dir_all(file.parent().unwrap_or(&md.dir))?;
        if std::fs::metadata(&file).is_ok_and(|s| s.len() as i64 == *size) {
            d.borrow_mut().received += size;
            continue;
        }
        let res = get(&format!("{}{f}", md.url), signal).await?;
        if !res.status().is_success() {
            bail!("huggingface.co answered HTTP {} for {f}.", res.status().as_u16());
        }
        let part = md.dir.join(format!("{f}.part"));
        let dd = d.clone();
        signal.race(save(res, &part, &move |n| dd.borrow_mut().received += n)).await??;
        if std::fs::metadata(&part)?.len() as i64 != *size {
            bail!("{f} came incomplete. Try again.");
        }
        std::fs::rename(&part, &file)?;
    }
    Ok(())
}
