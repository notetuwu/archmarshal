// Source control, changing (each asked first): stashing and popping.
use super::common::*;
use super::remote::{about, params, plain};
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::tools::*;
use std::collections::HashSet;

pub fn stash() -> OwnTool {
    plain(
        "git_stash",
        ["Stash the changes", "Stashing the changes", "Stashed the changes"],
        |a| {
            let m = text(a.get("message"), 200);
            if m.is_empty() { text(a.get("project"), 200) } else { m }
        },
        "Puts every change of a project aside (new files too), so its folder is as the last commit has it; git_stash_pop brings them back. The user is asked first.",
        json!({
            "type": "object",
            "properties": { "project": project_param(), "folder": folder_param(), "message": str("A few words to know the stash by (optional).") },
        }),
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let message = text(a.get("message"), 200);
            let n = s.staged.iter().chain(&s.changes).map(|f| f.path.as_str()).collect::<HashSet<_>>().len();
            if n == 0 {
                return done("Nothing changed, so there's nothing to stash.");
            }
            let ask = format!(
                "Put the {} of {} aside in a stash{}, new ones too, so its folder is as the last commit has it? Popping the stash brings them back.",
                plural(n, "changed file", None),
                where_of(&p, &root),
                if message.is_empty() { String::new() } else { format!(" (\"{message}\")") }
            );
            Ok(Proposal::new(ask, async move {
                let r = g(G::act(&root, "stash", &json!({ "message": message })).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| "Stashed.".into())))
            })
            .into())
        }),
    )
}

pub fn pop() -> OwnTool {
    plain(
        "git_stash_pop",
        ["Bring back the stash", "Bringing back the stash", "Brought back the stash"],
        about,
        "Brings back a project's latest stash (its changes go back into the files, and the stash is dropped once they're back). The user is asked first.",
        params(),
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            if s.stashes == 0 {
                return done(format!("{} has no stash to bring back.", where_of(&p, &root)));
            }
            let ask = format!(
                "Bring back the latest stash of {}{}, putting its changes back into the files?",
                where_of(&p, &root),
                if s.stashes > 1 { format!(" (of {})", s.stashes) } else { String::new() }
            );
            Ok(Proposal::new(ask, async move {
                let r = g(G::act(&root, "pop", &json!({})).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| "Brought back the stash.".into())))
            })
            .into())
        }),
    )
}
