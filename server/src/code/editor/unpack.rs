// Unpacking a downloaded kit: from npm's .tgz or PyPI's wheel (a zip), only the entries the kit keeps, each where it
// says, into a folder of its own.
use super::servers::{Get, Kit};
use crate::base::*;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

/// Where an entry goes, when the kit keeps it and its path stays inside the folder.
fn dest(k: &Kit, into: &Path, name: &str) -> Option<PathBuf> {
    let rel = (k.keep)(&name.replace('\\', "/"))?;
    let safe = rel.split('/').all(|p| !p.is_empty() && p != "." && p != ".." && !p.contains(':'));
    safe.then(|| into.join(rel))
}
fn write(to: &Path, from: &mut impl Read, exec: bool) -> Res {
    if let Some(up) = to.parent() {
        std::fs::create_dir_all(up)?;
    }
    let mut out = File::create(to)?;
    std::io::copy(from, &mut out)?;
    out.flush()?;
    #[cfg(unix)]
    if exec {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(to, std::fs::Permissions::from_mode(0o755))?;
    }
    let _ = exec;
    Ok(())
}
/// Unpacks `file` into `into` (a new folder); how many entries it kept. Slow: run it in `heavy`.
pub fn unpack(k: &Kit, file: &Path, into: &Path) -> Res<usize> {
    std::fs::create_dir_all(into)?;
    let mut n = 0;
    match k.get {
        Get::Npm { .. } => {
            let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(File::open(file)?));
            for entry in tar.entries()? {
                let mut e = entry?;
                if !e.header().entry_type().is_file() {
                    continue;
                }
                let name = files::text(e.path()?);
                let Some(to) = dest(k, into, &name) else { continue };
                let exec = e.header().mode().is_ok_and(|m| m & 0o111 != 0);
                write(&to, &mut e, exec)?;
                n += 1;
            }
        }
        Get::PyPi { .. } => {
            let mut zip = zip::ZipArchive::new(File::open(file)?)?;
            for i in 0..zip.len() {
                let mut e = zip.by_index(i)?;
                if !e.is_file() {
                    continue;
                }
                let name = e.name()?.into_owned();
                let Some(to) = dest(k, into, &name) else { continue };
                write(&to, &mut e, true)?;
                n += 1;
            }
        }
    }
    if n == 0 {
        bail!("The package had nothing in it to keep.");
    }
    Ok(n)
}
