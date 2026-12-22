// Getting an app's zip out of a drive: downloaded with its size and SHA-256 checked as it comes, then unpacked into a
// folder of its own, no entry outside it.
use super::package::{Package, SIZE_MAX, open, under};
use crate::base::*;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tokio::io::AsyncWriteExt;

const FILES_MAX: usize = 100_000;

/// Downloads the zip to `to`; `said` hears how far it is (0 to 100).
pub async fn download(drive: &str, rel: &str, p: &Package, to: &Path, said: impl Fn(u64)) -> Res {
    let mut from = open(drive, &under(rel, &p.file)).await?;
    let mut out = tokio::fs::File::create(to).await?;
    let (mut sum, mut n) = (Sha256::new(), 0u64);
    loop {
        // (A minute without a byte: the other computer is gone.)
        let next = tokio::time::timeout(std::time::Duration::from_secs(60), from.next()).await;
        let Some(b) = next.map_err(|_| fail!("The download stopped half-way. Try again."))? else { break };
        let b = b?;
        n += b.len() as u64;
        if n > p.size {
            break;
        }
        sum.update(&b);
        out.write_all(&b).await?;
        said(n * 100 / p.size);
    }
    out.flush().await?;
    if n != p.size || hex::encode(sum.finalize()) != p.sha256 {
        bail!(
            "The file in the drive isn't the one its description names (still being copied there?). Nothing was installed."
        );
    }
    Ok(())
}

/// An entry's place, when it stays inside the folder.
fn place(into: &Path, name: &str) -> Option<PathBuf> {
    let name = name.replace('\\', "/");
    let parts: Vec<&str> = name.split('/').filter(|p| !p.is_empty()).collect();
    let bad = |p: &str| p == "." || p == ".." || p.contains([':', '\0']);
    (!parts.is_empty() && !name.starts_with('/') && !parts.iter().any(|p| bad(p))).then(|| into.join(parts.join("/")))
}
/// Unpacks `file` into `into`, a new folder. Slow: run it in `heavy`.
pub fn unpack(file: &Path, into: &Path) -> Res {
    std::fs::create_dir_all(into)?;
    let mut zip = zip::ZipArchive::new(std::fs::File::open(file)?)?;
    if zip.len() > FILES_MAX {
        bail!("The app's zip holds too many files.");
    }
    let mut left = 3 * SIZE_MAX;
    for i in 0..zip.len() {
        let mut e = zip.by_index(i)?;
        let name = e.name()?.into_owned();
        let Some(to) = place(into, &name) else { bail!("The app's zip holds a path that leads out of it: {name}") };
        if !e.is_file() {
            // (A link could lead out too: only files and folders are taken.)
            if name.ends_with('/') {
                std::fs::create_dir_all(to)?;
            }
            continue;
        }
        if let Some(up) = to.parent() {
            std::fs::create_dir_all(up)?;
        }
        let mut out = std::fs::File::create(&to)?;
        let n = std::io::copy(&mut (&mut e).take(left + 1), &mut out)?;
        out.flush()?;
        left = left.checked_sub(n).ok_or_else(|| fail!("The app's zip is too large unpacked."))?;
        #[cfg(unix)]
        if e.unix_mode().is_some_and(|m| m & 0o111 != 0) {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o755))?;
        }
    }
    Ok(())
}
