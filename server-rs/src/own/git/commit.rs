// Source control, changing (asked first): committing.
use super::common::*;
use super::stage::paths_of;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;

/// What a commit would take now: the staged files, or with none staged every change.
pub fn to_commit(s: &GitStatus) -> Vec<String> {
    paths_of(if s.staged.is_empty() { &s.changes } else { &s.staged })
}

pub fn commit() -> OwnTool {
    OwnTool {
        name: "git_commit",
        label: ["Commit", "Committing", "Committed"],
        about: Some(|a| text(a.get("message"), 60)),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Commits a project's staged files with a message; with nothing staged, every change (as the Source control tab's Commit does). Write a message like the project's recent ones (git_log): a first line that says what changed, at most 72 characters. The user is asked first, seeing the message and the files. It doesn't push.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": project_param(), "folder": folder_param(), "message": str("The commit's message.") },
            "required": ["message"],
        }),
        run: run(commit_run),
    }
}

async fn commit_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let root = folder_for(&p, a.get("folder"), &ctx)?;
    let s = repo_status(&root, &p).await?;
    let message = match a.get("message").and_then(Value::as_str) {
        Some(m) => {
            let m = re!(r"\r\n?").replace_all(m, "\n");
            let m = re!(r"[\x00-\x08\x0b-\x1f]").replace_all(&m, "");
            js::cut(js::trim(&m), 5000).to_string()
        }
        None => String::new(),
    };
    if message.is_empty() {
        refuse!("Write the commit's message (message).");
    }
    if !s.conflicts.is_empty() {
        refuse!(
            "There are conflicts to settle first: {}. The user settles them in the Source control tab.",
            some(&paths_of(&s.conflicts), 12)
        );
    }
    if s.doing == "rebase" {
        refuse!("A rebase is under way in this repository: that's for the user, in a terminal.");
    }
    let files = to_commit(&s);
    if files.is_empty() {
        return done("Nothing changed since the last commit, so there's nothing to commit.");
    }
    let ask = format!(
        "Commit {} in {}{} with this message?\n\n{message}\n\n{}: {}.",
        plural(files.len(), "file", None),
        where_of(&p, &root),
        if s.branch.is_empty() { String::new() } else { format!(" on {}", s.branch) },
        if s.staged.is_empty() { "Every change (nothing is staged)" } else { "The staged files" },
        some(&files, 20)
    );
    Ok(Proposal::new(ask, async move {
        let now = repo_status(&root, &p).await?;
        if to_commit(&now).join("\n") != files.join("\n") {
            refuse!(
                "The changed files aren't the ones the user was asked about any more: nothing was committed. Look again (git_status) and ask again."
            );
        }
        let r = g(G::act(&root, "commit", &json!({ "message": message })).await)?;
        let said = said_of(&r).unwrap_or_else(|| "Committed.".into());
        Ok(OwnResult::text(format!("{said} It isn't pushed: git_push does that, when the user wants it.")))
    })
    .into())
}
