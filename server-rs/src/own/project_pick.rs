// The project tools' shared helpers (projects/): reading what a model said, which project it means, and what's said
// and told when one changed.
use super::OwnContext;
use super::paths::{is_absolute, resolve};
use super::tools::refused;
use super::wheres::Known;
use crate::base::*;
use crate::projects::project_list;
use crate::shared::projects::Project;
use crate::shared::types::Made;

pub use super::tools::str;

/// What a model sent as text: control characters and runs of spaces made one space, trimmed, at most `max` long.
pub fn text(v: Option<&Value>, max: usize) -> String {
    let Some(s) = v.and_then(Value::as_str) else { return String::new() };
    let s = re!(r"[\x00-\x1f]+").replace_all(s, " ");
    js::cut(&js::one_line(&s), max).to_string()
}
/// text() with the usual 200.
pub fn text_of(a: &super::tools::Args, key: &str) -> String {
    text(a.get(key), 200)
}
pub fn made_of(p: &Project) -> Made {
    Made::Project { id: p.id.clone(), name: p.name.clone(), folder: p.folder.clone() }
}
pub fn known() -> Vec<Known> {
    project_list()
        .into_iter()
        .map(|p| Known {
            folders: p.folders.unwrap_or_default().into_iter().map(|f| f.path).collect(),
            id: p.id,
            name: p.name,
            folder: p.folder,
        })
        .collect()
}

/// The project a model means: its id, its name, or its folder.
pub fn pick(said: Option<&Value>) -> Res<Project> {
    let q = text(said, 500);
    let all = project_list();
    if q.is_empty() {
        return Err(refused("Say which project: its name or id (projects_list)."));
    }
    let low = q.to_lowercase();
    let as_path = if is_absolute(&q) { resolve(&q).to_lowercase() } else { String::new() };
    let mut hit = all.iter().find(|p| p.id == q).or_else(|| all.iter().find(|p| p.name.to_lowercase() == low));
    if hit.is_none() && !as_path.is_empty() {
        hit = all.iter().find(|p| p.folder.to_lowercase() == as_path);
    }
    if hit.is_none() {
        let like: Vec<_> = all.iter().filter(|p| p.name.to_lowercase().contains(&low)).collect();
        if like.len() == 1 {
            hit = Some(like[0]);
        }
    }
    match hit {
        Some(p) => Ok(p.clone()),
        None => Err(refused(format!(
            "There is no project \"{}\". projects_list shows the ones there are.",
            js::cut(&q, 80)
        ))),
    }
}

/// What it says when it changed something, and the left bar is told.
pub fn changed(ctx: &OwnContext, doing: &str) {
    crate::runs::projects_changed(&ctx.chat_id, doing);
}
