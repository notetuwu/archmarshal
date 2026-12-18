// Where new projects would naturally go, for projects_list: the folders the existing ones sit in, then the folder
// picker's places.
use crate::own::paths::{dirname, resolve};
use crate::own::wheres::{Known, fold, same};

/// Where new projects would naturally go: the folders the existing ones sit in (the most used first: "my code folder"
/// is that on most computers), then the folder picker's places (path, name, kind).
pub fn natural_places(projects: &[Known], picker: &[(String, String, String)]) -> Vec<(String, String)> {
    let mut count: Vec<(String, String, usize)> = vec![];
    for p in projects {
        let own = resolve(&p.folder);
        let up = dirname(&own);
        if up == own {
            continue;
        }
        let k = fold(&up);
        match count.iter_mut().find(|c| c.0 == k) {
            Some(c) => c.2 += 1,
            None => count.push((k, up, 1)),
        }
    }
    count.sort_by(|a, b| b.2.cmp(&a.2));
    let mut out: Vec<(String, String)> = count
        .into_iter()
        .map(|(_, path, n)| (path, format!("{n} project{} there", if n == 1 { "" } else { "s" })))
        .collect();
    for (path, name, kind) in picker {
        if kind != "drive" && !out.iter().any(|o| same(&o.0, path)) {
            out.push((path.clone(), format!("the folder picker's {name}")));
        }
    }
    out
}
