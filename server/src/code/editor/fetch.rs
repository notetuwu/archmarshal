// Downloading a kit without npm: its newest version for this system is looked up in npm's registry or on PyPI, the
// package fetched over https into a file while its checksum is worked out, and refused when that isn't the one the
// registry gives.
use super::servers::{Get, Kit, arch, musl, platform};
use crate::base::*;
use base64::Engine;
use futures_util::StreamExt;
use sha2::{Digest, Sha256, Sha512};
use std::path::Path;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

pub const NPM: &str = "https://registry.npmjs.org";
pub const PYPI: &str = "https://pypi.org";
/// How long looking up a version may take, and the whole download.
const ASK_MS: u64 = 20_000;
const LOAD_MS: u64 = 600_000;

/// What's downloaded: the package, its version, where it is and its checksum.
#[derive(Debug)]
pub struct Found {
    pub name: String,
    pub version: String,
    pub url: String,
    pub sum: Sum,
}
#[derive(Debug, PartialEq)]
pub enum Sum {
    Sha512(Vec<u8>),
    Sha256(Vec<u8>),
}

/// The newest version of a kit for this system, as the registry (`npm` or `pypi`, their addresses) has it.
pub async fn find(k: &Kit, npm: &str, pypi: &str) -> Res<Found> {
    match &k.get {
        Get::Npm { latest, of } => {
            let v = client::get_json(&format!("{npm}/{latest}/latest"), ASK_MS).await?;
            let Some(version) = v.get("version").and_then(Value::as_str) else {
                bail!("The registry gave no version.")
            };
            let name = of();
            let m = client::get_json(&format!("{npm}/{name}/{version}"), ASK_MS).await?;
            let fits = |key: &str, ours: &str| {
                m.get(key).and_then(Value::as_array).is_none_or(|l| l.iter().any(|x| x.as_str() == Some(ours)))
            };
            if !fits("os", platform()) || !fits("cpu", arch()) {
                bail!("The package the registry gave is for another system.");
            }
            let dist = m.get("dist").cloned().unwrap_or_default();
            let sum = dist.get("integrity").and_then(Value::as_str).and_then(|s| s.strip_prefix("sha512-"));
            let sum = sum.and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok());
            let (Some(url), Some(sum)) = (dist.get("tarball").and_then(Value::as_str), sum) else {
                bail!("The registry gave no package with a checksum for {name}.")
            };
            Ok(Found { name, version: version.into(), url: url.into(), sum: Sum::Sha512(sum) })
        }
        Get::PyPi { name } => {
            let v = client::get_json(&format!("{pypi}/pypi/{name}/json"), ASK_MS).await?;
            let version = v.pointer("/info/version").and_then(Value::as_str).unwrap_or_default().to_string();
            let urls = v.get("urls").and_then(Value::as_array).cloned().unwrap_or_default();
            let wheel = urls.iter().find(|u| u.get("filename").and_then(Value::as_str).is_some_and(wheel_fits));
            let Some(w) = wheel else { bail!("There's no {name} for this system ({}, {}).", platform(), arch()) };
            let sum = w.pointer("/digests/sha256").and_then(Value::as_str).and_then(|s| hex::decode(s).ok());
            let (Some(url), Some(sum)) = (w.get("url").and_then(Value::as_str), sum) else {
                bail!("The registry gave no package with a checksum for {name}.")
            };
            Ok(Found { name: (*name).into(), version, url: url.into(), sum: Sum::Sha256(sum) })
        }
    }
}
/// A wheel for this system, by its name's platform tag.
pub fn wheel_fits(file: &str) -> bool {
    let Some(f) = file.strip_suffix(".whl") else { return false };
    let tag = f.rsplit('-').next().unwrap_or_default();
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => tag == "win_amd64",
        ("windows", "aarch64") => tag == "win_arm64",
        ("macos", "x86_64") => tag.starts_with("macosx") && tag.ends_with("_x86_64"),
        ("macos", "aarch64") => tag.starts_with("macosx") && tag.ends_with("_arm64"),
        ("linux", a) => {
            let libc = if musl().is_empty() { "manylinux" } else { "musllinux" };
            let cpu = if a == "aarch64" { "_aarch64" } else { "_x86_64" };
            tag.split('.').any(|t| t.starts_with(libc) && t.ends_with(cpu))
        }
        _ => false,
    }
}

/// Downloads it into `file`, checking its checksum on the way. A cut connection, a wrong checksum or an answer that
/// isn't a 2xx is an error, and the file is gone.
pub async fn download(f: &Found, file: &Path) -> Res {
    let got = tokio::time::timeout(Duration::from_millis(LOAD_MS), load(f, file)).await;
    let r = got.map_err(|_| fail!("The download took too long.")).and_then(|r| r);
    if r.is_err() {
        let _ = std::fs::remove_file(file);
    }
    r
}
async fn load(f: &Found, file: &Path) -> Res {
    let res = client::http().get(&f.url).send().await?;
    if !res.status().is_success() {
        bail!("The download answered {}.", res.status().as_u16());
    }
    let mut out = tokio::fs::File::create(file).await?;
    let (mut a, mut b) = (Sha512::new(), Sha256::new());
    let mut body = res.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk.map_err(|e| fail!("The download was cut off: {e}"))?;
        match f.sum {
            Sum::Sha512(_) => a.update(&chunk),
            Sum::Sha256(_) => b.update(&chunk),
        }
        out.write_all(&chunk).await?;
    }
    out.flush().await?;
    let good = match &f.sum {
        Sum::Sha512(want) => a.finalize().as_slice() == want.as_slice(),
        Sum::Sha256(want) => b.finalize().as_slice() == want.as_slice(),
    };
    if !good {
        bail!("The download isn't what the registry says it is (its checksum differs).");
    }
    Ok(())
}
