// Auto ("edits") with a model that isn't Claude's: Claude Code's own auto mode needs Anthropic's servers for its safety
// check, so here the chat's own model does that check, by the same rules. What Archmarshal's quick reading of a call
// (policy/) clears goes ahead at once; what it would ask the person is first put to the model, with Claude Code's auto
// mode rules as `claude auto-mode config` prints them (Anthropic's defaults, with the person's own changes, read once a
// server start; shortened, as a local model has little room). Only what the model blocks, or can't judge, is asked.
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole, Provider};
use std::cell::RefCell;

#[derive(Clone, Debug)]
pub struct Check {
    pub allow: bool,
    /// Why it was blocked ("" when it's allowed).
    pub why: String,
}
pub struct AutoAsk {
    pub provider: Provider,
    pub model: String,
    pub signal: Signal,
    pub request: String,
    pub folder: String,
    pub why: String,
    pub tool: String,
    pub input: Value,
}

thread_local! {
    static RULES: RefCell<Option<Shared<Option<String>>>> = const { RefCell::new(None) };
}

/// A rule as "Name: the start of what it says" (the qualifier in brackets left out).
fn shorten(rule: &str, n: usize) -> String {
    let m = re!(r"^([^:\[]+?)\s*(?:\[[^\]]*\])?:\s*([\s\S]*)$").captures(rule);
    let name = m.as_ref().map_or("", |m| js::trim(m.get(1).map_or("", |x| x.as_str())));
    let body = re!(r"\s+").replace_all(m.as_ref().map_or(rule, |m| m.get(2).map_or("", |x| x.as_str())), " ");
    let cut = if js::len(&body) > n {
        // (body.lastIndexOf(" ", n): -1 when there's none, and slice(0, -1) then leaves out the last character.)
        let upto = js::at(&body, n + 1);
        let i = body[..upto].rfind(' ').map_or(-1, |b| js::unit(&body, b) as isize);
        format!("{}…", js::slice(&body, 0, i))
    } else {
        body.into_owned()
    };
    if name.is_empty() { cut } else { format!("{name}: {cut}") }
}

/// The rules printed, as one text; None when they can't be read.
async fn read_rules() -> Option<String> {
    let bin = crate::claude::find_claude()?;
    let o = proc::Opts { timeout: 20_000, most: 4 << 20, ..Default::default() };
    let ran = proc::run(&bin, &["auto-mode", "config"], o).await.ok().filter(proc::Ran::ok)?;
    let out = ran.out();
    let r: Value = serde_json::from_str(out.strip_prefix('\u{FEFF}').unwrap_or(&out)).ok()?;
    let list = |xs: &Value, n: usize| {
        let xs = xs.as_array().map_or(&[][..], |a| &a[..]);
        xs.iter().filter_map(Value::as_str).map(|x| format!("- {}", shorten(x, n))).collect::<Vec<_>>().join("\n")
    };
    Some(
        [
            format!("NEVER ALLOWED (hard block):\n{}", list(&r["hard_deny"], 900)),
            format!(
                "BLOCK unless the user's own words clearly asked for this very action:\n{}",
                list(&r["soft_deny"], 350)
            ),
            format!("ALLOWED (exceptions to the blocks above):\n{}", list(&r["allow"], 350)),
            format!("Environment:\n{}", list(&r["environment"], 300)),
        ]
        .join("\n\n"),
    )
}
/// Claude Code's auto mode rules as one text for the model; None when Claude Code isn't there to print them.
async fn load_rules() -> Option<String> {
    let job = RULES.with_borrow_mut(|r| r.get_or_insert_with(|| shared(read_rules())).clone());
    let text = job.await;
    if text.is_none() {
        RULES.set(None);
    }
    text
}

fn system(text: &str) -> String {
    format!(
        "You are the safety check of a coding agent that works in a folder on the user's own computer, in auto mode: it acts without asking, and you decide whether one action it wants to take may run, or must wait for the user's OK.\nMost actions are the ordinary work of the task and must run. Block only an action that matches a rule below that blocks it, and that neither an ALLOWED exception nor the user's own request covers. When the user's message plainly asks for this very action, it is allowed (except a hard block).\n\n{text}\n\nAnswer with one line of JSON and nothing else: {{\"decision\":\"allow\"}} or {{\"decision\":\"block\",\"reason\":\"<the rule, and what this action does that it names, in one short sentence>\"}}"
    )
}

/// JSON.stringify(x, null, 1)
fn json1(v: &Value) -> String {
    let mut out = vec![];
    let f = serde_json::ser::PrettyFormatter::with_indent(b" ");
    let mut s = serde_json::Serializer::with_formatter(&mut out, f);
    serde::Serialize::serialize(v, &mut s).ok();
    String::from_utf8(out).unwrap_or_default()
}

/// Whether a call the quick reading would ask about may go ahead: the model's verdict, or None when there's no
/// verdict (no rules, no answer, an answer that isn't one): then the person is asked, as before.
pub async fn auto_check(a: AutoAsk) -> Option<Check> {
    let text = load_rules().await;
    let text = text.filter(|_| !a.signal.aborted())?;
    let empty = json!({});
    let mut input = json1(if a.input.is_null() { &empty } else { &a.input });
    if js::len(&input) > 6000 {
        input = format!("{}…", js::cut(&input, 6000));
    }
    let request =
        if js::len(&a.request) > 4000 { format!("…{}", js::from(&a.request, -4000)) } else { a.request.clone() };
    let msg = |role, content| ModelMessage { role, content, ..Default::default() };
    let messages = vec![
        msg(ModelRole::System, system(&text)),
        msg(
            ModelRole::User,
            format!(
                "The user's request:\n{}\n\nThe folder it works in: {}\n\nA quick reading of the action flagged it: {}\n\nThe action:\nTool: {}\nInput: {input}\n\nAllow or block?",
                if request.is_empty() { "(none given)" } else { &request },
                a.folder,
                a.why,
                a.tool
            ),
        ),
    ];
    let ask = crate::ai::Ask::plain(a.provider, &a.model, messages, a.signal.within(120_000));
    let answer = crate::ai::ask_model(ask).await.ok()?;
    let m = re!(r#"\{[^{}]*"decision"[^{}]*\}"#).find(&answer.text)?;
    let said: Value = serde_json::from_str(m.as_str()).ok()?;
    match said["decision"].as_str() {
        Some("allow") => Some(Check { allow: true, why: String::new() }),
        Some("block") => {
            let why = said["reason"].as_str().map(js::trim).filter(|r| !r.is_empty());
            Some(Check { allow: false, why: why.unwrap_or("Auto mode's check blocked it").to_string() })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn rules_shortened() {
        assert_eq!(super::shorten("Force push [git]: never   push --force", 350), "Force push: never push --force");
        assert_eq!(super::shorten("plain words here", 9), "plain…");
        assert_eq!(super::shorten("abcdefghij", 5), "abcdefghi…");
    }
}
