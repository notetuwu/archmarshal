// A message for the commit, written by a model after this repository's own commits.
use super::clean::clean_message;
use super::file_start::file_start;
use super::repo::repo_of;
use super::run::{G, bad, git};
use super::status::status;
use crate::ai::{Ask, ask_model, find_model};
use crate::base::*;
use crate::code::kept_away;
use crate::shared::types::{ModelMessage, ModelRole};
use std::path::Path;

/// What's taken of the changes for the model, at most (characters): all of the diff, and of each new file.
const MAX_DIFF: usize = 28_000;
const MAX_NEW: usize = 2500;
/// How a commit message is written, after this repository's own commits (the examples are its real ones, without
/// their trailers). Small models follow the examples more than the rules, so the form is shown as much as said.
const MESSAGE_STYLE: &str = include_str!("message_style.txt");

fn loose() -> G<'static> {
    G { read: true, loose: true, ..G::default() }
}
pub fn msg(role: ModelRole, content: String) -> ModelMessage {
    ModelMessage { role, content, ..ModelMessage::default() }
}

/// A message for what Commit would commit now (what's staged; with nothing staged, every change), written by the
/// model the page names from the changes themselves and in the way of the repository's last messages. Files the
/// project keeps from the model are left out of what it's shown.
pub async fn message(root: &str, b: &Value) -> Res<Value> {
    let Some(found) = find_model(&js::text(&b["model"])) else {
        return Err(bad(400, "Pick a model first (the one the chat uses writes the message)."));
    };
    repo_of(root).await?;
    let st = status(root).await?;
    let staged = !st.staged.is_empty();
    let all = if staged { &st.staged } else { &st.changes };
    let root_v = Value::String(root.into());
    let shown: Vec<_> =
        all.iter().filter(|f| !kept_away(&root_v, &Value::String(f.path.clone()))).take(300).collect();
    if all.is_empty() {
        return Err(bad(400, "There are no changes to write a message for."));
    }
    if shown.is_empty() {
        return Err(bad(
            400,
            "Every changed file is kept from the model (the project's settings), so it has nothing to go by.",
        ));
    }
    let tracked: Vec<_> = shown.iter().filter(|f| staged || f.x != "U").collect();
    let fresh: Vec<_> = if staged { vec![] } else { shown.iter().filter(|f| f.x == "U").collect() };
    let mut diff_args = vec!["diff"];
    if staged {
        diff_args.push("--cached");
    } else if !st.unborn {
        diff_args.push("HEAD");
    }
    diff_args.extend(["--no-color", "--no-ext-diff", "-U2"]);
    let paths: Vec<&str> = tracked
        .iter()
        .flat_map(|f| f.from.as_deref().into_iter().chain([f.path.as_str()]))
        .collect();
    let with = |head: &[&'static str], extra: Option<&'static str>| {
        let mut a: Vec<&str> = diff_args.clone();
        a.extend(head.iter().copied());
        a.extend(extra);
        a.push("--");
        a.extend(paths.iter().copied());
        a
    };
    let stat = if tracked.is_empty() {
        String::new()
    } else {
        js::trim(&git(root, &with(&[], Some("--stat=100")), loose()).await.out).to_string()
    };
    let mut diff = if tracked.is_empty() { String::new() } else { git(root, &with(&[], None), loose()).await.out };
    if js::len(&diff) > MAX_DIFF {
        let more = js::grouped((js::len(&diff) - MAX_DIFF) as f64);
        diff = format!(
            "{}\n… (the rest of the diff is left out: {more} more characters)",
            js::cut(&diff, MAX_DIFF)
        );
    }
    // (A file git doesn't know yet has no diff: its start is shown instead.)
    let mut added = vec![];
    for f in fresh.iter().take(12) {
        // (Only as much as is shown is read: up to 4 bytes a letter. A folder, or gone: named only.)
        let got = file_start(&Path::new(root).join(&f.path), (4 * MAX_NEW + 4000) as u64).await;
        let mut text = String::new();
        if let Some((bytes, size)) = got
            && size < 400_000
            && !bytes[..bytes.len().min(4000)].contains(&0)
        {
            text = js::cut(&String::from_utf8_lossy(&bytes), MAX_NEW).to_string();
        }
        added.push(if text.is_empty() {
            format!("New file {}", f.path)
        } else {
            let more = if js::len(&text) >= MAX_NEW { "\n…" } else { "" };
            format!("New file {}:\n{text}{more}", f.path)
        });
    }
    let before = js::trim(&git(root, &["log", "-8", "--format=%s"], loose()).await.out).to_string();
    let left = all.len() - shown.len();
    let mut content = String::new();
    if !before.is_empty() {
        content += &format!("The repository's most recent commit messages:\n{before}\n\n");
    }
    if !stat.is_empty() {
        content += &format!("What changed:\n{stat}\n\n");
    }
    if !fresh.is_empty() {
        let names: Vec<&str> = fresh.iter().map(|f| f.path.as_str()).collect();
        content += &format!("New files: {}\n\n", names.join(", "));
    }
    if left > 0 {
        let s = if left == 1 { " is" } else { "s are" };
        content += &format!("({left} more changed file{s} not shown to you.)\n\n");
    }
    if !diff.is_empty() {
        content += &format!("The changes:\n{diff}\n\n");
    }
    content += &format!("{}\n\nWrite the commit message.", added.join("\n\n"));
    let messages = vec![msg(ModelRole::System, MESSAGE_STYLE.into()), msg(ModelRole::User, content)];
    let answer = ask_model(Ask::plain(found.provider, &found.model, messages, Signal::timeout(150_000))).await?;
    let text = clean_message(&answer.text);
    if text.is_empty() {
        return Err(bad(502, "The model wrote nothing. Try again, or pick another model."));
    }
    Ok(json!({ "message": js::cut(&text, 4000) }))
}
