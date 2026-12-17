// Running `strata update` to its end, telling each step, and what it said went wrong.
use super::cli::{Said, json_of, spawn_strata};
use super::program;
use crate::base::*;
use std::cell::{Cell, RefCell};

/// Why an update's command failed, in Strata's words.
pub fn said_wrong(d: &Option<Value>, r: &Said) -> String {
    let d = d.clone().unwrap_or(Value::Null);
    let msg = super::cli::field(&d, &["error", "message"]);
    if js::truthy(&msg) {
        return js::text(&msg);
    }
    let failed: Vec<String> = d
        .get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|x| x.get("status") == Some(&json!("failed")))
        .map(|x| js::text(x.get("error").unwrap_or(&Value::Null)))
        .collect();
    let failed = failed.join(" ");
    [failed, js::from(js::trim(&r.err), -400).into(), js::from(js::trim(&r.out), -400).into()]
        .into_iter()
        .find(|s| !s.is_empty())
        .unwrap_or_else(|| format!("Strata stopped (exit code {}).", r.code))
}
/// `strata update`, telling each step; fails with what went wrong.
pub async fn run_update(tell: Rc<dyn Fn(&str)>) -> Res {
    let c = spawn_strata(&["update", "--yes", "--output", "jsonl"].map(String::from), &[])?;
    let (out, err, buffer) = (
        Rc::new(RefCell::new(String::new())),
        Rc::new(RefCell::new(String::new())),
        Rc::new(RefCell::new(String::new())),
    );
    let heard = Rc::new(Cell::new(js::now()));
    let (o, b, h) = (out.clone(), buffer.clone(), heard.clone());
    let on_out = Rc::new(move |text: &str| {
        h.set(js::now());
        let all = format!("{}{text}", o.borrow());
        *o.borrow_mut() = js::from(&all, -20_000).into();
        let joined = format!("{}{text}", b.borrow());
        let mut lines: Vec<&str> = re!(r"\r?\n").split(&joined).collect();
        *b.borrow_mut() = lines.pop().unwrap_or("").into();
        for line in lines {
            let Some(e) = json_of(line) else { continue };
            let event = e.get("event").filter(|v| js::truthy(v));
            if event == Some(&json!("progress")) {
                let label = e.get("label").filter(|v| js::truthy(v));
                let step = label.map_or("Downloading…".into(), |l| format!("Downloading {}…", js::text(l)));
                let pct = js::number(e.get("percent").unwrap_or(&Value::Null));
                tell(&if pct.is_finite() { format!("{step} {}%", js::num(pct)) } else { step });
            } else if event.is_some() && e.get("message").is_some_and(js::truthy) {
                tell(&js::text(&e["message"]));
            }
        }
    });
    let (e2, h2) = (err.clone(), heard.clone());
    let on_err = Rc::new(move |text: &str| {
        h2.set(js::now());
        let all = format!("{}{text}", e2.borrow());
        *e2.borrow_mut() = js::from(&all, -4000).into();
    });
    let child = program::start(c, on_out, on_err)?;
    let pid = child.pid;
    // (Its test start of a new version can take ten minutes on a slow virus scanner: stopped only after 20 of silence.)
    let (e3, h3) = (err.clone(), heard.clone());
    let stuck = every(10_000, move || {
        if js::now() - h3.get() > 20 * 60_000 {
            *e3.borrow_mut() = "Strata's update said nothing for 20 minutes, so it was stopped.".into();
            kill::kill_tree(pid);
        }
    });
    let code = child.ended.await;
    stuck.stop();
    let out = out.borrow().clone();
    let d = json_of(&out);
    if code == Some(0) && d.as_ref().and_then(|d| d.get("ok")) != Some(&Value::Bool(false)) {
        return Ok(());
    }
    let r = Said { code: code.unwrap_or(-1), out, err: err.borrow().clone() };
    bail!("{}", said_wrong(&d, &r))
}
