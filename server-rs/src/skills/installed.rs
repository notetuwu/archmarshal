// The skills here: each one's folder, what it says it is, its files, and switching one on or off.
use super::state::{dir as skills_dir, read_state, write_state};
use super::{Skill, SkillText, read_skill_file};
use crate::base::*;
use indexmap::IndexMap;
use std::fs;
use std::path::{MAIN_SEPARATOR, Path, PathBuf};

pub fn is_script(file: &str) -> bool {
    re!(r"(?i)\.(py|sh|js|mjs|ts|rb|ps1|bat)$").is_match(file)
}
/// A skill folder's files (links aren't followed), with their sizes; .source.json is Archmarshal's own.
pub fn walk(dir: &Path, rel: &str) -> Vec<(String, u64)> {
    let mut out = vec![];
    let Ok(list) = fs::read_dir(if rel.is_empty() { dir.to_path_buf() } else { dir.join(rel) }) else {
        return out;
    };
    for e in list.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let at = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        let Ok(t) = e.file_type() else { continue };
        if t.is_dir() {
            out.extend(walk(dir, &at));
        } else if t.is_file() && name != ".source.json" {
            let bytes = fs::metadata(dir.join(&at)).map_or(0, |m| m.len());
            out.push((at, bytes));
        }
    }
    out
}
pub fn installed_skills() -> Vec<Skill> {
    let root = skills_dir();
    let Ok(list) = fs::read_dir(&root) else { return vec![] };
    let off = read_state().off;
    let mut out: Vec<Skill> = vec![];
    for e in list.flatten() {
        if !e.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let id = e.file_name().to_string_lossy().into_owned();
        let dir = root.join(&id);
        let Ok(text) = fs::read(dir.join("SKILL.md")) else { continue };
        let Ok(head) = read_skill_file(&String::from_utf8_lossy(&text)) else { continue };
        let (mut source, mut by_chat) = (String::new(), false);
        if let Some(o) = files::read_json::<Value>(&dir.join(".source.json")) {
            let s = o.get("source").cloned().unwrap_or_default();
            source = if js::truthy(&s) { js::text(&s) } else { String::new() };
            by_chat = o.get("by").and_then(Value::as_str) == Some("chat");
        }
        let files = walk(&dir, "");
        out.push(Skill {
            name: if head.name.is_empty() { id.clone() } else { head.name },
            description: head.description,
            license: head.license,
            enabled: !off.contains(&id),
            source,
            by_chat: by_chat.then_some(true),
            files: files.len(),
            bytes: files.iter().map(|f| f.1).sum(),
            scripts: files.iter().any(|f| is_script(&f.0)),
            id,
        });
    }
    out.sort_by(|a, b| crate::ai::locale_compare(&a.name, &b.name));
    out
}

/// A skill's folder, for one that is here (None otherwise): never a path outside data/skills.
pub fn skill_dir(id: &str) -> Option<PathBuf> {
    if !re!(r"(?i)^[a-z0-9][a-z0-9._-]{0,60}$").is_match(id) {
        return None;
    }
    let dir = skills_dir().join(id);
    dir.join("SKILL.md").exists().then_some(dir)
}
pub fn skill_folder(id: &str) -> Option<String> {
    skill_dir(id).map(files::text)
}
/// What the model reads when it takes a skill up: the instructions, and which other files it could open.
pub fn skill_text(id: &str) -> Option<SkillText> {
    let dir = skill_dir(id)?;
    let text = fs::read(dir.join("SKILL.md")).ok()?;
    Some(SkillText {
        text: read_skill_file(&String::from_utf8_lossy(&text)).ok()?.body,
        files: walk(&dir, "").into_iter().map(|f| f.0).filter(|f| f != "SKILL.md").collect(),
    })
}
/// One of a skill's own files, as text (a file it refers to: a reference, a template, a script to read).
pub fn skill_file(id: &str, file: &str) -> Option<String> {
    let dir = skill_dir(id)?;
    let full = files::resolve(dir.join(file));
    let inside = format!("{}{MAIN_SEPARATOR}", files::text(&dir));
    if !files::text(&full).starts_with(&inside) || !full.is_file() {
        return None;
    }
    let data = fs::read(&full).ok()?;
    // (Something that isn't text: a font, a picture.)
    if data[..data.len().min(4000)].contains(&0) {
        return None;
    }
    Some(String::from_utf8_lossy(&data).into_owned())
}
/// A skill's own files as they are now (SKILL.md and the text ones beside it), to compare with a new version.
pub fn skill_files(id: &str) -> Option<IndexMap<String, String>> {
    let dir = skill_dir(id)?;
    let mut out = IndexMap::new();
    for (f, _) in walk(&dir, "") {
        if let Some(t) = skill_file(id, &f) {
            out.insert(f, t);
        }
    }
    Some(out)
}
pub fn switch_skill(id: &str, on: bool) -> Res {
    let mut s = read_state();
    if skill_dir(id).is_none() {
        bail!("No such skill.");
    }
    set_off(&mut s, id, !on);
    write_state(&s)
}
/// Switched off (or on again): `off` keeps each id once.
pub fn set_off(s: &mut super::state::State, id: &str, off: bool) {
    s.off.retain(|x| x != id || off);
    if off && !s.off.iter().any(|x| x == id) {
        s.off.push(id.to_string());
    }
}
