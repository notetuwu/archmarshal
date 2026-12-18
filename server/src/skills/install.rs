// Putting a skill into data/skills: one from a repository, one the directory lists, and one a chat wrote.
use super::Skill;
use super::github::{get, id_of, offered_at, own, raw, repo_files, skill_dirs};
use super::installed::{installed_skills, set_off, skill_dir};
use super::state::{MAX_BYTES, MAX_FILE, MAX_FILES, dir as skills_dir, parse_source, read_state, write_state};
use crate::base::*;
use futures_util::{StreamExt, stream};
use std::fs;
use std::path::{MAIN_SEPARATOR, Path, PathBuf};

/// Is `full` (resolved) inside the folder `tmp`?
fn inside(tmp: &Path, full: &Path) -> bool {
    files::text(full).starts_with(&format!("{}{MAIN_SEPARATOR}", files::text(tmp)))
}
fn with_suffix(p: &Path, s: &str) -> PathBuf {
    let mut o = p.as_os_str().to_owned();
    o.push(s);
    PathBuf::from(o)
}
fn rm(p: &Path) {
    if fs::symlink_metadata(p).is_ok_and(|m| m.is_dir()) {
        let _ = fs::remove_dir_all(p);
    } else {
        let _ = fs::remove_file(p);
    }
}
/// The skill as the list has it now, switched on.
fn switched_on(id: &str) -> Res<Skill> {
    let mut s = read_state();
    set_off(&mut s, id, false);
    write_state(&s)?;
    installed_skills()
        .into_iter()
        .find(|x| x.id == id)
        .ok_or_else(|| fail!("That skill isn't there any more. Look again."))
}

/// Downloads one skill's folder into data/skills. A file that would land outside it, or a folder past the limits,
/// stops it, and nothing half-written is left.
pub async fn install(source: &str, dir: &str) -> Res<Skill> {
    let Some((owner, repo)) = parse_source(source) else { bail!("No such place.") };
    let t = repo_files(source, false).await?;
    let Some(offered) = offered_at(&t, dir).await else { bail!("That skill isn't there any more. Look again.") };
    let own: Vec<(String, u64)> = own(&t, dir).into_iter().cloned().collect();
    if own.len() > MAX_FILES || own.iter().map(|f| f.1).sum::<u64>() > MAX_BYTES {
        bail!("{} is too large to be a skill ({} files): not installed.", offered.name, own.len());
    }
    let target = files::resolve(skills_dir().join(&offered.id));
    let tmp = with_suffix(&target, ".getting");
    rm(&tmp);
    let work = async {
        let mut gets = stream::iter(own)
            .map(|(path, size)| {
                let (tmp, owner, repo) = (tmp.clone(), owner.clone(), repo.clone());
                let rel = if dir.is_empty() { path.clone() } else { path[dir.len() + 1..].to_string() };
                async move {
                    let full = files::resolve(tmp.join(&rel));
                    if !inside(&tmp, &full) || size > MAX_FILE {
                        return Res::Ok(());
                    }
                    let r = get(&raw(&owner, &repo, "HEAD", &path), 60_000).await?;
                    if !r.status().is_success() {
                        bail!("{rel} couldn't be downloaded (GitHub said {}).", r.status().as_u16());
                    }
                    let bytes = r.bytes().await?;
                    if let Some(d) = full.parent() {
                        fs::create_dir_all(d)?;
                    }
                    fs::write(&full, &bytes)?;
                    Ok(())
                }
            })
            .buffer_unordered(6);
        while let Some(r) = gets.next().await {
            r?;
        }
        drop(gets);
        if !tmp.join("SKILL.md").exists() {
            bail!("The download has no SKILL.md.");
        }
        let at = js::iso(js::now());
        let note = json!({ "source": format!("{owner}/{repo}"), "path": dir, "at": at });
        fs::write(tmp.join(".source.json"), js::json(&note))?;
        rm(&target);
        fs::rename(&tmp, &target)?;
        Res::Ok(())
    };
    if let Err(e) = work.await {
        rm(&tmp);
        return Err(e);
    }
    // (Got again after being switched off: it's on.)
    switched_on(&offered.id)
}

/// Installs a skill the directory lists: its folder is found in its repository (one listing from GitHub), then got.
/// `seen`: the text the person read; when what came is another one by now, it isn't kept.
pub async fn install_listed(source: &str, skill_id: &str, seen: Option<&str>) -> Res<Skill> {
    let r = repo_files(source, false).await?;
    let dirs = skill_dirs(&r);
    let want = skill_id.to_lowercase();
    let dir = dirs
        .iter()
        .find(|d| d.rsplit('/').next().unwrap_or("").to_lowercase() == want)
        .or_else(|| dirs.iter().find(|d| id_of(d, &r.repo) == want));
    let Some(dir) = dir else {
        bail!(
            "{skill_id} wasn't found in {source} (it may have been moved or renamed). Its page in the directory says where it is now."
        )
    };
    let s = install(source, dir).await?;
    if let Some(seen) = seen {
        let folder = skill_dir(&s.id);
        let now = folder.as_ref().and_then(|d| fs::read(d.join("SKILL.md")).ok());
        let now = now.map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        if flat(&now) != flat(seen) {
            if let Some(d) = folder {
                let _ = fs::remove_dir_all(d);
            }
            bail!(
                "The skill's text on GitHub isn't the text the user was shown (it changed meanwhile): it wasn't kept. Ask again."
            );
        }
    }
    Ok(s)
}
/// Text as it's compared: no byte order mark, "\n" line ends, trimmed.
pub fn flat(s: &str) -> String {
    let s = s.strip_prefix('\u{FEFF}').unwrap_or(s);
    js::trim(&re!(r"\r\n?").replace_all(s, "\n")).to_string()
}

/// Keeps a skill a chat wrote (the person said yes to this very text): a new folder, or a skill here changed (its
/// other files stay unless given anew). Nothing half-written is left; it's marked as written by a chat, and on.
pub fn write_chat_skill(id: &str, skill_md: &str, files: &[(String, String)], chat_id: &str) -> Res<Skill> {
    if !re!(r"^[a-z0-9][a-z0-9-]{0,63}$").is_match(id) {
        bail!("No such skill name.");
    }
    let target = files::resolve(skills_dir().join(id));
    let tmp = with_suffix(&target, ".writing");
    rm(&tmp);
    let work = || -> Res {
        if target.exists() {
            copy_dir(&target, &tmp)?;
        } else {
            fs::create_dir_all(&tmp)?;
        }
        fs::write(tmp.join("SKILL.md"), skill_md)?;
        for (path, text) in files {
            let full = files::resolve(tmp.join(path));
            if !inside(&tmp, &full) {
                bail!("{path} would land outside the skill's folder.");
            }
            if let Some(d) = full.parent() {
                fs::create_dir_all(d)?;
            }
            fs::write(&full, text)?;
        }
        let note = json!({ "by": "chat", "chat": chat_id, "at": js::iso(js::now()) });
        fs::write(tmp.join(".source.json"), js::json(&note))?;
        rm(&target);
        fs::rename(&tmp, &target)?;
        Ok(())
    };
    if let Err(e) = work() {
        rm(&tmp);
        return Err(e);
    }
    switched_on(id)
}
/// A folder copied whole (fs.cpSync). Links aren't copied: a skill's folder holds only files.
fn copy_dir(from: &Path, to: &Path) -> Res {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let t = e.file_type()?;
        if t.is_dir() {
            copy_dir(&e.path(), &to.join(e.file_name()))?;
        } else if t.is_file() {
            fs::copy(e.path(), to.join(e.file_name()))?;
        }
    }
    Ok(())
}
