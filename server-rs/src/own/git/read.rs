// Source control, reading: a project's state, a file's diff, the history and a commit.
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use indexmap::IndexMap;

fn tool(
    name: &'static str,
    label: [&'static str; 3],
    about: fn(&Args) -> String,
    d: &str,
    params: Value,
    f: Run,
) -> OwnTool {
    OwnTool {
        name,
        label,
        about: Some(about),
        saying: None,
        description: d.into(),
        parameters: params,
        kinds: NOT_CODE,
        risk: Risk::Reads,
        run: f,
    }
}
fn yes(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || v.and_then(Value::as_str) == Some("true")
}

pub fn status() -> OwnTool {
    tool(
        "git_status",
        ["Look at what changed", "Looking at what changed", "Looked at what changed"],
        |a| text(a.get("project"), 200),
        "A project's source control: its branch, the branch it pulls from and pushes to and how many commits are ahead (to push) or behind (to pull) as last fetched, a merge under way, stashes, and the changed files: staged, not staged and in conflict, each with how it changed and the lines added and removed. Files the project keeps from you are counted, not named.",
        json!({ "type": "object", "properties": { "project": project_param(), "folder": folder_param() } }),
        run(status_run),
    )
}

async fn status_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let root = folder_for(&p, a.get("folder"), &ctx)?;
    let s = repo_status(&root, &p).await?;
    let counts = match root_of(&root) {
        Ok(r) => g(G::line_counts(&r).await).unwrap_or_default(),
        Err(_) => G::LineCounts::default(),
    };
    let mut hidden = 0;
    let mut list = |files: &[GitFile], n: &IndexMap<String, String>| -> Vec<String> {
        files
            .iter()
            .filter(|f| {
                let k = kept(&root, f);
                if k {
                    hidden += 1;
                }
                !k
            })
            .take(120)
            .map(|f| {
                let from =
                    f.from.as_deref().filter(|x| !x.is_empty()).map(|x| format!(" (from {x})")).unwrap_or_default();
                let lines = n.get(&f.path).filter(|x| !x.is_empty()).map(|x| format!(", {x}")).unwrap_or_default();
                format!("- {} {}{from}: {}{lines}", f.x, f.path, mark(&f.x))
            })
            .collect()
    };
    let staged = list(&s.staged, &counts.staged);
    let changes = list(&s.changes, &counts.changes);
    let conflicts = list(&s.conflicts, &IndexMap::new());
    let head = if s.detached {
        format!("HEAD is on no branch (at {})", s.head)
    } else if s.unborn {
        format!("on {}, with no commit yet", s.branch)
    } else {
        format!("on the branch {} (at {})", s.branch, s.head)
    };
    let up = if !s.upstream.is_empty() {
        if s.gone == Some(true) {
            format!("; it followed {}, which isn't on the remote any more", s.upstream)
        } else {
            format!(
                "; it follows {}: {} ahead (to push), {} behind (to pull), as last fetched",
                s.upstream, s.ahead, s.behind
            )
        }
    } else if s.detached || s.unborn {
        String::new()
    } else {
        "; it has no upstream yet (pushing would publish it)".into()
    };
    let doing = if s.doing.is_empty() { String::new() } else { format!(" A {} is under way.", s.doing) };
    let stashes = if s.stashes != 0 {
        format!(" {}.", plural(s.stashes as usize, "stash", Some("stashes")))
    } else {
        String::new()
    };
    let remotes =
        if s.remotes.is_empty() { " No remote.".to_string() } else { format!(" Remotes: {}.", s.remotes.join(", ")) };
    let mut out = vec![format!("{} is {head}{up}.{doing}{stashes}{remotes}", where_of(&p, &root))];
    if !conflicts.is_empty() {
        out.push(format!("In conflict:\n{}", conflicts.join("\n")));
    }
    if !staged.is_empty() {
        out.push(format!("Staged (what a commit takes):\n{}", staged.join("\n")));
    }
    if !changes.is_empty() {
        let note = if staged.is_empty() { " (with nothing staged, a commit takes all of these)" } else { "" };
        out.push(format!("Changed, not staged{note}:\n{}", changes.join("\n")));
    }
    if s.staged.is_empty() && s.changes.is_empty() && s.conflicts.is_empty() {
        out.push("Nothing changed since the last commit.".into());
    }
    if hidden > 0 {
        out.push(format!(
            "({} kept from you by the project's settings: not named here.)",
            plural(hidden, "more changed file is", Some("more changed files are"))
        ));
    }
    done(out.join("\n\n"))
}

pub fn diff() -> OwnTool {
    tool(
        "git_diff",
        ["Look at a change", "Looking at a change", "Looked at a change"],
        |a| text(a.get("path"), 200),
        "The diff of one changed file of a project (as git_status names it): what isn't staged of it, or with staged true what is. A new file not in git yet: its start. Long diffs are cut.",
        json!({
            "type": "object",
            "properties": {
                "project": project_param(),
                "folder": folder_param(),
                "path": str("The file, as git_status names it (relative to the folder)."),
                "staged": { "type": "boolean", "description": "true: what's staged of it. Left out: what isn't." },
            },
            "required": ["path"],
        }),
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let rel = text(a.get("path"), 1000);
            if rel.is_empty() {
                refuse!("Say which file (path), as git_status names it.");
            }
            if kept_away(&root, &rel) {
                refuse!("{rel} is kept from you by the project's settings: nothing of it is shown.");
            }
            repo_status(&root, &p).await?;
            let staged = yes(a.get("staged"));
            let d = g(G::file_diff(&root_of(&root)?, &Value::String(rel.clone()), staged, 12_000).await)?;
            done(if !js::trim(&d).is_empty() {
                format!("{}, {rel}:\n{d}", if staged { "Staged" } else { "Not staged" })
            } else {
                format!("{rel} has no {} change.", if staged { "staged" } else { "unstaged" })
            })
        }),
    )
}
