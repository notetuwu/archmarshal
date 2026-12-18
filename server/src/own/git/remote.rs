// Source control, changing (each asked first): pulling, pushing, stashing and popping.
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::tools::*;
use crate::refuse;

pub fn plain(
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
        risk: Risk::ChangesTheComputer,
        run: f,
    }
}
pub fn params() -> Value {
    json!({ "type": "object", "properties": { "project": project_param(), "folder": folder_param() } })
}
pub fn about(a: &Args) -> String {
    text(a.get("project"), 200)
}

pub fn pull() -> OwnTool {
    plain(
        "git_pull",
        ["Pull", "Pulling", "Pulled"],
        about,
        "Pulls a project's branch from its upstream (merging, or rebasing when git is set so here), with the user's own credentials. The user is asked first. It may stop at conflicts, which the user settles in the Source control tab.",
        params(),
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            if s.detached {
                refuse!("HEAD is on no branch, so there's nothing to pull into.");
            }
            if s.unborn {
                refuse!("There's no commit yet, so there's nothing to pull into.");
            }
            let gone = s.gone == Some(true);
            if s.upstream.is_empty() || gone {
                refuse!(
                    "{} has no upstream branch to pull from{}.",
                    s.branch,
                    if gone { format!(" ({} isn't on the remote any more)", s.upstream) } else { String::new() }
                );
            }
            let ask = format!(
                "Pull {} into {} in {}?{}{}",
                s.upstream,
                s.branch,
                where_of(&p, &root),
                if s.behind > 0 {
                    format!(" As last fetched it has {}.", plural(s.behind as usize, "new commit", None))
                } else {
                    String::new()
                },
                if s.staged.len() + s.changes.len() > 0 {
                    " Changes not committed yet stay; git refuses when they'd be overwritten."
                } else {
                    ""
                }
            );
            Ok(Proposal::new(ask, async move {
                let now = repo_status(&root, &p).await?;
                if now.branch != s.branch || now.upstream != s.upstream {
                    refuse!("The branch changed since the user was asked: nothing was pulled. Ask again.");
                }
                let r = g(G::act(&root, "pull", &json!({})).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| "Pulled.".into())))
            })
            .into())
        }),
    )
}

pub fn push() -> OwnTool {
    plain(
        "git_push",
        ["Push", "Pushing", "Pushed"],
        about,
        "Pushes a project's branch to its upstream (the branch it follows on the remote), with the user's own credentials; a branch with no upstream yet is published as the branch of the same name on the remote. Never forced, never to another branch. The user is asked first, with the remote and the branch. When the remote has commits this branch hasn't, it's refused: pull first.",
        params(),
        run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let root = folder_for(&p, a.get("folder"), &ctx)?;
            let s = repo_status(&root, &p).await?;
            let plan = g(G::push_plan(&root_of(&root)?, &s.raw).await)?;
            let f = |k: &str| js::text(plan.get(k).unwrap_or(&Value::Null));
            let publish = plan.get("publish").is_some_and(js::truthy);
            let ahead = plan.get("ahead").map_or(0.0, js::number) as usize;
            if !publish && ahead == 0 {
                return done(format!("Nothing to push: {} already has every commit of {}.", f("target"), f("branch")));
            }
            let ask = if publish {
                format!(
                    "Publish the branch {} of {} to the remote {}, as {}? It then follows it.",
                    f("branch"),
                    where_of(&p, &root),
                    f("remote"),
                    f("target")
                )
            } else {
                format!(
                    "Push {} of {} in {} to {} (the remote {})?{}",
                    plural(ahead, "commit", None),
                    f("branch"),
                    where_of(&p, &root),
                    f("target"),
                    f("remote"),
                    if s.behind > 0 {
                        format!(
                            " As last fetched, {} has {} this branch hasn't, so it may be refused (nothing is ever forced).",
                            f("target"),
                            plural(s.behind as usize, "commit", None)
                        )
                    } else {
                        String::new()
                    }
                )
            };
            let was: Vec<String> = ["target", "ref", "remote", "branch"].iter().map(|k| f(k)).collect();
            Ok(Proposal::new(ask, async move {
                let now = g(G::push_plan(&root_of(&root)?, &Value::Null).await)?;
                let is: Vec<String> = ["target", "ref", "remote", "branch"]
                    .iter()
                    .map(|k| js::text(now.get(*k).unwrap_or(&Value::Null)))
                    .collect();
                if is != was {
                    refuse!("Where it would push changed since the user was asked: nothing was pushed. Ask again.");
                }
                let r = g(G::act(&root, "push", &json!({})).await)?;
                Ok(OwnResult::text(said_of(&r).unwrap_or_else(|| "Pushed.".into())))
            })
            .into())
        }),
    )
}
