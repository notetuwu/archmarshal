// Staging one change of a file (VS Code's "Stage change" in the editor's gutter).
use super::blame::{BOM, lf};
use super::paths::at;
use super::repo::repo_of;
use super::run::{G, bad, dt, git, rd};
use super::said::why;
use crate::base::*;
use std::path::Path;

/// `text` is the file as the last commit has it (`head`, as the page had it) with that one change made. When nothing
/// of the file is staged yet, that is what's staged; when something is, the change goes in beside it (a three-way
/// merge of the staged version, the last commit, and `text`), and an overlap is refused. The file's line ends and
/// byte-order mark are git's.
pub async fn stage_change(root: &str, b: &Value) -> Res<Value> {
    repo_of(root).await?;
    let (_, rel) = at(root, &b["path"])?;
    let (Value::String(was), Value::String(now)) = (&b["head"], &b["text"]) else {
        return Err(bad(400, "Say which change to stage."));
    };
    let head = git(root, &["show", &format!("HEAD:./{rel}")], rd(10_000)).await;
    if !head.ok {
        return Err(bad(
            400,
            "The last commit doesn't have this file, so there is no change of it to stage on its own. Stage the whole file.",
        ));
    }
    if head.out.contains('\0') || head.out.contains('\u{FFFD}') {
        return Err(bad(
            400,
            "This file isn't plain UTF-8 text, so one change of it can't be staged from here. Stage the whole file.",
        ));
    }
    if lf(&head.out) != lf(was) {
        return Err(bad(409, "The last commit changed meanwhile. Look at the change again, then stage it."));
    }
    let entry = git(root, &["ls-files", "--stage", "--", &rel], rd(5000)).await;
    let entry: Vec<&str> = entry.out.split('\n').filter(|l| !l.is_empty()).collect();
    if entry.len() != 1 || !re!(r"^\d{6} [0-9a-f]+ 0\t").is_match(entry[0]) {
        return Err(bad(
            400,
            if entry.is_empty() {
                "What's staged has this file as deleted. Unstage that first."
            } else {
                "This file is in the middle of a merge. Settle it first."
            },
        ));
    }
    let mode = entry[0][..6].to_string();
    let eol = if head.out.contains("\r\n") { "\r\n" } else { "\n" };
    let bom = if head.out.starts_with(BOM) { BOM } else { "" };
    let mut next = format!("{bom}{}", lf(now).replace('\n', eol));
    let staged = git(root, &["show", &format!(":./{rel}")], rd(10_000)).await;
    if staged.ok && staged.out != head.out {
        let dir = tempfile::Builder::new().prefix("am-stage-").tempdir()?;
        let f = |n: &str, t: &str| -> Res<String> {
            let p = dir.path().join(n);
            std::fs::write(&p, t)?;
            Ok(files_text(&p))
        };
        let (a, h, c) = (f("staged", &staged.out)?, f("head", &head.out)?, f("change", &next)?);
        let r = git(root, &["merge-file", "-p", "--quiet", &a, &h, &c], rd(10_000)).await;
        drop(dir);
        if !r.ok {
            return Err(bad(
                409,
                "Some of this file is staged already, and it overlaps this change, so the change can't be staged on its own. Stage the whole file, or unstage it first.",
            ));
        }
        next = r.out;
    }
    let top = git(root, &["rev-parse", "--show-toplevel"], rd(5000)).await;
    let top = js::trim(&top.out).to_string();
    let prefix = repo_of(root).await?.prefix;
    let h = git(root, &["hash-object", "-w", "--stdin", "--no-filters"], G { input: Some(&next), ..dt(10_000) }).await;
    if !h.ok || top.is_empty() {
        return Err(why(&h, "Staging the change"));
    }
    let info = format!("{mode},{},{prefix}{rel}", js::trim(&h.out));
    let u = git(&top, &["update-index", "--cacheinfo", &info], dt(10_000)).await;
    if !u.ok {
        return Err(why(&u, "Staging the change"));
    }
    let name = Path::new(&rel).file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned());
    Ok(json!({ "ok": true, "said": format!("Staged that change of \"{name}\".") }))
}
fn files_text(p: &Path) -> String {
    crate::base::files::text(p)
}
