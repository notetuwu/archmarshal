// The tree and its files: one folder's entries, a file's text, and saving it.
use super::common::*;
use super::git::{git, git_snap, ignored_of};
use super::inside::{at_file, at_top};
use super::watch::know_all;
use crate::base::*;
use crate::shared::code::{FileText, GitMark, TreeEntry};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
pub struct TreeOut {
    dir: String,
    entries: Vec<TreeEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    more: Option<bool>,
}

/// One folder's entries: folders first, by name; with what's left out of the project and what git says.
pub async fn tree(root: &str, dir_raw: &str) -> Res<TreeOut> {
    let dir = at_top(root, Some(dir_raw))?;
    let full = dir.full.clone();
    let listed = heavy(move || -> Res<Vec<(String, bool, Option<i64>, bool)>> {
        let mut out = vec![];
        for d in std::fs::read_dir(&full)? {
            let d = d?;
            let name = d.file_name().to_string_lossy().into_owned();
            if temp(&name) {
                continue;
            }
            let t = d.file_type().ok();
            let dir = t.is_some_and(|t| t.is_dir()) || (t.is_some_and(|t| t.is_symlink()) && is_dir(d.path()));
            out.push((name, dir, None, false));
        }
        out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| natural::compare(&a.0, &b.0)));
        out.truncate(MAX_ENTRIES + 1);
        // (The files' sizes, and whether the folders hold anything, for those that are listed.)
        for e in out.iter_mut().take(MAX_ENTRIES) {
            let at = Path::new(&full).join(&e.0);
            if e.1 {
                e.3 = std::fs::read_dir(&at)
                    .is_ok_and(|mut r| r.any(|k| k.is_ok_and(|k| !temp(&k.file_name().to_string_lossy()))));
            } else {
                e.2 = std::fs::metadata(&at).ok().map(|m| m.len() as i64); // (None: a broken link)
            }
        }
        Ok(out)
    })
    .await?
    .map_err(|e| {
        let (status, words) = plain(&e);
        let words = if e.is("ENOTDIR") { "That's a file, not a folder.".to_string() } else { words };
        bad(if status == 500 { 400 } else { status }, &words)
    })?;
    let more = listed.len() > MAX_ENTRIES;
    let mut entries: Vec<TreeEntry> = listed
        .into_iter()
        .take(MAX_ENTRIES)
        .map(|(name, d, size, kids)| TreeEntry {
            path: if dir.rel.is_empty() { name.clone() } else { format!("{}/{name}", dir.rel) },
            name,
            dir: d,
            size,
            has_kids: d.then_some(kids),
            ..TreeEntry::default()
        })
        .collect();

    if dir.rel.split('/').any(heavy_name) {
        entries.iter_mut().for_each(|e| e.ignored = Some(true));
    } else {
        for e in entries.iter_mut().filter(|e| e.dir && heavy_name(&e.name)) {
            e.ignored = Some(true);
        }
        let snap = git_snap(root).await;
        if snap.state.repo {
            let asked: Vec<String> = entries.iter().filter(|e| e.ignored.is_none()).map(|e| e.path.clone()).collect();
            let out = ignored_of(root, &dir.rel, &asked).await;
            for e in entries.iter_mut().filter(|e| e.ignored.is_none()) {
                if out.contains(&e.path) {
                    e.ignored = Some(true);
                    continue;
                }
                e.git = if e.dir {
                    snap.dirs.contains(&e.path).then_some(GitMark::M)
                } else {
                    snap.marks.get(&e.path).copied()
                };
            }
        }
    }
    know_all(root, entries.iter().map(|e| (e.path.as_str(), e.dir)));
    Ok(TreeOut { dir: dir.rel, entries, more: more.then_some(true) })
}

/// A file's text, as it is (line endings and a byte-order mark kept), and as git last committed it when that differs.
pub async fn read_file(root: &str, raw: &str) -> Res<FileText> {
    let f = at_file(root, Some(raw))?;
    let st = std::fs::metadata(&f.full)?;
    if st.is_dir() {
        return Err(bad(400, "That's a folder, not a file."));
    }
    let mut out = FileText { path: f.rel.clone(), size: st.len() as i64, mtime: mtime(&st), ..FileText::default() };
    if st.len() > MAX_TEXT {
        out.too_big = Some(true);
        return Ok(out);
    }
    let full = f.full.clone();
    let buf = heavy(move || std::fs::read(full)).await??;
    if buf[..buf.len().min(8192)].contains(&0) {
        out.binary = Some(true);
        return Ok(out);
    }
    // (Not UTF-8, like an old Windows-1252 file: saving it from here would spoil it, so it counts as not text.)
    let Ok(text) = String::from_utf8(buf) else {
        out.binary = Some(true);
        return Ok(out);
    };
    let snap = git_snap(root).await;
    if snap.state.repo && snap.marks.get(&f.rel) == Some(&GitMark::M) {
        let r = git(root, &["show", &format!("HEAD:{}{}", snap.prefix, f.rel)], "", 8000).await;
        if r.ok && js::len(&r.out) as u64 <= MAX_TEXT * 2 && !r.out.contains('\0') {
            // (Git keeps "\n" where the file here has "\r\n", on Windows: the same line endings, so only real changes differ.)
            let head =
                if text.contains("\r\n") && !r.out.contains("\r\n") { r.out.replace('\n', "\r\n") } else { r.out };
            if head != text {
                out.head = Some(head);
            }
        }
    }
    out.text = Some(text);
    Ok(out)
}

/// Saves a file: written beside it first, then put in its place, so nothing ever reads half of it.
pub fn save(root: &str, b: &Value) -> Res<Value> {
    let f = at_file(root, b.get("path").and_then(Value::as_str))?;
    let Some(text) = b.get("text").and_then(Value::as_str) else { return Err(bad(400, "Nothing to save.")) };
    let st = std::fs::metadata(&f.full).ok();
    if st.as_ref().is_some_and(|s| s.is_dir()) {
        return Err(bad(400, "That's a folder, not a file."));
    }
    if let (Some(st), Some(m)) = (&st, b.get("mtime").and_then(Value::as_f64)) {
        if (mtime(st) - m).abs() > 1.0 {
            return Err(
                bad(409, "The file changed on disk since it was opened.").with(json!({ "mtime": number(mtime(st)) }))
            );
        }
    }
    // (A link in the folder to a file in it: the file is saved, the link stays.)
    let target = if st.is_some() { realpath(&f.full)? } else { f.full.clone() };
    let up = dirname(&target);
    std::fs::create_dir_all(&up)?;
    let name = Path::new(&target).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = Path::new(&up).join(format!(".{name}.am-{}.tmp", hex::encode(js::random(4))));
    let put = || -> Res {
        std::fs::write(&tmp, text)?;
        #[cfg(unix)]
        if let Some(st) = &st {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(st.permissions().mode()))?;
        }
        let mut tries = 0;
        loop {
            match std::fs::rename(&tmp, &target) {
                Ok(()) => return Ok(()),
                Err(e) if matches!(err::code(&e), "EPERM" | "EACCES" | "EBUSY") => {
                    // (Another program has it open, which stops the swap on Windows but not always writing into it.)
                    if tries >= 3 {
                        std::fs::write(&target, text)?;
                        return Ok(());
                    }
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(25));
                }
                Err(e) => return Err(e.into()),
            }
        }
    };
    let done = put();
    let _ = std::fs::remove_file(&tmp); // (renamed away)
    done?;
    Ok(json!({ "mtime": number(mtime(&std::fs::metadata(&target)?)) }))
}
