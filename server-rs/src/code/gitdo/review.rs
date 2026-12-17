// A review of the changes by a model: what Commit would commit, shown with numbered lines; it answers what's wrong.
use super::blame::lf;
use super::file_start::file_start;
use super::message::msg;
use super::repo::repo_of;
use super::review_parse::{Part, findings_of, numbered};
use super::run::{G, bad, git};
use super::said::why;
use super::state::REVIEWS;
use super::status::status;
use super::types::GitReview;
use crate::ai::{Ask, ask_model, find_model};
use crate::base::*;
use crate::code::kept_away;
use crate::shared::types::ModelRole;
use crate::store::read_settings;
use std::cell::Cell;
use std::path::Path;

/// What's shown to the model at most (characters of the numbered diff); files past it are left out whole.
const MAX_REVIEW: usize = 60_000;
const MAX_REVIEW_NEW: usize = 12_000;
const REVIEW_SYSTEM: &str = include_str!("review_system.txt");

thread_local! {
    /// Tells the reviews under way apart (a later one under the same id takes the place of the first).
    static NEXT: Cell<u64> = const { Cell::new(0) };
}

/// Has a model review what Commit would commit now (what's staged; with nothing staged, every change): it's shown
/// the diff with the new lines numbered, and answers in JSON with the file, the line, how serious, and what's wrong.
/// The model is the one the page names, else the one new chats start with. Files the project keeps from the model
/// are left out; a diff too big is cut (whole files), and the answer says which were left out.
pub async fn review(root: &str, b: &Value) -> Res<GitReview> {
    let id = if let Value::String(s) = &b["id"] { js::cut(s, 80).to_string() } else { String::new() };
    let mut asked = if js::truthy(&b["model"]) { js::text(&b["model"]) } else { String::new() };
    if asked.is_empty() {
        asked = read_settings().ai.default_model.clone();
    }
    let Some(found) = find_model(&asked) else {
        return Err(bad(
            400,
            if asked.is_empty() {
                "Pick a model for reviews first: Settings → Code editor → Source control (or a model new chats start with, in Settings → Chat).".to_string()
            } else {
                let name = match asked.find("::") {
                    Some(at) => &asked[at + 2..],
                    None => js::from(&asked, 1),
                };
                format!(
                    "{name} isn't among the models here. Pick another for reviews in Settings → Code editor → Source control."
                )
            },
        ));
    };
    repo_of(root).await?;
    let st = status(root).await?;
    let staged = !st.staged.is_empty();
    let all = if staged { &st.staged } else { &st.changes };
    if all.is_empty() {
        return Err(bad(400, "There are no changes to review."));
    }
    let root_v = Value::String(root.into());
    let away = |p: &str| kept_away(&root_v, &Value::String(p.into()));
    let shown: Vec<_> = all.iter().filter(|f| !away(&f.path)).take(400).collect();
    if shown.is_empty() {
        return Err(bad(
            400,
            "Every changed file is kept from the model (the project's settings), so there's nothing it may look at.",
        ));
    }
    let tracked: Vec<_> = shown.iter().filter(|f| staged || f.x != "U").collect();
    let fresh: Vec<_> = if staged { vec![] } else { shown.iter().filter(|f| f.x == "U").collect() };
    let mut parts: Vec<Part> = vec![];
    if !tracked.is_empty() {
        let mut args: Vec<&str> = vec!["diff"];
        if staged {
            args.push("--cached");
        } else if !st.unborn {
            args.push("HEAD");
        }
        args.extend(["--relative", "--no-color", "--no-ext-diff", "-U3", "--"]);
        for f in &tracked {
            args.extend(f.from.as_deref());
            args.push(&f.path);
        }
        let diff = git(root, &args, G { read: true, loose: true, timeout: 30_000, ..G::default() }).await;
        if !diff.ok {
            return Err(why(&diff, "Reading the changes"));
        }
        parts = numbered(&diff.out);
    }
    // (A file git doesn't know yet has no diff: all of it is new.)
    for f in fresh {
        // (Only as much as is shown is read: up to 4 bytes a letter, and "\r\n" counted once. A folder, or gone: left out.)
        let got = file_start(&Path::new(root).join(&f.path), (8 * MAX_REVIEW_NEW + 8000) as u64).await;
        let mut text = String::new();
        if let Some((bytes, size)) = got
            && size < 2_000_000
            && !bytes[..bytes.len().min(8000)].contains(&0)
        {
            text = js::cut(&lf(&String::from_utf8_lossy(&bytes)), MAX_REVIEW_NEW).to_string();
        }
        if text.is_empty() {
            continue;
        }
        let lines: Vec<String> = text.split('\n').enumerate().map(|(i, l)| format!("{:>5} +{l}", i + 1)).collect();
        let rest = if js::len(&text) >= MAX_REVIEW_NEW { "\n(the rest of the file is left out)" } else { "" };
        parts.push(Part {
            file: f.path.clone(),
            text: format!("File: {}\n(a new file)\n@@\n{}{rest}", f.path, lines.join("\n")),
        });
    }
    if parts.is_empty() {
        return Err(bad(
            400,
            "None of the changes has text to review (only binary files, or files that are empty now).",
        ));
    }
    let (mut used, mut cut_chars) = (0usize, 0usize);
    let (mut sent, mut left): (Vec<Part>, Vec<String>) = (vec![], vec![]);
    for p in parts {
        let n = js::len(&p.text);
        if used + n <= MAX_REVIEW || sent.is_empty() {
            let t = if n > MAX_REVIEW {
                format!("{}\n(the rest of this file's changes is left out)", js::cut(&p.text, MAX_REVIEW))
            } else {
                p.text
            };
            let tn = js::len(&t);
            used += tn;
            cut_chars += n.saturating_sub(tn);
            sent.push(Part { file: p.file, text: t });
        } else {
            left.push(p.file);
            cut_chars += n;
        }
    }
    let ctrl = Signal::new();
    let mine = NEXT.get() + 1;
    NEXT.set(mine);
    if !id.is_empty() {
        let before = REVIEWS.with_borrow_mut(|r| r.insert(id.clone(), (mine, ctrl.clone())));
        if let Some((_, s)) = before {
            s.abort("This operation was aborted");
        }
    }
    let texts: Vec<&str> = sent.iter().map(|p| p.text.as_str()).collect();
    let more = match left.len() {
        0 => String::new(),
        1 => "\n\n(1 more changed file is not shown.)".into(),
        n => format!("\n\n({n} more changed files are not shown.)"),
    };
    let content = format!(
        "The {} to review:\n\n{}{more}\n\nAnswer with the JSON only.",
        if staged { "staged changes" } else { "changes" },
        texts.join("\n\n")
    );
    let messages = vec![msg(ModelRole::System, REVIEW_SYSTEM.into()), msg(ModelRole::User, content)];
    let signal = Signal::any(&[&ctrl, &Signal::timeout(300_000)]);
    let asked = ask_model(Ask::plain(found.provider.clone(), &found.model, messages, signal)).await;
    if !id.is_empty() {
        REVIEWS.with_borrow_mut(|r| {
            if r.get(&id).is_some_and(|(n, _)| *n == mine) {
                r.remove(&id);
            }
        });
    }
    let answer = match asked {
        Ok(a) => a,
        Err(e) => {
            if ctrl.aborted() {
                return Err(bad(499, "The review was stopped."));
            }
            let m = e.message;
            let name = &found.provider.name;
            return Err(bad(
                502,
                if re!(r"(?i)abort|timeout").is_match(&m) || e.kind == "AbortError" || e.kind == "TimeoutError" {
                    format!("{name} took too long to answer. Try again, or pick another model.")
                } else if re!(r"(?i)fetch failed|ECONNREFUSED").is_match(&m) {
                    format!("{name} isn't answering (is it running?).")
                } else {
                    format!("The review didn't work: {}", js::cut(&m, 300))
                },
            ));
        }
    };
    let findings = findings_of(&answer.text);
    let said = if findings.is_some() { None } else { Some(js::cut(js::trim(&answer.text), 6000).to_string()) };
    Ok(GitReview {
        staged,
        model: found.model,
        files: sent.into_iter().map(|p| p.file).collect(),
        findings,
        left,
        cut_chars: cut_chars as i64,
        kept_away: all.iter().filter(|f| away(&f.path)).count() as i64,
        said,
    })
}

/// Stops a review under way (by its id).
pub fn stop_review(id: &str) {
    if let Some((_, s)) = REVIEWS.with_borrow(|r| r.get(id).cloned()) {
        s.abort("This operation was aborted");
    }
}
