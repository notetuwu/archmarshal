// Source control, changing (each asked first): making and switching a branch.
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::tools::*;
use crate::refuse;

struct Branch {
    name: String,
    remote: bool,
    current: bool,
}
async fn branches(root: &str) -> Res<Vec<Branch>> {
    let b = g(G::branches(&root_of(root)?).await)?;
    let list = b.get("branches").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(list
        .iter()
        .map(|x| Branch {
            name: x.get("name").and_then(Value::as_str).unwrap_or("").into(),
            remote: x.get("remote").is_some_and(js::truthy),
            current: x.get("current").is_some_and(js::truthy),
        })
        .collect())
}
fn coming(s: &GitStatus) -> String {
    let changed = s.staged.len() + s.changes.len();
    if changed > 0 {
        format!(" The {} not committed yet come along.", plural(changed, "change", None))
    } else {
        String::new()
    }
}

pub fn make() -> OwnTool {
    OwnTool {
        name: "git_branch_make",
        label: ["Make a branch", "Making a branch", "Made a branch"],
        about: Some(|a| text(a.get("name"), 200)),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Makes a new branch in a project, from where it is now, and switches to it (changes not committed yet come along). The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": project_param(), "folder": folder_param(), "name": str("The new branch's name (no spaces).") },
            "required": ["name"],
        }),
        run: run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let name = text(a.get("name"), 200);
            if name.is_empty() {
                refuse!("Say the new branch's name (name).");
            }
            if branches(&root).await?.iter().any(|x| !x.remote && x.name == name) {
                refuse!("There is a branch {name} already: git_switch switches to it.");
            }
            let from = [&s.branch, &s.head].into_iter().find(|x| !x.is_empty()).map_or("here", |x| x.as_str());
            let ask = format!("Make the branch {name} in {} from {from}, and switch to it?{}", where_of(&p, &root), coming(&s));
            Ok(Proposal::new(ask, async move {
                let r = g(G::act(&root, "branch", &json!({ "name": name })).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| format!("Made {name} and switched to it."))))
            })
            .into())
        }),
    }
}

pub fn switch() -> OwnTool {
    OwnTool {
        name: "git_switch",
        label: ["Switch branches", "Switching branches", "Switched branches"],
        about: Some(|a| text(a.get("branch"), 200)),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Switches a project to another branch that exists: a local one, or a remote one (origin/x: its local branch, made to follow it when there's none). Changes not committed yet come along; git refuses when they'd be overwritten. The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "project": project_param(),
                "folder": folder_param(),
                "branch": str("The branch's name (main, or origin/main for a remote one)."),
            },
            "required": ["branch"],
        }),
        run: run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let name = text(a.get("branch"), 200);
            if name.is_empty() {
                refuse!("Say which branch (branch).");
            }
            let all = branches(&root).await?;
            let br = all
                .iter()
                .find(|x| !x.remote && x.name == name)
                .or_else(|| all.iter().find(|x| x.remote && x.name == name));
            let Some(br) = br else {
                let names: Vec<&str> = all.iter().take(30).map(|x| x.name.as_str()).collect();
                refuse!(
                    "There's no branch {name}. These are: {}.",
                    if names.is_empty() { "none".to_string() } else { names.join(", ") }
                );
            };
            if !br.remote && br.current {
                return done(format!("{} is on {name} already.", where_of(&p, &root)));
            }
            let local = if br.remote { name[name.find('/').map_or(0, |i| i + 1)..].to_string() } else { name.clone() };
            let has = br.remote && all.iter().any(|x| !x.remote && x.name == local);
            let from = if s.branch.is_empty() { format!("the commit {}", s.head) } else { s.branch.clone() };
            let to = if !br.remote {
                format!("the branch {name}")
            } else if has {
                format!("its branch {local} (it exists already; {name} isn't merged into it)")
            } else {
                format!("a new branch {local} that follows {name}")
            };
            let ask = format!("Switch {} from {from} to {to}?{}", where_of(&p, &root), coming(&s));
            Ok(Proposal::new(ask, async move {
                let r = g(G::act(&root, "checkout", &json!({ "branch": name })).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| format!("On {local} now."))))
            })
            .into())
        }),
    }
}
