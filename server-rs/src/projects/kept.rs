// What a project is given besides its folder, checked: its other folders and the patterns of what's kept from the
// model.
use super::common::{bad, fold, is_absolute, is_dir, relative, resolve};
use crate::base::{Res, Value, js};
use crate::shared::projects::ProjectFolder;

/// `parent` holds `child`, or is it.
fn inside(parent: &str, child: &str) -> bool {
    let r = relative(parent, child);
    r.is_empty() || (!r.starts_with("..") && !is_absolute(&r))
}

/// The project's other folders: each one that exists, once, and none inside another (or the main one inside it).
pub fn folders_of(main: &str, v: &Value) -> Res<Option<Vec<ProjectFolder>>> {
    let list = v.as_array().filter(|l| l.len() <= 8);
    let Some(list) = list else { return Err(bad(400, "A project can have up to 8 more folders.")) };
    let mut all: Vec<ProjectFolder> = Vec::new();
    for f in list {
        let raw = f.as_str().or_else(|| f.get("path").and_then(Value::as_str));
        let raw = raw.filter(|r| !js::trim(r).is_empty() && !r.contains('\0') && is_absolute(r));
        let Some(raw) = raw else { return Err(bad(400, "Say which folder: its full path.")) };
        let full = resolve(raw);
        let name = f
            .get("name")
            .and_then(Value::as_str)
            .map_or(String::new(), |n| js::cut(js::trim(&n.replace(['\\', '/'], " ")), 60).to_string());
        if !is_dir(&full) {
            return Err(bad(400, format!("{full} isn't a folder that exists.")));
        }
        let others: Vec<String> = std::iter::once(main.to_string()).chain(all.iter().map(|x| x.path.clone())).collect();
        for other in others {
            if inside(&fold(&other), &fold(&full)) || inside(&fold(&full), &fold(&other)) {
                return Err(bad(
                    400,
                    if fold(&other) == fold(&full) {
                        format!("{full} is already one of the project's folders.")
                    } else {
                        format!("{full} and {other} lie inside one another: a project's folders are separate ones.")
                    },
                ));
            }
        }
        all.push(ProjectFolder { path: full, name: (!name.is_empty()).then_some(name) });
    }
    Ok((!all.is_empty()).then_some(all))
}

/// What's kept from the model: up to 60 patterns, each once.
pub fn hide_of(v: &Value) -> Res<Vec<String>> {
    let good = |h: &Value| {
        h.as_str().is_some_and(|h| {
            !js::trim(h).is_empty() && js::len(h) <= 200 && !h.contains('\0') && !h.contains(['(', ')'])
        })
    };
    let list = v.as_array().filter(|l| l.len() <= 60 && l.iter().all(good));
    let Some(list) = list else {
        return Err(bad(
            400,
            "What's kept from the model is a list of up to 60 patterns like **/.env or data/backups/** (no brackets).",
        ));
    };
    let mut seen: Vec<String> = Vec::new();
    for h in list.iter().filter_map(Value::as_str) {
        let h = js::trim(h).replace('\\', "/");
        if !seen.contains(&h) {
            seen.push(h);
        }
    }
    Ok(seen)
}
