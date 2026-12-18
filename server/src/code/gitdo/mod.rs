// What the Source control tab reads and does in a repository, as VS Code's Source Control view does it (the older
// reading endpoints, a file's history and a commit's files, are in code/workspace). Reached as
// /api/code/x/gitdo/<what>; every POST takes { root, … }:
//   GET  status?root=                 the branch, its upstream and ahead/behind, staged / changed / conflicted files
//   GET  branches?root=               local and remote branches, tags
//   GET  graph?root=&all=&skip=&limit= commits with their parents and refs, for the graph
//   GET  files?root=&rev=             the files a commit changed (a merge: against its first parent)
//   POST stage, unstage {paths | all} POST discard {paths, untracked} | {all, untracked}
//   POST commit {message, amend}      what's staged; with nothing staged, every change (smart commit)
//   POST push, pull, fetch, sync      with the person's own credentials; git never asks (it can't be answered here)
//   POST message {model}              a message for what would be committed, written by that model → {message}
//   POST review {id, model}, review-stop {id}   that model reviews what would be committed → GitReview
//   POST blame {path, text}           who last changed each line of the file, whose text is `text` now → GitBlame
//   POST stagechange {path, head, text} stages one change of a file: `text` is `head` (the last commit's) with it
//   POST stash, pop                   POST checkout {branch | commit}, branch {name, from}, rename {name},
//   POST delete {name, force}, merge {name}, abort, revert {id}
// A chat's tools (own/git) reach the same functions through `own`, and only the safe ones.
// Git runs hidden, in the folder, with no shell, and every path is checked to stay inside the folder (also through
// links). Nothing here force-pushes, and the only thing that rewrites a commit is commit with `amend`.
mod blame;
mod branches;
mod clean;
mod discard;
mod file_start;
mod history;
mod message;
mod order;
pub mod own;
mod paths;
mod recycle;
mod remotes;
mod repo;
mod review;
mod review_parse;
mod run;
mod said;
mod stage;
mod stage_change;
mod stash;
mod state;
mod status;
#[cfg(test)]
mod tests;
mod types;

use crate::base::reply::reply;
use crate::base::*;
use run::{bad, is_bad, root_of};
use state::{Taken, take};

/// /api/code/x/gitdo…
pub async fn handle(req: &Rc<Req>) -> Handled {
    let Some(rest) = req.path().strip_prefix("/api/code/x/gitdo") else { return Ok(None) };
    if !(rest.is_empty() || rest.starts_with('/')) {
        return Ok(None);
    }
    let what = rest.strip_prefix('/').unwrap_or(rest);
    match routes(req, what).await {
        Err(e) => reply(e.status.unwrap_or(500), &json!({ "error": e.message })),
        r => r,
    }
}

fn q(req: &Req, k: &str) -> Value {
    req.query(k).map_or(Value::Null, Value::String)
}

async fn routes(req: &Rc<Req>, what: &str) -> Handled {
    let method = req.method();
    if method == "GET" {
        let root = root_of(&q(req, "root"))?;
        return match what {
            "status" => reply(200, &status::status(&root).await?),
            "branches" => reply(200, &status::branches(&root).await?),
            "graph" => {
                let all = req.query("all").as_deref() == Some("1");
                reply(200, &history::graph(&root, all, &q(req, "skip"), &q(req, "limit")).await?)
            }
            "files" => reply(200, &history::files(&root, &q(req, "rev")).await?),
            _ => Ok(None),
        };
    }
    if method != "POST" {
        return Ok(None);
    }
    // (It only reads: it doesn't hold up git's doings in the repository, and those don't hold it up.)
    if matches!(what, "message" | "review" | "blame") {
        let b = req.json().await?;
        let done = async {
            let root = root_of(&b["root"])?;
            match what {
                "message" => message::message(&root, &b).await,
                "review" => Ok(serde_json::to_value(review::review(&root, &b).await?)?),
                _ => Ok(serde_json::to_value(blame::blame(&root, &b).await?)?),
            }
        };
        return match done.await {
            Ok(v) => reply(200, &v),
            Err(e) => reply(if is_bad(&e) { e.status.unwrap_or(500) } else { 502 }, &json!({ "error": e.message })),
        };
    }
    if what == "review-stop" {
        let b = req.json().await?;
        if let Value::String(id) = &b["id"] {
            review::stop_review(id);
        }
        return reply(200, &json!({ "ok": true }));
    }
    const DOES: [&str; 18] = [
        "stage",
        "unstage",
        "stagechange",
        "discard",
        "commit",
        "checkout",
        "branch",
        "rename",
        "delete",
        "merge",
        "revert",
        "stash",
        "pop",
        "abort",
        "fetch",
        "sync",
        "push",
        "pull",
    ];
    if !DOES.contains(&what) {
        return Ok(None);
    }
    let b = req.json().await?;
    let root = root_of(&b["root"])?;
    if !take(&root) {
        return Err(bad(409, "Git is still doing something else in this repository. Try again when it's done."));
    }
    let _taken = Taken(root.clone());
    match does(&root, what, &b).await {
        Ok(v) => reply(200, &v),
        Err(e) if is_bad(&e) => {
            let mut out = json!({ "error": e.message });
            if let Some(code) = e.data.get("code").filter(|c| js::truthy(c)) {
                out["code"] = code.clone();
            }
            reply(e.status.unwrap_or(500), &out)
        }
        Err(e) => Err(e),
    }
}

async fn does(root: &str, what: &str, b: &Value) -> Res<Value> {
    let said = |s: String| json!({ "ok": true, "said": s });
    match what {
        "stage" => stage::stage(root, b).await,
        "unstage" => stage::unstage(root, b).await,
        "stagechange" => stage_change::stage_change(root, b).await,
        "discard" => discard::discard(root, b).await,
        "commit" => stage::commit(root, b).await,
        "checkout" => branches::checkout(root, b).await,
        "branch" => branches::new_branch(root, b).await,
        "rename" => branches::rename(root, b).await,
        "delete" => branches::remove(root, b).await,
        "merge" => branches::merge(root, b).await,
        "revert" => branches::revert(root, b).await,
        "stash" => stash::stash(root, b).await,
        "pop" => stash::pop(root).await,
        "abort" => branches::abort(root).await,
        "fetch" => remotes::fetch_all(root).await.map(said),
        "sync" => remotes::sync(root).await.map(said),
        "push" => {
            repo::repo_of(root).await?;
            remotes::push(root, None, false).await.map(said)
        }
        _ => {
            repo::repo_of(root).await?;
            remotes::pull(root, None).await.map(said)
        }
    }
}
