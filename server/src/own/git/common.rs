// The git tools' shared helpers: reading what a model said, finding the project and folder it means, running the
// Source control tab's functions (code::gitdo::own) with git's refusals in plain words.
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::Kind;
use crate::own::OwnContext;
use crate::own::paths::{WIN, basename, is_absolute, resolve};
use crate::own::tools::refused;
use crate::projects::{project_list, read_project};
use crate::refuse;
use crate::shared::projects::Project;
use crate::store::{chat_info, read_chat};
use serde::Deserialize;

pub use crate::own::project_pick::{str, text};

fn fold(p: &str) -> String {
    if WIN { p.to_lowercase() } else { p.to_string() }
}
fn same(a: &str, b: &str) -> bool {
    fold(&resolve(a)) == fold(&resolve(b))
}
pub fn plural(n: usize, one: &str, many: Option<&str>) -> String {
    if n == 1 { format!("{n} {one}") } else { format!("{n} {}", many.map_or_else(|| format!("{one}s"), String::from)) }
}
pub fn when(at: i64) -> String {
    js::cut(&js::iso(at), 16).replace('T', " ")
}
pub fn ago(at: i64) -> String {
    let s = ((js::now() - at) as f64 / 1000.0).round().max(0.0);
    if s < 90.0 {
        format!("{} seconds ago", js::num(s))
    } else if s < 5400.0 {
        format!("{} minutes ago", js::num((s / 60.0).round()))
    } else {
        format!("{} hours ago", js::num((s / 3600.0).round()))
    }
}
/// The names of some files, for a question ("a.ts, b.ts and 3 more").
pub fn some(list: &[String], most: usize) -> String {
    if list.len() > most {
        format!("{} and {} more", list[..most].join(", "), list.len() - most)
    } else {
        list.join(", ")
    }
}

pub fn project_param() -> Value {
    str("The project's name, id or folder. Left out: the project this chat belongs to.")
}
pub fn folder_param() -> Value {
    str("Only for a project with more than one folder: which (its path or name). Left out: its main folder.")
}

/// The project a model means (its id, name or folder), or the chat's own when it names none.
pub fn project_for(said: Option<&Value>, ctx: &OwnContext) -> Res<Project> {
    let q = text(said, 500);
    if q.is_empty() {
        let mine = chat_info(&ctx.chat_id).and_then(|c| c.project.clone()).filter(|p| !p.is_empty());
        if let Some(p) = mine.and_then(|m| read_project(&m)) {
            return Ok(p);
        }
        refuse!("Say which project: its name or id (projects_list lists them).");
    }
    let all = project_list();
    let low = q.to_lowercase();
    let mut hit = all.iter().find(|p| p.id == q).or_else(|| all.iter().find(|p| p.name.to_lowercase() == low));
    if hit.is_none() && is_absolute(&q) {
        hit = all.iter().find(|p| same(&p.folder, &q));
    }
    if hit.is_none() {
        let like: Vec<_> = all.iter().filter(|p| p.name.to_lowercase().contains(&low)).collect();
        if like.len() == 1 {
            hit = Some(like[0]);
        }
    }
    match hit {
        Some(p) => Ok(p.clone()),
        None => refuse!("There is no project \"{}\". projects_list shows the ones there are.", js::cut(&q, 80)),
    }
}

/// The folder of the project to work in: its main one, one of its others, or (a chat of the project in code mode) the
/// folder that chat works in, which may be a copy of its own.
pub fn folder_for(p: &Project, said: Option<&Value>, ctx: &OwnContext) -> Res<String> {
    let chat = read_chat(&ctx.chat_id).filter(|c| c.project.as_deref() == Some(p.id.as_str()));
    let own = chat.and_then(|c| match c.place {
        Some(pl) if pl.ended.is_none() => Some(pl.path),
        _ => c.code.map(|x| x.folder),
    });
    let q = text(said, 500);
    if q.is_empty() {
        return Ok(match own {
            Some(o) if ctx.kind == Kind::Code && !o.is_empty() => o,
            _ => p.folder.clone(),
        });
    }
    let others = p.folders.clone().unwrap_or_default();
    let mut all = vec![p.folder.clone()];
    all.extend(others.iter().map(|f| f.path.clone()));
    let listed = all.join(", ");
    all.extend(own.filter(|o| !o.is_empty()));
    let hit = all.into_iter().find(|f| is_absolute(&q) && same(f, &q)).or_else(|| {
        others
            .iter()
            .find(|f| {
                f.name.clone().filter(|n| !n.is_empty()).unwrap_or_else(|| basename(&f.path)).to_lowercase()
                    == q.to_lowercase()
            })
            .map(|f| f.path.clone())
    });
    match hit {
        Some(h) => Ok(h),
        None => refuse!("{} isn't one of the folders of \"{}\": {listed}.", js::cut(&q, 200), p.name),
    }
}

/// What one of the Source control tab's functions answered: a refusal of git's comes back in its plain words.
pub fn g<T>(r: Res<T>) -> Res<T> {
    r.map_err(|e| if e.is("GitRefused") { refused(e.message) } else { e })
}
pub fn root_of(root: &str) -> Res<String> {
    g(G::root(&Value::String(root.to_string())))
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct GitFile {
    pub path: String,
    pub x: String,
    pub from: Option<String>,
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct GitStatus {
    pub repo: bool,
    pub branch: String,
    pub head: String,
    pub detached: bool,
    pub unborn: bool,
    pub upstream: String,
    pub ahead: i64,
    pub behind: i64,
    pub gone: Option<bool>,
    pub remotes: Vec<String>,
    pub staged: Vec<GitFile>,
    pub changes: Vec<GitFile>,
    pub conflicts: Vec<GitFile>,
    pub doing: String,
    pub stashes: i64,
    /// As it came, for what's handed back (push_plan).
    #[serde(skip)]
    pub raw: Value,
}
pub async fn repo_status(root: &str, p: &Project) -> Res<GitStatus> {
    let raw = g(G::status(&root_of(root)?).await)?;
    let mut s: GitStatus = serde_json::from_value(raw.clone()).map_err(|e| fail!("{e}"))?;
    s.raw = raw;
    if !s.repo {
        refuse!("The folder of \"{}\" ({root}) isn't a git repository.", p.name);
    }
    Ok(s)
}
pub fn kept_away(root: &str, rel: &str) -> bool {
    crate::code::kept_away(&Value::String(root.into()), &Value::String(rel.into()))
}
pub fn kept(root: &str, f: &GitFile) -> bool {
    kept_away(root, &f.path) || f.from.as_deref().is_some_and(|x| !x.is_empty() && kept_away(root, x))
}
pub fn mark(x: &str) -> &'static str {
    match x {
        "M" => "changed",
        "A" => "added",
        "D" => "deleted",
        "R" => "moved",
        "U" => "new, not in git yet",
        "!" => "in conflict",
        _ => "",
    }
}
pub fn where_of(p: &Project, root: &str) -> String {
    if same(root, &p.folder) { format!("\"{}\"", p.name) } else { format!("\"{}\" ({root})", p.name) }
}
/// What a doing of git's said, when it worked.
pub fn said_of(v: &Value) -> Option<String> {
    v.get("said").and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from)
}
