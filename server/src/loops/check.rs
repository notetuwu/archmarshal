// Check: after the builder's turn its work is committed, and what can be checked without an opinion is (the project's
// tests and build, its page); items plainly about a check are set by it.
use super::base::{E, cut_to, stopped, tail};
use super::command::command;
use super::commit::commit;
use super::look::{look_at_pages, package_of};
use super::pages::script;
use super::state::{doing, place_of, save, set};
use super::trail::browser_trail;
use crate::base::{Res, js};
use crate::shared::loops::{ItemBy, ItemState, LoopCheck, LoopStatus};
use indexmap::IndexMap;
use serde_json::Value;
use std::cell::RefCell;
use std::path::Path;

/// Whether an item's text is plainly about the tests (0) or the build (1).
fn about(text: &str) -> Option<usize> {
    let tests = re!(
        r"(?i)^(all |the )?((unit|automated|existing|project'?s?( own)?) )*tests?( suite)? (all )?(pass(es)?|succeeds?|(is|are) green|runs? (through|green|clean))\b[^,;]{0,40}$"
    );
    let build = re!(
        r"(?i)^(the )?(project |app )?(build|type ?check|typecheck)( script)? (pass(es)?|succeeds?|runs? (through|clean)|is clean)\b[^,;]{0,40}$"
    );
    if tests.is_match(text) {
        Some(0)
    } else if build.is_match(text) {
        Some(1)
    } else {
        None
    }
}

/// An item that is plainly about one of the checks is set by it: met when it passes, open again when it fails.
fn tick_by_checks(e: &E, r: usize) {
    e.with(|s| {
        let (n, checks) = (s.l.rounds[r].n, s.l.rounds[r].checks.clone().unwrap_or_default());
        for item in &mut s.l.items {
            if item.state == ItemState::Dropped || item.by == Some(ItemBy::Person) {
                continue;
            }
            let text = re!(r#"(?i)^[`"“]?npm (run )?(test|build)[`"”]?"#).replace(&item.text, |c: &regex::Captures| {
                // (As the TypeScript has it: only "test" written small is the tests.)
                if &c[2] == "test" { "tests" } else { "build" }
            });
            let text = re!(r"[.!]$").replace(&text, "");
            let text = js::trim(&text);
            let found: Vec<&LoopCheck> = match about(text) {
                Some(0) => checks.iter().filter(|c| c.name == "tests").collect(),
                Some(_) => checks.iter().filter(|c| c.name == "build" || c.name == "typecheck").collect(),
                None => Vec::new(),
            };
            if found.is_empty() {
                continue;
            }
            if found.iter().all(|c| c.ok) {
                item.state = ItemState::Done;
                item.by = Some(ItemBy::Check);
                let names: Vec<&str> = found.iter().map(|c| c.name.as_str()).collect();
                item.evidence = Some(format!("{} passed after round {n}.", names.join(" and ")));
            } else if item.state == ItemState::Done && item.by == Some(ItemBy::Check) {
                item.state = ItemState::Open;
                let bad = found.iter().find(|c| !c.ok).map_or("", |c| c.name.as_str());
                item.evidence = Some(format!("{bad} failed after round {n}."));
            }
        }
    });
}

/// After the builder's turn: its work is committed, and what can be checked without an opinion is.
pub async fn check(e: &E, r: usize) -> Res {
    let folder = place_of(e)?;
    let signal = e.signal();
    let n = e.round(r, |r| r.n);
    set(e, LoopStatus::Checking, None);
    doing(e, &format!("Round {n}: committing its work and running the project's checks"));
    commit(e, r, &folder).await;
    save(e);
    let mut checks: Vec<LoopCheck> = Vec::new();
    let outputs: RefCell<IndexMap<String, String>> = RefCell::default();
    let run = async |checks: &mut Vec<LoopCheck>, name: &str, cmd: &str, minutes: u64| -> Res {
        signal.check().map_err(|_| stopped())?;
        let res = command(cmd, &folder, minutes * 60_000, &[], None, Some(&signal)).await;
        signal.check().map_err(|_| stopped())?;
        outputs.borrow_mut().insert(name.into(), tail(&res.out, 3000));
        // (In a few lines: the end of what it wrote; of one that failed, the lines that say what failed first.)
        let lines: Vec<&str> = re!(r"\r?\n").split(&res.out).map(js::trim).filter(|l| !l.is_empty()).collect();
        let told: Vec<&str> = if res.ok {
            Vec::new()
        } else {
            let bad =
                re!(r"^(not ok|✖|✗|×|FAIL|Error|error)\b|\b(failed|Error:|error TS\d+|AssertionError|expected)\b");
            lines.iter().copied().filter(|l| bad.is_match(l)).take(5).collect()
        };
        let back = if told.is_empty() { 8 } else { 3 };
        let mut said: Vec<&str> = Vec::new();
        for l in told.iter().chain(&lines[lines.len().saturating_sub(back)..]) {
            if !said.contains(l) {
                said.push(l);
            }
        }
        let detail = if res.late {
            format!("“{cmd}” didn't finish within {minutes} minutes.")
        } else {
            let d = cut_to(&said.join(" ⏎ "), 620);
            if !d.is_empty() {
                d
            } else if res.ok {
                "It passed.".into()
            } else {
                "It failed without saying why.".into()
            }
        };
        checks.push(LoopCheck { name: name.into(), ok: res.ok, detail: Some(detail) });
        Ok(())
    };
    let pkg = package_of(&folder);
    let at = |f: &str| Path::new(&folder).join(f).exists();
    if pkg.is_object() || pkg.is_array() {
        let has = |s: &str| script(&pkg, s).is_some_and(|x| !js::trim(&x).is_empty());
        // (Object.keys(x || {}).length)
        let deps = |k: &str| match pkg.get(k) {
            Some(Value::Object(o)) => !o.is_empty(),
            Some(Value::Array(a)) => !a.is_empty(),
            Some(Value::String(s)) => !s.is_empty(),
            _ => false,
        };
        if (has("test") || has("build") || has("typecheck"))
            && (deps("dependencies") || deps("devDependencies"))
            && !at("node_modules")
        {
            let res = command("npm install --no-audit --no-fund", &folder, 6 * 60_000, &[], None, Some(&signal)).await;
            if !res.ok {
                checks.push(LoopCheck {
                    name: "install".into(),
                    ok: false,
                    detail: Some(cut_to(&tail(&res.out, 500), 520)),
                });
            }
        }
        let test = pkg.get("scripts").and_then(|s| s.get("test")).map(js::text).unwrap_or_default();
        if has("test") && !re!(r"(?i)no test specified").is_match(&test) {
            run(&mut checks, "tests", "npm test", 6).await?;
        }
        if has("typecheck") {
            run(&mut checks, "typecheck", "npm run typecheck", 5).await?;
        }
        if has("build") {
            run(&mut checks, "build", "npm run build", 8).await?;
        }
    } else if at("Cargo.toml") {
        run(&mut checks, "tests", "cargo test", 12).await?;
    } else if at("go.mod") {
        run(&mut checks, "tests", "go test ./...", 8).await?;
    } else if at("pyproject.toml") && (at("tests") || at("test")) {
        run(&mut checks, "tests", "python -m pytest -q", 8).await?;
    }
    if signal.aborted() {
        return Err(stopped());
    }
    e.round(r, |x| x.checks = Some(checks));
    doing(e, &format!("Round {n}: looking at the page it built"));
    let more = look_at_pages(e, r, &folder, &pkg, &outputs).await;
    e.round(r, |x| x.checks.get_or_insert_with(Vec::new).extend(more));
    if signal.aborted() {
        return Err(stopped());
    }
    let outputs = outputs.into_inner();
    e.with(|s| s.outputs = Some(outputs));
    if !browser_trail(e, r, &folder).is_empty() {
        e.with(|s| s.mine.looked = Some(true));
    }
    tick_by_checks(e, r);
    save(e);
    Ok(())
}
