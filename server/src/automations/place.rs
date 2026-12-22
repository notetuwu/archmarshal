// The steps that work on files: copying and moving into a folder, zipping, deleting. What has the same name where
// something goes is replaced whole, and only once the new one is there: a copy that fails half way leaves the old one.
use super::paths::{Safe, dated, full, sources};
use crate::base::*;
use crate::code::moving::common::{copy_tree, move_to, remove};
use crate::code::workspace::bin::recycle;
use crate::shared::automations::AutomationStep;
use std::fs::File;
use std::path::{Path, PathBuf};

/// Does such a step (None: it isn't one of files), and says what it did.
pub async fn work(step: &AutomationStep, folder: &str) -> Option<Res<String>> {
    let (safe, at, step) = (Safe::new(folder), folder.to_string(), step.clone());
    if let AutomationStep::Delete { path } = &step {
        return Some(delete(path, &at, &safe).await);
    }
    let job = move || match &step {
        AutomationStep::Copy { from, to } => Some(put_all(from, to, &at, &safe, false)),
        AutomationStep::Move { from, to } => Some(put_all(from, to, &at, &safe, true)),
        AutomationStep::Zip { from, to } => Some(zip(from, to, &at, &safe)),
        _ => None,
    };
    heavy(job).await.unwrap_or_else(|e| Some(Err(e)))
}

fn named(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}
/// What went wrong with a file, with which one.
fn wrong(p: &Path) -> impl Fn(std::io::Error) -> Fail {
    let p = files::text(p);
    move |e| match e.kind() {
        std::io::ErrorKind::PermissionDenied => fail!("{p}: no access, or a program is using it."),
        _ => fail!("{p}: {e}"),
    }
}
/// A name beside `p` that nothing has.
fn beside(p: &Path) -> PathBuf {
    p.with_file_name(format!(".{}.{}.tmp", named(p), hex::encode(js::random(4))))
}

fn put_all(from: &str, to: &str, folder: &str, safe: &Safe, moving: bool) -> Res<String> {
    let into = full(folder, &dated(to));
    let all = sources(folder, from)?;
    std::fs::create_dir_all(&into).map_err(wrong(&into))?;
    for one in &all {
        put(one, &into, safe, moving)?;
    }
    let what = if all.len() == 1 { named(&all[0]) } else { format!("{} items", all.len()) };
    Ok(format!("{what} {} {}", if moving { "moved into" } else { "copied into" }, files::text(&into)))
}
fn put(from: &Path, into: &Path, safe: &Safe, moving: bool) -> Res {
    let to = into.join(named(from));
    let real = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    let (a, b) = (real(from), real(into));
    if b.starts_with(&a) {
        bail!("{} can't go into itself.", files::text(from));
    }
    if b.join(named(from)) == a {
        bail!("{} is in that folder already.", files::text(from));
    }
    if moving {
        safe.may_go(from)?;
    }
    let there = std::fs::symlink_metadata(&to).is_ok();
    if there {
        safe.may_go(&to)?;
    }
    // (Whole beside its place first: only then does the old one go.)
    let new = beside(&to);
    let brought = if moving {
        move_to(from, &new).map_err(|e| fail!("{}: {}", files::text(from), e.message))
    } else {
        copy_tree(from, &new).map_err(wrong(from))
    };
    if let Err(e) = brought {
        // (A move that failed left what it moves where it was.)
        if !moving || std::fs::symlink_metadata(from).is_ok() {
            let _ = remove(&new);
        }
        return Err(e);
    }
    let old = beside(&to);
    let swapped = (|| {
        if there {
            std::fs::rename(&to, &old).map_err(wrong(&to))?;
        }
        std::fs::rename(&new, &to).map_err(wrong(&to)).inspect_err(|_| _ = there.then(|| std::fs::rename(&old, &to)))
    })();
    if let Err(e) = swapped {
        if moving {
            let _ = move_to(&new, from);
        } else {
            let _ = remove(&new);
        }
        return Err(e);
    }
    if there {
        remove(&old).map_err(wrong(&old))?;
    }
    Ok(())
}

fn zip(from: &str, to: &str, folder: &str, safe: &Safe) -> Res<String> {
    let to = full(folder, &dated(to));
    let all = sources(folder, from)?;
    if std::fs::symlink_metadata(&to).is_ok_and(|m| m.is_dir()) {
        bail!("{} is a folder.", files::text(&to));
    }
    safe.may_go(&to)?;
    let up = to.parent().unwrap_or(&to);
    std::fs::create_dir_all(up).map_err(wrong(up))?;
    let new = beside(&to);
    let made = (|| {
        let mut z = ::zip::ZipWriter::new(File::create(&new).map_err(wrong(&new))?);
        let mut n = 0;
        for one in &all {
            add(&mut z, one, &named(one), &[&new, &to], &mut n)?;
        }
        z.finish().map_err(|e| fail!("{e}"))?.sync_all().map_err(wrong(&new))?;
        std::fs::rename(&new, &to).map_err(wrong(&to))?;
        Ok(n)
    })();
    match made {
        Ok(n) => Ok(format!("{n} {} zipped as {}", if n == 1 { "file" } else { "files" }, files::text(&to))),
        Err(e) => {
            let _ = std::fs::remove_file(&new);
            Err(e)
        }
    }
}
/// A file, or a folder with all in it (not the zip itself, nor node_modules, which is only ever downloaded again; links
/// aren't followed).
fn add(z: &mut ::zip::ZipWriter<File>, p: &Path, name: &str, not: &[&Path], n: &mut usize) -> Res {
    let m = std::fs::symlink_metadata(p).map_err(wrong(p))?;
    if m.file_type().is_symlink() || not.contains(&p) || (m.is_dir() && p.ends_with("node_modules")) {
        return Ok(());
    }
    let how = ::zip::write::SimpleFileOptions::default()
        .compression_method(::zip::CompressionMethod::Deflated)
        .large_file(m.len() >= u64::from(u32::MAX));
    let bad = |e: ::zip::result::ZipError| fail!("{}: {e}", files::text(p));
    if !m.is_dir() {
        z.start_file(name, how).map_err(bad)?;
        std::io::copy(&mut File::open(p).map_err(wrong(p))?, z).map_err(wrong(p))?;
        *n += 1;
        return Ok(());
    }
    z.add_directory(name, how).map_err(bad)?;
    for e in std::fs::read_dir(p).map_err(wrong(p))? {
        let e = e.map_err(wrong(p))?;
        add(z, &e.path(), &format!("{name}/{}", e.file_name().to_string_lossy()), not, n)?;
    }
    Ok(())
}

/// To the Recycle Bin on Windows; elsewhere for good. (Nothing there: that's fine, it's gone.)
async fn delete(path: &str, folder: &str, safe: &Safe) -> Res<String> {
    let Ok(all) = sources(folder, path) else { return Ok(format!("{path} isn't there: nothing to delete")) };
    for one in &all {
        safe.may_go(one)?;
    }
    for one in &all {
        if cfg!(windows) {
            if !recycle(&files::text(one)).await {
                bail!("{} couldn't be deleted (a program may be using it).", files::text(one));
            }
        } else {
            let p = one.clone();
            heavy(move || remove(&p)).await?.map_err(wrong(one))?;
        }
    }
    Ok(if all.len() == 1 { format!("{} deleted", named(&all[0])) } else { format!("{} items deleted", all.len()) })
}
