// Source control, changing (each asked first): staging, unstaging and committing.
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;

/// The files a model names, as status has them among `files`: each one must be there and not kept from it.
pub fn named(root: &str, said: Option<&Value>, files: &[GitFile], what: &str) -> Res<Vec<String>> {
    let list = said.and_then(Value::as_array).filter(|l| !l.is_empty());
    let Some(list) = list else { refuse!("Say which files (paths, as git_status names them), or all true.") };
    let mut out: Vec<String> = vec![];
    for raw in list.iter().take(500) {
        let rel = text(Some(raw), 1000).replace('\\', "/");
        let rel = rel.strip_prefix("./").unwrap_or(&rel).to_string();
        if rel.is_empty() {
            continue;
        }
        if kept_away(root, &rel) {
            refuse!(
                "{rel} is kept from you by the project's settings: you can't {what} it. The user can, in the Source control tab."
            );
        }
        if !files.iter().any(|f| f.path == rel) {
            refuse!("{rel} has nothing to {what} (git_status shows what can be).");
        }
        if !out.contains(&rel) {
            out.push(rel);
        }
    }
    if out.is_empty() {
        refuse!("Say which files.");
    }
    Ok(out)
}
fn stage_params() -> Value {
    json!({
        "type": "object",
        "properties": {
            "project": project_param(),
            "folder": folder_param(),
            "paths": { "type": "array", "items": { "type": "string" }, "description": "The files, as git_status names them." },
            "all": { "type": "boolean", "description": "true: every one." },
        },
    })
}
fn yes(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || v.and_then(Value::as_str) == Some("true")
}
fn about_paths(a: &Args) -> String {
    if matches!(a.get("all"), Some(Value::Bool(true))) {
        return "everything".into();
    }
    match a.get("paths").and_then(Value::as_array) {
        Some(l) => l.iter().map(|x| text(Some(x), 200)).collect::<Vec<_>>().join(", "),
        None => String::new(),
    }
}
pub fn paths_of(files: &[GitFile]) -> Vec<String> {
    files.iter().map(|f| f.path.clone()).collect()
}

fn staging(name: &'static str, label: [&'static str; 3], d: &str, f: Run) -> OwnTool {
    OwnTool {
        name,
        label,
        about: Some(about_paths),
        saying: None,
        description: d.into(),
        parameters: stage_params(),
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        run: f,
    }
}

pub fn stage() -> OwnTool {
    staging(
        "git_stage",
        ["Stage files", "Staging files", "Staged files"],
        "Stages changed files of a project (or all of them), so the next commit takes them. The user is asked first.",
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let all = yes(a.get("all"));
            let pool: Vec<GitFile> = s.changes.iter().chain(&s.conflicts).cloned().collect();
            if all && pool.is_empty() {
                return done("Nothing is left to stage.");
            }
            let paths = if all { vec![] } else { named(&root, a.get("paths"), &pool, "stage")? };
            let ask = if all {
                format!(
                    "Stage every change in {} ({}: {})?",
                    where_of(&p, &root),
                    plural(pool.len(), "file", None),
                    some(&paths_of(&pool), 12)
                )
            } else {
                format!("Stage {} in {}: {}?", plural(paths.len(), "file", None), where_of(&p, &root), some(&paths, 12))
            };
            Ok(Proposal::new(ask, async move {
                let b = if all { json!({ "all": true }) } else { json!({ "paths": paths }) };
                g(G::act(&root, "stage", &b).await)?;
                let what = if all { "every change".to_string() } else { some(&paths, 12) };
                Ok(OwnResult::text(format!("Staged {what}. Nothing is committed yet.")))
            })
            .into())
        }),
    )
}

pub fn unstage() -> OwnTool {
    staging(
        "git_unstage",
        ["Unstage files", "Unstaging files", "Unstaged files"],
        "Unstages staged files of a project (or all of them): their changes stay in the files, only the next commit doesn't take them. The user is asked first.",
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let all = yes(a.get("all"));
            if all && s.staged.is_empty() {
                return done("Nothing is staged.");
            }
            let paths = if all { vec![] } else { named(&root, a.get("paths"), &s.staged, "unstage")? };
            let ask = if all {
                format!(
                    "Unstage everything staged in {} ({}: {})? The changes stay in the files.",
                    where_of(&p, &root),
                    plural(s.staged.len(), "file", None),
                    some(&paths_of(&s.staged), 12)
                )
            } else {
                format!(
                    "Unstage {} in {}: {}? The changes stay in the files.",
                    plural(paths.len(), "file", None),
                    where_of(&p, &root),
                    some(&paths, 12)
                )
            };
            Ok(Proposal::new(ask, async move {
                let b = if all { json!({ "all": true }) } else { json!({ "paths": paths }) };
                g(G::act(&root, "unstage", &b).await)?;
                let what = if all { "everything".to_string() } else { some(&paths, 12) };
                Ok(OwnResult::text(format!("Unstaged {what}; the changes are still in the files.")))
            })
            .into())
        }),
    )
}
