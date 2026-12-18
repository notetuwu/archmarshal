// The voice engine: onnxruntime's own library, which the `ort` crate loads in the voice worker. Nothing of it comes with
// the app: the first download of a model (voice input's or reading aloud's) gets Microsoft's release of it for this
// system from GitHub, pinned by version and SHA-256 (fetch_engine.rs). An install that had the engine of the Node
// server (transformers.js and onnxruntime-node) keeps it: onnxruntime-node holds the same library. A copy run from its
// folder uses the one in its node_modules.
use super::files::{read_json, voice_dir};
use crate::base::*;
use std::cell::RefCell;
use std::path::{Path, PathBuf};

/// Microsoft's onnxruntime release this version downloads: its version, and for each system its archive's name, size
/// and SHA-256.
pub const ORT_VERSION: &str = "1.30.0";
pub struct Pinned {
    pub name: &'static str,
    pub size: i64,
    pub sha256: &'static str,
}
pub fn pinned() -> Option<Pinned> {
    let p = |name, size, sha256| Some(Pinned { name, size, sha256 });
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => p(
            "onnxruntime-win-x64-1.30.0.zip",
            82645522,
            "c6ba983baf5681af108599675d2a89c2d145512d02de28aed0bff177cd0ba949",
        ),
        ("windows", "aarch64") => p(
            "onnxruntime-win-arm64-1.30.0.zip",
            83954906,
            "e53db8a50b23ae35be901cc93428baf997dc8d420333b097b2eae53d3ea9f2d3",
        ),
        ("macos", "aarch64") => p(
            "onnxruntime-osx-arm64-1.30.0.tgz",
            42373116,
            "6ebb5062a934537c352937821f9fe9718e7de1a2db1122a93dd363ffd53a7012",
        ),
        ("linux", "x86_64") => p(
            "onnxruntime-linux-x64-1.30.0.tgz",
            11306877,
            "a5ed5a3cac51fbb2e90da632ae43d19212faaa20e76484e62bcb7c23ddb3b3fd",
        ),
        ("linux", "aarch64") => p(
            "onnxruntime-linux-aarch64-1.30.0.tgz",
            10269495,
            "e16a27a8ed330bbc698df7330b0cf56e722f354e3bcc92118682c74ef3c3e3da",
        ),
        _ => None,
    }
}
/// Which engine this version was built with, and how big its download is (the build may pass them; else the pinned onnxruntime).
pub fn engine_id() -> &'static str {
    option_env!("ARCHMARSHAL_VOICE_ENGINE").filter(|s| !s.is_empty()).unwrap_or("ort-1.30.0")
}
pub fn engine_size() -> i64 {
    option_env!("ARCHMARSHAL_VOICE_ENGINE_SIZE")
        .and_then(|s| s.parse().ok())
        .unwrap_or_else(|| pinned().map_or(0, |p| p.size))
}
pub fn engine_dir() -> PathBuf {
    voice_dir().join("engine")
}

/// Whether an engine's id ("ort-1.30.0", "transformers-4.3.2-ort-1.30.0") names an onnxruntime the `ort` crate takes.
pub fn suits(id: &str) -> bool {
    let Some(at) = id.rfind("ort-") else { return false };
    let mut v = id[at + 4..].split('.');
    v.next() == Some("1") && v.next().and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m >= ort::MINOR_VERSION)
}
fn is_library(name: &str) -> bool {
    if cfg!(windows) {
        name.eq_ignore_ascii_case("onnxruntime.dll")
    } else if cfg!(target_os = "macos") {
        name.starts_with("libonnxruntime") && name.ends_with(".dylib")
    } else {
        name.starts_with("libonnxruntime.so")
    }
}
/// The library in a folder, or in onnxruntime-node's folder for this system under it.
fn library_in(dir: &Path) -> Option<PathBuf> {
    let direct = |d: &Path| {
        let mut found: Vec<PathBuf> = std::fs::read_dir(d)
            .ok()?
            .flatten()
            .filter(|e| e.file_name().to_str().is_some_and(is_library))
            .map(|e| e.path())
            .collect();
        found.sort();
        found.into_iter().next()
    };
    if let Some(l) = direct(dir).or_else(|| direct(&dir.join("lib"))) {
        return Some(l);
    }
    let bin = dir.join("node_modules").join("onnxruntime-node").join("bin");
    let arch = if std::env::consts::ARCH == "aarch64" { "arm64" } else { "x64" };
    let plat = match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        o => o,
    };
    let mut napi: Vec<PathBuf> = std::fs::read_dir(&bin).ok()?.flatten().map(|e| e.path()).collect();
    napi.sort();
    napi.into_iter().find_map(|n| direct(&n.join(plat).join(arch)))
}
/// onnxruntime's own library, for the `ort` crate: the downloaded engine's when it suits, else (a copy run from its
/// folder) the one in its node_modules.
pub fn engine_library() -> Option<PathBuf> {
    let dir = engine_dir();
    let id = read_json(&dir.join("engine.json"))["id"].as_str().unwrap_or("").to_string();
    if suits(&id) {
        if let Some(l) = library_in(&dir) {
            return Some(l);
        }
    }
    if crate::desktop::packaged() {
        return None;
    }
    let pkg = files::resolve("node_modules/onnxruntime-node/package.json");
    let version = read_json(&pkg)["version"].as_str().map(|v| format!("ort-{v}"))?;
    suits(&version).then(|| library_in(&files::resolve("."))).flatten()
}
pub fn engine_here() -> bool {
    !crate::desktop::packaged() || engine_library().is_some()
}

/// A part of Archmarshal that uses the voice engine (onnxruntime): it stays as long as one does.
pub use super::EngineUser;
thread_local! {
    static USERS: RefCell<Vec<EngineUser>> = const { RefCell::new(Vec::new()) };
}
pub fn add_engine_user(u: EngineUser) {
    USERS.with_borrow_mut(|v| v.push(u));
}
pub fn engine_users() -> Vec<EngineUser> {
    crate::speech::register();
    USERS.with_borrow(Clone::clone)
}
