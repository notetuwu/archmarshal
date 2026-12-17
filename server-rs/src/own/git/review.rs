// The review the Source control tab offers, by a model: asked first when it sends the diff over the internet.
use super::commit::to_commit;
use super::common::*;
use crate::base::*;
use crate::code::gitdo::own as G;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::network::ModelPlace;
use crate::shared::types::Role;
use crate::store::{read_chat, read_settings};

/// The model this chat answers with (its latest answer's), when it has one.
fn chat_model(chat_id: &str) -> String {
    read_chat(chat_id)
        .and_then(|c| {
            c.messages
                .into_iter()
                .rev()
                .find(|m| m.role == Role::Assistant && m.model.as_deref().is_some_and(|x| !x.is_empty()))
        })
        .and_then(|m| m.model)
        .unwrap_or_default()
}

pub fn review() -> OwnTool {
    OwnTool {
        name: "changes_review",
        label: ["Review the changes", "Reviewing the changes", "Reviewed the changes"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Has a model review a project's changes that aren't committed yet (the staged ones; with nothing staged, every change), as the Source control tab's Review does: it's sent the diff and answers with problems it found, each with the file, the line, how serious and what's wrong. The model is this chat's own unless you name another (an id as provider::model). Files the project keeps from the model aren't sent. When it would send the diff to a model over the internet and this chat's own model isn't one, the user is asked first. It can take a few minutes.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "project": project_param(),
                "folder": folder_param(),
                "model": str("Optional: the model to review with (provider::model). Left out: this chat's own model."),
            },
        }),
        run: run(review_run),
    }
}

async fn review_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let root = folder_for(&p, a.get("folder"), &ctx)?;
    let s = repo_status(&root, &p).await?;
    let mine = chat_model(&ctx.chat_id);
    let id = [text(a.get("model"), 300), mine.clone(), read_settings().ai.default_model.clone()]
        .into_iter()
        .find(|x| !x.is_empty())
        .unwrap_or_default();
    let Some(found) = crate::ai::find_model(&id) else {
        if id.is_empty() {
            refuse!("There's no model to review with: name one (model).");
        }
        refuse!("{id} isn't among the models here.");
    };
    let files = to_commit(&s);
    let sent: Vec<&String> = files.iter().filter(|f| !kept_away(&root, f)).collect();
    if files.is_empty() {
        return done("There are no changes to review.");
    }
    if sent.is_empty() {
        return done(
            "Every changed file is kept from the model by the project's settings, so there's nothing it may look at.",
        );
    }
    let name = format!("{} ({})", found.model, found.provider.name);
    let own = crate::ai::find_model(&mine);
    let n_sent = sent.len();
    let doing = {
        let (name, root, p) = (name.clone(), root.clone(), p.clone());
        async move {
            let rid = format!("own-{}-{}", ctx.chat_id, radix36(js::now()));
            let watch = ctx.signal.clone().map(|sig| {
                let rid = rid.clone();
                go(async move {
                    sig.wait().await;
                    G::stop_review(&rid);
                })
            });
            let r = match root_of(&root) {
                Ok(at) => g(G::review(&at, &json!({ "id": rid, "model": id })).await),
                Err(e) => Err(e),
            };
            if let Some(w) = watch {
                w.abort();
            }
            Ok(OwnResult::text(said(&r?, &name, &where_of(&p, &root))))
        }
    };
    // (Not over the internet: a model on this computer or another of the person's, or a chat already online.)
    if found.provider.place != ModelPlace::Online
        || own.as_ref().is_some_and(|o| o.provider.place == ModelPlace::Online)
    {
        return Ok(Answer::Done(doing.await?));
    }
    let ask = format!(
        "Send the diff of {} of {} to {name}, over the internet, for a review? {}",
        plural(n_sent, "changed file", None),
        where_of(&p, &root),
        if own.is_some() { "This chat's own model runs on this computer." } else { "" }
    );
    Ok(Proposal::new(js::trim(&ask).to_string(), doing).into())
}

fn radix36(mut n: i64) -> String {
    let digits = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = vec![];
    while n > 0 {
        out.push(digits[(n % 36) as usize]);
        n /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// What the review found, in words.
fn said(r: &Value, name: &str, at: &str) -> String {
    let len = |k: &str| r.get(k).and_then(Value::as_array).map_or(0, Vec::len);
    let left = len("left");
    let kept = r.get("keptAway").map_or(0.0, js::number) as usize;
    let head = format!(
        "{name} reviewed the {} of {at} (it was sent the diff of {}{}{}).",
        if r.get("staged").is_some_and(js::truthy) { "staged changes" } else { "changes" },
        plural(len("files"), "file", None),
        if left > 0 {
            format!("; {} left out, too big", plural(left, "file was", Some("files were")))
        } else {
            String::new()
        },
        if kept > 0 {
            format!("; {} kept from the model and weren't sent", plural(kept, "file is", Some("files are")))
        } else {
            String::new()
        }
    );
    let Some(findings) = r.get("findings").and_then(Value::as_array) else {
        let s = r.get("said").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("(nothing)");
        return format!("{head} It didn't answer in the form asked for; what it said:\n{s}");
    };
    if findings.is_empty() {
        return format!("{head} It found nothing worth reporting.");
    }
    let rows: Vec<String> = findings
        .iter()
        .map(|f| {
            let t = |k: &str| js::text(f.get(k).unwrap_or(&Value::Null));
            let line = f.get("line").map_or(0.0, js::number);
            let line = if line != 0.0 { format!(":{}", js::num(line)) } else { String::new() };
            format!("- [{}] {}{line}: {}", t("severity"), t("file"), t("issue"))
        })
        .collect();
    format!("{head} What it found, most serious first:\n{}", rows.join("\n"))
}
