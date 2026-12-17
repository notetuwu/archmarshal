// Looking at the project's page with the builder's browser: before the first round (what was so already), after each
// round (does it load, its console, what's measurably wrong), and what the builder did in its browser.
use super::base::{Before, E, cut_to, num, stopped};
use super::pages::{pages_of, with_page};
use super::state::{doing, place_of, save};
use super::tools::loop_shot;
use crate::base::{Res, js, sleep};
use crate::code::browser::{PageCheck, close_browser, page_check};
use crate::shared::code::StepStatus;
use crate::shared::loops::LoopCheck;
use crate::shared::types::{Part, Role};
use crate::store::read_chat;
use indexmap::IndexMap;
use serde_json::Value;
use std::cell::RefCell;
use std::fs;
use std::path::Path;

async fn opens(chat_id: &str, url: &str) -> PageCheck {
    tokio::select! {
        res = page_check(chat_id, url) => res,
        () = sleep(90_000) => PageCheck { errors: vec!["It didn't load in 90 seconds".into()], ..PageCheck::default() },
    }
}
/// What's measurably wrong with a page's looks, one finding a line.
fn wrong_in(look: Option<&str>) -> Vec<String> {
    let look = look.unwrap_or("");
    let Some(at) = look.find("Measurably wrong:\n") else { return Vec::new() };
    let rest = &look[at + "Measurably wrong:\n".len()..];
    rest.split('\n')
        .map(|l| js::trim(l.strip_prefix("- ").unwrap_or(l)).to_string())
        .filter(|l| !l.is_empty())
        .collect()
}
/// A finding without its numbers (what it is, however many).
pub fn kind_of(finding: &str) -> String {
    let s = re!(r"\d+(\.\d+)?").replace_all(finding, "#");
    let s = re!(r#"“[^”]*”|"[^"]*""#).replace_all(&s, "“…”");
    js::cut(&s, 200).to_string()
}
/// Its first number (how many, how much).
fn amount_of(finding: &str) -> f64 {
    re!(r"\d+(\.\d+)?").find(finding).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0)
}
/// package.json of a folder (Null: none, or not JSON).
pub fn package_of(folder: &str) -> Value {
    fs::read(Path::new(folder).join("package.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null)
}

/// Before the first round: how the project's page is as it stands (its console, what's measurably wrong with its
/// looks), so that afterwards only what's new or worse counts as the work's. Nothing when it has no page yet.
pub async fn look_before(e: &E) -> Res {
    if e.with(|s| s.mine.based == Some(true)) {
        return Ok(());
    }
    e.with(|s| s.mine.based = Some(true));
    // (No copy: said later.)
    let Ok(folder) = place_of(e) else { return Ok(()) };
    let pkg = package_of(&folder);
    doing(e, "Looking at the project as it is, before the first round");
    let signal = e.signal();
    with_page(&folder, &pkg, &signal, async |url, _| {
        let res = opens(&e.chat_id, &url).await;
        if !res.ok {
            return;
        }
        let mut b = Before { errors: res.errors.iter().map(|x| kind_of(x)).collect(), looks: IndexMap::new() };
        for w in wrong_in(res.look.as_deref()) {
            let k = kind_of(&w);
            let had = b.looks.get(&k).and_then(Value::as_f64).unwrap_or(0.0);
            b.looks.insert(k, num(had.max(amount_of(&w))));
        }
        e.with(|s| s.mine.before = Some(b));
    })
    .await;
    close_browser(&e.chat_id);
    if signal.aborted() {
        return Err(stopped());
    }
    save(e);
    Ok(())
}

/// Looks at the project's page after a round with the builder's browser (code/browser/): does it load, what does its
/// console say, is anything measurably wrong with how it looks; a picture is kept. The page is the one the project's
/// own start script serves (or its index.html); only when it has neither, the pages the builder opened. What was
/// already so before the first round (look_before) isn't the work's and isn't reported.
pub async fn look_at_pages(
    e: &E,
    r: usize,
    folder: &str,
    pkg: &Value,
    outputs: &RefCell<IndexMap<String, String>>,
) -> Vec<LoopCheck> {
    let signal = e.signal();
    let checks: RefCell<Vec<LoopCheck>> = RefCell::default();
    let before = e.with(|s| s.mine.before.clone());
    let n = e.round(r, |r| r.n);
    let look = async |url: String, name: String| {
        let res = opens(&e.chat_id, &url).await;
        let errors: Vec<String> = res
            .errors
            .iter()
            .filter(|x| !before.as_ref().is_some_and(|b| b.errors.contains(&kind_of(x))))
            .cloned()
            .collect();
        if let Some(png) = res.png.as_ref().filter(|p| !p.is_empty()) {
            let title =
                if res.title.is_empty() { String::new() } else { format!(" (“{}”)", cut_to(&res.title, 60)) };
            loop_shot(&e.chat_id, png, &format!("{name} after round {n}{title}"));
        }
        let new = if before.is_some() { "new " } else { "" };
        let detail = if !res.ok {
            let status = if res.status != 0 { format!(" ({})", res.status) } else { String::new() };
            let errs = if errors.is_empty() {
                ".".to_string()
            } else {
                format!(": {}", errors[..errors.len().min(3)].join(" | "))
            };
            format!("It didn't load{status}{errs}")
        } else if !errors.is_empty() {
            let s = if errors.len() == 1 { "" } else { "s" };
            format!("{} {new}error{s} in its console: {}", errors.len(), errors[..errors.len().min(4)].join(" | "))
        } else {
            let title = if res.title.is_empty() { String::new() } else { format!(": “{}”", res.title) };
            format!("Loaded{title}, nothing {new}in its console.")
        };
        let ok = res.ok && errors.is_empty();
        checks.borrow_mut().push(LoopCheck { name: format!("page {name}"), ok, detail: Some(cut_to(&detail, 500)) });
        let Some(look) = res.look.as_deref().filter(|l| res.ok && !l.is_empty()) else { return };
        // What can be measured of how it looks (nothing wider than the window, no text cut off or too faint). With a
        // look from before the first round: only what's new or worse since, as a check. Without one: observations for
        // the judge, which may have been there before, and never a failure.
        let wrong = wrong_in(Some(look));
        let fresh: Vec<&String> = match &before {
            Some(b) => wrong
                .iter()
                .filter(|w| b.looks.get(&kind_of(w)).and_then(Value::as_f64).is_none_or(|was| amount_of(w) > was))
                .collect(),
            None => Vec::new(),
        };
        let list = |l: &[&String]| l.iter().map(|w| format!("- {w}")).collect::<Vec<_>>().join("\n");
        let all: Vec<&String> = wrong.iter().collect();
        let seen = js::trim(re!(r"Measurably wrong:|Measured and fine:").split(look).next().unwrap_or("")).to_string();
        let said = match (&before, fresh.is_empty(), wrong.is_empty()) {
            (Some(_), false, _) => format!("Measurably wrong, and new since the work started:\n{}", list(&fresh)),
            (Some(_), true, _) => "Nothing new is measurably wrong with how it looks.".into(),
            (None, _, false) => format!(
                "Observations (they may have been there before the work: only count them when the goal is about the look):\n{}",
                list(&all)
            ),
            (None, _, true) => "Nothing is measurably wrong with how it looks.".into(),
        };
        let text = [seen, said].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n");
        outputs.borrow_mut().insert(format!("look {name}"), text);
        let join = |l: &[&String]| l.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(" | ");
        let detail = if !fresh.is_empty() {
            cut_to(&format!("New since the work started: {}", join(&fresh)), 500)
        } else if before.is_some() || wrong.is_empty() {
            format!("Nothing {new}is measurably wrong with how it looks.")
        } else {
            cut_to(&format!("Observations, which may have been there before: {}", join(&all)), 500)
        };
        checks.borrow_mut().push(LoopCheck {
            name: format!("look {name}"),
            ok: fresh.is_empty(),
            detail: Some(detail),
        });
    };
    let (seen, script) = with_page(folder, pkg, &signal, &look).await;
    if !seen && !signal.aborted() {
        let up = pages_of(e, r).await;
        for u in &up {
            let name = if u.starts_with("file:") {
                let last = u.rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or(u);
                js::decode(last).unwrap_or_else(|| last.to_string())
            } else {
                u.clone()
            };
            look(u.clone(), name).await;
        }
        if up.is_empty()
            && let Some(s) = script
        {
            checks.borrow_mut().push(LoopCheck {
                name: format!("page “npm run {s}”"),
                ok: false,
                detail: Some(format!("“npm run {s}” served no page within 30 seconds.")),
            });
        }
    }
    close_browser(&e.chat_id);
    checks.into_inner()
}

/// What the builder did in its browser in this round and what the browser's tools answered, step by step: the tools'
/// own words (a click, what the console said), not the builder's.
pub fn browser_trail(e: &E, r: usize, folder: &str) -> Vec<String> {
    let started = e.round(r, |r| r.started_at);
    let here = url::Url::from_file_path(folder).map(String::from).unwrap_or_default();
    let here = if here.ends_with('/') { here } else { format!("{here}/") };
    let mut lines = Vec::new();
    for msg in read_chat(&e.chat_id).map(|c| c.messages).unwrap_or_default() {
        if msg.role != Role::Assistant || msg.at < started - 1000 {
            continue;
        }
        for p in msg.parts.iter().flatten() {
            let Part::Code(p) = p else { continue };
            if !p.tool.contains("browser_") || p.status != StepStatus::Done {
                continue;
            }
            let out = p.output.as_deref().unwrap_or("");
            let kept: Vec<&str> = out
                .split('\n')
                .filter(|l| !js::trim(l).is_empty() && !re!(r"^\[|^Take a picture|^Measure").is_match(l))
                .take(3)
                .collect();
            let said = kept.join(" ").split(here.as_str()).collect::<Vec<_>>().join("");
            let arrow = if said.is_empty() { String::new() } else { format!(" → {said}") };
            lines.push(cut_to(&format!("{}{arrow}", p.label), 260));
        }
    }
    let from = lines.len().saturating_sub(36);
    lines.split_off(from)
}
