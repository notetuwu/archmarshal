// The Java Photon runs with: one that's here and new enough, a portable Temurin JRE, or one installed with winget.
use super::super::fetch::{GetOpts, Got, client, get_url, room_for};
use super::{JAVA_NEEDED, JavaFound, photon_dirs};
use crate::base::*;
use std::path::{MAIN_SEPARATOR_STR, Path, PathBuf};

/// The major version in what `java -version` says ("1.8.0_402" → 8, "21.0.5" → 21).
pub fn java_major(said: &str) -> Option<u32> {
    let m = re!(r#"version "(\d+)(?:\.(\d+))?"#)
        .captures(said)
        .or_else(|| re!(r"(?i)(?:openjdk|java) (\d+)(?:\.(\d+))?").captures(said))?;
    let a: u32 = m[1].parse().ok()?;
    match m.get(2) {
        Some(b) if a == 1 => b.as_str().parse().ok(),
        _ => Some(a),
    }
}
fn version_in(said: &str) -> Option<String> {
    re!(r#"version "([^"]+)""#)
        .captures(said)
        .or_else(|| re!(r"(?i)(?:openjdk|java) ([\d.+]+)").captures(said))
        .map(|c| c[1].to_string())
}

async fn ask(java: &Path) -> Option<String> {
    let o = proc::Opts { timeout: 15_000, ..Default::default() };
    let r = proc::run(java, &["-version"], o).await.ok()?;
    // (Node's execFile: an error with nothing said on stderr is no answer.)
    if !r.ok() && r.err.is_empty() {
        return None;
    }
    Some(format!("{}{}", r.err(), r.out()))
}
const EXE: &str = if cfg!(windows) { "java.exe" } else { "java" };
/// java(.exe) in the bin folder of each folder directly inside `dir` (Program Files\Eclipse Adoptium\jdk-21…).
fn under(dir: &Path) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut names: Vec<String> = rd.flatten().map(|d| d.file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names.reverse();
    names.into_iter().map(|d| dir.join(d).join("bin").join(EXE)).collect()
}
/// The Javas worth asking, in this order: the portable one, JAVA_HOME, the one on PATH, the usual folders.
fn candidates(folder: Option<&str>) -> Vec<PathBuf> {
    let mut list = vec![];
    if let Some(f) = folder {
        list.extend(under(&photon_dirs(f).java));
    }
    if let Some(h) = std::env::var_os("JAVA_HOME").filter(|h| !h.is_empty()) {
        list.push(PathBuf::from(h).join("bin").join(EXE));
    }
    if let Some(p) = std::env::var_os("PATH") {
        for d in std::env::split_paths(&p) {
            let d = files::text(&d);
            if !d.is_empty() {
                list.push(PathBuf::from(d.trim_start_matches('"').trim_end_matches('"')).join(EXE));
            }
        }
    }
    if cfg!(windows) {
        let pfs =
            [std::env::var("ProgramFiles").ok(), std::env::var("ProgramW6432").ok(), Some(r"C:\Program Files".into())];
        for pf in pfs.into_iter().flatten().filter(|p| !p.is_empty()) {
            for v in ["Eclipse Adoptium", "Microsoft", "Java", "Zulu", "Amazon Corretto"] {
                list.extend(under(&Path::new(&pf).join(v)));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    list.into_iter().filter(|f| seen.insert(f.clone()) && f.exists()).collect()
}

/// The first Java here that's new enough (found None: none).
pub async fn find_java(folder: Option<&str>) -> JavaFound {
    let portable_dir = folder.map(|f| files::text(photon_dirs(f).java));
    for java in candidates(folder) {
        let Some(said) = ask(&java).await else { continue };
        if java_major(&said).is_some_and(|m| m >= JAVA_NEEDED) {
            let j = files::text(&java);
            let portable = portable_dir.as_ref().is_some_and(|d| j.starts_with(&format!("{d}{MAIN_SEPARATOR_STR}")));
            return JavaFound { found: Some(j), version: version_in(&said), portable };
        }
    }
    JavaFound::default()
}

fn arch() -> &'static str {
    if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" }
}
fn os_name() -> &'static str {
    if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else {
        "linux"
    }
}

/// A portable Temurin JRE: the zip Adoptium lists (about 50 MB), checked by its SHA-256, unpacked into
/// <search folder>/java. Nothing is installed.
pub async fn portable_java(folder: &str, signal: &Signal, tell: &dyn Fn(Got)) -> Res {
    let api = format!(
        "https://api.adoptium.net/v3/assets/latest/{JAVA_NEEDED}/hotspot?os={}&architecture={}&image_type=jre&vendor=eclipse",
        os_name(),
        arch()
    );
    let r = client::send(client().get(&api), &signal.within(30_000)).await?;
    if !r.status().is_success() {
        bail!("Adoptium answered {}.", r.status().as_u16());
    }
    let list: Value = r.json().await?;
    let pkg = list
        .as_array()
        .into_iter()
        .flatten()
        .map(|x| &x["binary"]["package"])
        .find(|p| p.is_object() && re!(r"\.(zip|tar\.gz)$").is_match(p["name"].as_str().unwrap_or("")));
    let link = pkg.map(|p| js::text(&p["link"])).unwrap_or_default();
    let Some(pkg) = pkg.filter(|_| link.starts_with("https://github.com/adoptium/")) else {
        bail!("Adoptium lists no Java to download for this computer.");
    };
    let dirs = photon_dirs(folder);
    let dl = dirs.java.join("download");
    let size = pkg["size"].as_f64().unwrap_or(0.0);
    room_for(folder, size * 3.0)?;
    std::fs::create_dir_all(&dl)?;
    let file = files::text(dl.join(js::text(&pkg["name"])));
    let o = GetOpts {
        signal,
        limit: &|| 0.0,
        tell,
        size: Some(size as i64).filter(|n| *n > 0),
        md5: None,
        sha256: pkg["checksum"].as_str().filter(|s| !s.is_empty()).map(Into::into),
    };
    get_url(&link, &file, o).await?;
    unpack(&file, &dirs.java, signal).await?;
    let _ = std::fs::remove_dir_all(&dl);
    Ok(())
}
pub fn tar() -> PathBuf {
    if cfg!(windows) {
        PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()))
            .join("System32")
            .join("tar.exe")
    } else {
        PathBuf::from("tar")
    }
}
async fn unpack(file: &str, into: &Path, signal: &Signal) -> Res {
    let o = proc::Opts { signal: Some(signal.clone()), ..Default::default() };
    let r = proc::run(tar(), &["-xf", file, "-C", &files::text(into)], o).await?;
    if r.ok() {
        return Ok(());
    }
    if signal.aborted() {
        bail!("Cancelled");
    }
    let err = r.err();
    bail!("Couldn't unpack Java. {}", js::from(err.trim(), -300))
}

/// Installs Temurin's JRE with winget (Windows asks for permission). Answers what went wrong ("" when winget says
/// nothing did): the caller looks for Java again either way, as "installed already" is an exit code too.
pub async fn install_java(signal: &Signal) -> Res<String> {
    if !cfg!(windows) {
        bail!("Installing Java works on Windows only. Use Portable Java.");
    }
    let id = format!("EclipseAdoptium.Temurin.{JAVA_NEEDED}.JRE");
    let args = ["install", "--id", &id, "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements"];
    let mut c = proc::cmd("winget");
    c.args(args).arg("--disable-interactivity");
    let o = proc::Opts { signal: Some(signal.clone()), ..Default::default() };
    let r = proc::finish(c, o).await.map_err(|e| fail!("winget can't be started. {}", e.message))?;
    if signal.aborted() {
        bail!("Cancelled");
    }
    if r.ok() {
        return Ok(String::new());
    }
    let said = format!("{}{}", r.out(), r.err());
    let said = re!(r"[\r\n\s\-\\|/█▒]+").replace_all(&said, " ");
    let code = r.code.map_or_else(|| "null".into(), |c| c.to_string());
    Ok(format!("winget ended with {code}. {}", js::from(said.trim(), -200)))
}
