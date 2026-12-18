// Source control, reading the past: the history and a commit.
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::OwnContext;
use crate::own::tools::*;
use std::collections::HashSet;

fn strs(v: Option<&Value>) -> HashSet<String> {
    v.and_then(Value::as_array)
        .map(|l| l.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default()
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub fn log() -> OwnTool {
    OwnTool {
        name: "git_log",
        label: ["Look at the history", "Looking at the history", "Looked at the history"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::Reads,
        description: "A project's recent commits on its branch (and its upstream), newest first: the short id, when, who, the first line of the message, the branches and tags on it, and whether it's not pushed yet or not pulled yet.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "project": project_param(),
                "folder": folder_param(),
                "count": { "type": "number", "description": "How many (at most 50; 15 when left out)." },
            },
        }),
        run: run(log_run),
    }
}

async fn log_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let root = folder_for(&p, a.get("folder"), &ctx)?;
    repo_status(&root, &p).await?;
    let c = a.get("count").map_or(f64::NAN, js::number);
    let n = (if c.is_nan() || c == 0.0 { 15.0 } else { c }).floor().clamp(1.0, 50.0);
    let h = g(G::graph(&root_of(&root)?, &json!({ "limit": js::num(n) })).await)?;
    let commits = h.get("commits").and_then(Value::as_array).cloned().unwrap_or_default();
    if commits.is_empty() {
        return done(format!("{} has no commits yet.", where_of(&p, &root)));
    }
    let (out, inc) = (strs(h.get("outgoing")), strs(h.get("incoming")));
    let rows: Vec<String> = commits
        .iter()
        .map(|c| {
            let id = s(c, "id");
            let refs: Vec<&str> = c
                .get("refs")
                .and_then(Value::as_array)
                .map(|l| l.iter().map(|r| s(r, "name")).collect())
                .unwrap_or_default();
            let refs = if refs.is_empty() { String::new() } else { format!(" [{}]", refs.join(", ")) };
            let state = if out.contains(id) {
                " (not pushed yet)"
            } else if inc.contains(id) {
                " (on the upstream, not pulled yet)"
            } else {
                ""
            };
            let at = c.get("at").and_then(Value::as_f64).unwrap_or(0.0) as i64;
            format!("- {} {}, {}: {}{refs}{state}", js::cut(id, 7), when(at), s(c, "author"), s(c, "subject"))
        })
        .collect();
    let more = if h.get("more").is_some_and(js::truthy) { "\n(older ones are left out)" } else { "" };
    done(format!(
        "The latest commits of {} (times in UTC), newest first:\n{}{more}",
        where_of(&p, &root),
        rows.join("\n")
    ))
}

pub fn show() -> OwnTool {
    OwnTool {
        name: "git_commit_show",
        label: ["Look at a commit", "Looking at a commit", "Looked at a commit"],
        about: Some(|a| text(a.get("commit"), 200)),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::Reads,
        description: "One commit of a project (its id from git_log, 7 to 40 characters): who and when, its whole message, the files it changed, and its diff (cut when long; a merge: against its first parent).".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": project_param(), "folder": folder_param(), "commit": str("The commit's id (at least its first 7 characters).") },
            "required": ["commit"],
        }),
        run: run(show_run),
    }
}

async fn show_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let root = folder_for(&p, a.get("folder"), &ctx)?;
    repo_status(&root, &p).await?;
    let rev = Value::String(text(a.get("commit"), 40));
    let r = root.clone();
    let c = g(G::commit_show(&root_of(&root)?, &rev, &move |f: &str| !kept_away(&r, f), 14_000).await)?;
    let changes = c.get("changes").and_then(Value::as_array).cloned().unwrap_or_default();
    let shown: Vec<&Value> = changes.iter().filter(|f| !kept_away(&root, s(f, "path"))).collect();
    let hidden = changes.len() - shown.len();
    let merge = if c.get("merge").is_some_and(js::truthy) { " (a merge: against its first parent)" } else { "" };
    let at = c.get("at").and_then(Value::as_f64).unwrap_or(0.0) as i64;
    let files: Vec<String> = shown.iter().take(150).map(|f| format!("- {} {}", s(f, "git"), s(f, "path"))).collect();
    let hid = if hidden > 0 {
        format!(
            "\n({} kept from you by the project's settings: not named, not shown.)",
            plural(hidden, "more is", Some("more are"))
        )
    } else {
        String::new()
    };
    let mut out = vec![
        format!(
            "Commit {} by {}, {} UTC{merge}:\n{}",
            js::cut(s(&c, "id"), 12),
            s(&c, "author"),
            when(at),
            s(&c, "message")
        ),
        format!("Files ({}):\n{}{hid}", changes.len(), files.join("\n")),
    ];
    let diff = s(&c, "diff");
    if !js::trim(diff).is_empty() {
        out.push(format!("The changes:\n{diff}"));
    }
    done(out.join("\n\n"))
}
